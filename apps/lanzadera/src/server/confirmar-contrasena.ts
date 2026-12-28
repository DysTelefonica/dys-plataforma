import { verify } from "@node-rs/argon2";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Transaction } from "kysely";
import {
  type AuthDeps,
  anotarFalloDeContrasena,
  anotarRechazo,
  avisarCuentaBloqueada,
  type BloqueoPorDireccion,
  cuentaBloqueada,
  demasiadosIntentos,
  type LimiteIp,
} from "./auth.js";
import type { Database } from "./db.js";
import type { Identidad } from "./suplantacion.js";

type Cuenta = { id: number; email: string; password_hash: string };

/**
 * Lo que comparten las acciones que piden la contraseña de quien tiene la sesión (cambiarla, crear un token):
 * los mismos límites por dirección, el mismo bloqueo de la cuenta y la misma cuenta de fallos que el inicio de sesión.
 * Reserva el intento antes de esperar a Argon2 y lo devuelve si no era un fallo. `accion` se ejecuta con la fila de
 * la persona bloqueada y la contraseña ya comprobada, en la misma transacción. Si la contraseña no vale o la cuenta
 * está bloqueada, responde y devuelve `undefined` sin ejecutarla; el fallo queda anotado. Con `accion` ya hecha,
 * devuelve su resultado sin responder: es quien llama quien contesta.
 */
export async function confirmandoContrasena<T>(
  { db, ahora, correo }: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
  request: FastifyRequest,
  reply: FastifyReply,
  identidad: Identidad,
  contrasena: string,
  incorrecta: { error: string; campo?: string },
  accion: (trx: Transaction<Database>, usuario: Cuenta, momento: Date) => Promise<T>,
): Promise<T | undefined> {
  const momento = ahora();
  const donde = { ip: request.ip, momento, bloqueo };
  if (limite.superado(request.ip, momento.getTime())) {
    await demasiadosIntentos(reply);
    return undefined;
  }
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
    if (!(await verify(usuario.password_hash, contrasena).catch(() => false))) {
      const bloqueada = await anotarFalloDeContrasena(trx, usuario, donde, correo);
      return { tipo: "incorrecta", bloqueada } as const;
    }
    return { tipo: "ok", hecho: await accion(trx, usuario, momento) } as const;
  });

  if (resultado.tipo === "bloqueada") {
    await demasiadosIntentos(reply);
    return undefined;
  }
  if (resultado.tipo === "incorrecta") {
    if (resultado.bloqueada) avisarCuentaBloqueada(request, identidad.actorId);
    await reply.code(400).send(incorrecta);
    return undefined;
  }
  limite.devolver(request.ip);
  return resultado.hecho;
}
