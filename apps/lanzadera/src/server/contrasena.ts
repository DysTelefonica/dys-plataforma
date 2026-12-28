import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loginSchema } from "../shared/auth.js";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import { contrasenaValida, MENSAJE_CONTRASENA } from "../shared/personas.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import {
  type AuthDeps,
  anotarFalloDeContrasena,
  anotarRechazo,
  avisarCuentaBloqueada,
  type BloqueoPorDireccion,
  cuentaBloqueada,
  demasiadosIntentos,
  type LimiteIp,
  requerirSesion,
} from "./auth.js";
import { cancelarEnlaces } from "./enlaces.js";

const SUPLANTANDO =
  "No se puede cambiar la contraseña mientras se ve o se actúa como otra persona.";
const FALTAN_DATOS = "Escriba su contraseña actual y la nueva.";
// Nunca un 401: la web lo entendería como una sesión caducada.
const ACTUAL_INCORRECTA = "La contraseña actual no es correcta.";
const IGUAL = "La contraseña nueva debe ser distinta de la actual.";

const cambioSchema = z.object({ actual: loginSchema.shape.password, nueva: z.unknown() });

/** Cada persona cambia la suya, escribiendo la actual. Se pueden repetir contraseñas anteriores. */
export function registrarContrasena(
  app: FastifyInstance,
  deps: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
): void {
  const { db, ahora, correo } = deps;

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

    const momento = ahora();
    const donde = { ip: request.ip, momento, bloqueo };
    // Como en el inicio de sesión: se reserva como fallo antes de esperar a Argon2 y se devuelve si no lo era.
    if (limite.superado(request.ip, momento.getTime())) return demasiadosIntentos(reply);
    limite.anotar(request.ip, momento.getTime());

    const resultado = await db.transaction().execute(async (trx) => {
      const usuario = await trx
        .selectFrom("usuarios")
        .select(["id", "email", "password_hash", "fallos_login", "bloqueado_hasta"])
        .where("id", "=", identidad.actorId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (cuentaBloqueada(usuario, donde)) {
        await anotarRechazo(trx, donde, "bloqueo", usuario.id);
        return { tipo: "bloqueada" } as const;
      }
      if (!(await verify(usuario.password_hash, actual).catch(() => false))) {
        const bloqueada = await anotarFalloDeContrasena(trx, usuario, donde, correo);
        return { tipo: "incorrecta", bloqueada } as const;
      }
      if (nueva === actual) return { tipo: "no-vale", error: IGUAL } as const;
      if (contrasenaDebil(nueva, usuario.email)) {
        return { tipo: "no-vale", error: MENSAJE_CONTRASENA_DEBIL } as const;
      }

      await trx
        .updateTable("usuarios")
        .set({ password_hash: await hash(nueva), fallos_login: 0, bloqueado_hasta: null })
        .where("id", "=", usuario.id)
        .execute();
      const { numDeletedRows: sesiones } = await trx
        .deleteFrom("sesiones")
        .where("usuario_id", "=", usuario.id)
        .where("id", "!=", identidad.sesionId)
        .executeTakeFirst();
      // Quien la cambia porque sospecha de alguien no puede dejar viva otra forma de fijarla.
      const enlacesCancelados = await cancelarEnlaces(trx, usuario.id, momento);
      await anotarAdministracion(trx, {
        momento,
        actorId: usuario.id,
        accion: "contrasena_cambiada",
        sujetoId: usuario.id,
        detalle: { sesionesCerradas: Number(sesiones), enlacesCancelados },
      });
      return { tipo: "ok" } as const;
    });

    if (resultado.tipo === "bloqueada") return demasiadosIntentos(reply);
    if (resultado.tipo === "incorrecta") {
      if (resultado.bloqueada) avisarCuentaBloqueada(request, identidad.actorId);
      return reply.code(400).send({ error: ACTUAL_INCORRECTA });
    }
    limite.devolver(request.ip);
    if (resultado.tipo === "no-vale") return reply.code(400).send({ error: resultado.error });
    // Con la contraseña nueva se entra ya, también desde una dirección que estaba bloqueada.
    bloqueo.olvidar(identidad.actorId);
    return reply.code(204).send();
  });
}
