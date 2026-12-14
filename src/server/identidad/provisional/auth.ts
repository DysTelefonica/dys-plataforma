import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Kysely } from "kysely";
import { loginSchema } from "../../../shared/auth.js";
import type { Database } from "../../db.js";
import { cerrarSesion, iniciarSesion } from "./sesiones.js";
import { finalizar } from "./suplantacion.js";

export const MAX_FALLOS = 5;
export const BLOQUEO_MS = 15 * 60 * 1000;

export type AuthDeps = { db: Kysely<Database>; ahora: () => Date };

const incorrecto = (reply: FastifyReply) =>
  reply.code(401).send({ error: "Correo o contraseña incorrectos." });

export function registrarAuth(app: FastifyInstance, deps: AuthDeps): void {
  const { db, ahora } = deps;
  // Hash de relleno, calculado al arrancar: verificarlo cuando el correo no existe iguala el tiempo de respuesta.
  const relleno = hash("relleno-sin-usuario");

  app.post("/api/auth/login", async (request, reply) => {
    const entrada = loginSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: "Datos de acceso no válidos." });
    const { email, password } = entrada.data;
    const ahoraMs = ahora();

    // La fila se bloquea durante la comprobación para que los intentos concurrentes se cuenten.
    const resultado = await db.transaction().execute(async (trx) => {
      const usuario = await trx
        .selectFrom("expedientes.usuarios")
        .select(["id", "password_hash", "fallos_login", "bloqueado_hasta"])
        .where("email", "=", email.toLowerCase())
        .forUpdate()
        .executeTakeFirst();

      if (!usuario) {
        await verify(await relleno, password).catch(() => false);
        return { tipo: "incorrecto" } as const;
      }
      // Bloqueada: misma respuesta que una contraseña incorrecta (no revela que la cuenta existe),
      // sin comprobar la contraseña ni tocar el contador.
      if (usuario.bloqueado_hasta && usuario.bloqueado_hasta > ahoraMs) {
        await verify(await relleno, password).catch(() => false);
        return { tipo: "incorrecto" } as const;
      }

      const acierto = await verify(usuario.password_hash, password).catch(() => false);
      if (acierto) {
        await trx
          .updateTable("expedientes.usuarios")
          .set({ fallos_login: 0, bloqueado_hasta: null })
          .where("id", "=", usuario.id)
          .execute();
        return { tipo: "ok", usuarioId: usuario.id } as const;
      }

      // Un bloqueo ya vencido empieza la cuenta de cero.
      const previos = usuario.bloqueado_hasta ? 0 : usuario.fallos_login;
      const fallos = previos + 1;
      const hasta = fallos >= MAX_FALLOS ? new Date(ahoraMs.getTime() + BLOQUEO_MS) : null;
      await trx
        .updateTable("expedientes.usuarios")
        .set({ fallos_login: fallos, bloqueado_hasta: hasta })
        .where("id", "=", usuario.id)
        .execute();
      return { tipo: "incorrecto" } as const;
    });

    if (resultado.tipo === "incorrecto") return incorrecto(reply);
    await iniciarSesion(db, request, reply, resultado.usuarioId, ahoraMs);
    return reply.code(204).send();
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const suplantacion = request.contexto?.suplantacion;
    if (suplantacion) {
      await finalizar(db, suplantacion.id, ahora());
      if (request.auditoria) request.auditoria.detalle.evento = "logout";
    }
    await cerrarSesion(db, request, reply);
    return reply.code(204).send();
  });
}
