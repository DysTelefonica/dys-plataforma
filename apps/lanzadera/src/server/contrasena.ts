import { hash } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import type { Transaction } from "kysely";
import { z } from "zod";
import { loginSchema } from "../shared/auth.js";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import { contrasenaValida, MENSAJE_CONTRASENA } from "../shared/personas.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import {
  type AuthDeps,
  type BloqueoPorDireccion,
  comprobarAcceso,
  demasiadosIntentos,
  type LimiteIp,
  rechazarAcceso,
  requerirSesion,
} from "./auth.js";
import { confirmandoContrasena } from "./confirmar-contrasena.js";
import type { Database } from "./db.js";
import { cancelarEnlaces } from "./enlaces.js";
import { abrirSesion } from "./sesiones.js";
import { retirarTokensDe } from "./tokens.js";

const SUPLANTANDO =
  "No se puede cambiar la contraseña mientras se ve o se actúa como otra persona.";
const FALTAN_DATOS = "Escriba su contraseña actual y la nueva.";
// Nunca un 401: la web lo entendería como una sesión caducada.
const ACTUAL_INCORRECTA = "La contraseña actual no es correcta.";
const IGUAL = "La contraseña nueva debe ser distinta de la actual.";

const NO_CADUCADA =
  "Su contraseña de la Lanzadera web no ha caducado. Inicie sesión y cámbiela desde dentro.";

const cambioSchema = z.object({ actual: loginSchema.shape.password, nueva: z.unknown() });

const caducadaSchema = cambioSchema.extend({ email: loginSchema.shape.email });

/** Por qué no vale la contraseña nueva de una persona, una vez comprobada la actual. */
const motivoDeRechazo = (nueva: string, actual: string, email: string): string | undefined => {
  if (nueva === actual) return IGUAL;
  return contrasenaDebil(nueva, email) ? MENSAJE_CONTRASENA_DEBIL : undefined;
};

/**
 * Guarda la contraseña nueva, cierra las demás sesiones de la persona y cancela sus enlaces sin usar. Se llama con su
 * fila de `usuarios` bloqueada. Los tokens personales solo se conservan al cambiarla por caducidad: es un cambio de rutina.
 */
async function fijarContrasena(
  trx: Transaction<Database>,
  p: {
    usuarioId: number;
    nueva: string;
    momento: Date;
    motivo: "propia" | "caducidad";
    /** La sesión que sigue abierta. */
    sesionId?: string;
  },
): Promise<void> {
  const { usuarioId, momento, motivo, sesionId } = p;
  await trx
    .updateTable("usuarios")
    .set({
      password_hash: await hash(p.nueva),
      contrasena_desde: momento,
      fallos_login: 0,
      bloqueado_hasta: null,
    })
    .where("id", "=", usuarioId)
    .execute();
  const { numDeletedRows: sesiones } = await trx
    .deleteFrom("sesiones")
    .where("usuario_id", "=", usuarioId)
    .$if(sesionId !== undefined, (q) => q.where("id", "!=", sesionId as string))
    .executeTakeFirst();
  // Quien la cambia porque sospecha de alguien no puede dejar viva otra forma de fijarla.
  const enlacesCancelados = await cancelarEnlaces(trx, usuarioId, momento);
  if (motivo === "propia") {
    await retirarTokensDe(trx, usuarioId, {
      ahora: momento,
      actorId: usuarioId,
      motivo: "contrasena",
    });
  }
  await anotarAdministracion(trx, {
    momento,
    actorId: usuarioId,
    accion: "contrasena_cambiada",
    sujetoId: usuarioId,
    detalle: { motivo, sesionesCerradas: Number(sesiones), enlacesCancelados },
  });
}

/** Cada persona cambia la suya, escribiendo la actual. Se pueden repetir contraseñas anteriores. */
export function registrarContrasena(
  app: FastifyInstance,
  deps: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
): void {
  app.post("/api/contrasena", async (request, reply) => {
    const identidad = await requerirSesion(deps, request, reply);
    if (!identidad) return;
    if (identidad.suplantacion) return reply.code(403).send({ error: SUPLANTANDO });
    const entrada = cambioSchema.safeParse(request.body);
    if (!entrada.success || entrada.data.nueva === undefined) {
      return reply.code(400).send({ error: FALTAN_DATOS });
    }
    const { actual, nueva } = entrada.data;
    if (!contrasenaValida(nueva)) return reply.code(400).send({ error: MENSAJE_CONTRASENA });

    const resultado = await confirmandoContrasena(
      deps,
      limite,
      bloqueo,
      request,
      reply,
      identidad,
      actual,
      { error: ACTUAL_INCORRECTA },
      async (trx, usuario, momento) => {
        const error = motivoDeRechazo(nueva, actual, usuario.email);
        if (error) return { tipo: "no-vale", error } as const;
        await fijarContrasena(trx, {
          usuarioId: usuario.id,
          nueva,
          momento,
          motivo: "propia",
          sesionId: identidad.sesionId,
        });
        return { tipo: "ok" } as const;
      },
    );
    if (!resultado) return;
    if (resultado.tipo === "no-vale") return reply.code(400).send({ error: resultado.error });
    // Con la contraseña nueva se entra ya, también desde una dirección que estaba bloqueada.
    bloqueo.olvidar(identidad.actorId);
    return reply.code(204).send();
  });

  /**
   * Quien tiene la contraseña caducada elige otra y entra, todo en una transacción. Vuelve a comprobar lo mismo que el
   * inicio de sesión, con sus mismos límites y cuentas de fallos, y solo vale si de verdad ha caducado: sin sesión no se
   * cambia ninguna otra.
   */
  app.post("/api/auth/contrasena-caducada", async (request, reply) => {
    const momento = deps.ahora();
    const { ip } = request;
    if (limite.superado(ip, momento.getTime())) return demasiadosIntentos(reply);
    limite.anotar(ip, momento.getTime());
    const entrada = caducadaSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: "Datos de acceso no válidos." });
    const { email, actual, nueva } = entrada.data;
    if (!contrasenaValida(nueva)) {
      // No se ha probado ninguna contraseña: no es un fallo.
      limite.devolver(ip);
      return reply.code(400).send({ error: MENSAJE_CONTRASENA });
    }

    const resultado = await deps.db.transaction().execute(async (trx) => {
      const acceso = await comprobarAcceso(trx, deps, { ip, momento, bloqueo }, email, actual);
      if (acceso.tipo === "incorrecto") return acceso;
      if (!acceso.caducada) return { tipo: "rechazo", estado: 409, error: NO_CADUCADA } as const;
      const { id, email: correo } = acceso.usuario;
      const error = motivoDeRechazo(nueva, actual, correo);
      if (error) return { tipo: "rechazo", estado: 400, error } as const;
      await fijarContrasena(trx, { usuarioId: id, nueva, momento, motivo: "caducidad" });
      const darCookie = await abrirSesion(
        trx,
        request,
        reply,
        id,
        momento,
        deps.plazos,
        deps.cookieSegura,
      );
      return { tipo: "ok", id, darCookie } as const;
    });
    if (resultado.tipo === "incorrecto") return rechazarAcceso(request, reply, resultado);
    limite.devolver(ip);
    if (resultado.tipo === "rechazo") {
      return reply.code(resultado.estado).send({ error: resultado.error });
    }
    bloqueo.olvidar(resultado.id);
    resultado.darCookie();
    return reply.code(204).send();
  });
}
