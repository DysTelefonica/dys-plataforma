import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { loginSchema, type Me } from "../shared/auth.js";
import type { Database } from "./db.js";
import { cerrarSesion, iniciarSesion } from "./sesiones.js";
import { finalizar, type Identidad, suplantacionPublica } from "./suplantacion.js";

export const MAX_FALLOS = 5;
export const BLOQUEO_MS = 15 * 60 * 1000;

export type AuthDeps = { db: Kysely<Database>; ahora: () => Date };

const incorrecto = (reply: FastifyReply) =>
  reply.code(401).send({ error: "Correo o contraseña incorrectos." });

/**
 * Exige sesión: responde 401 y devuelve `null` si no la hay. La identidad la resuelve el control
 * de suplantación en cada petición; `efectivoId` es de quien son los datos (el sujeto si hay suplantación).
 */
export async function requerirSesion(
  _deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Identidad | null> {
  if (!request.identidad) {
    await reply.code(401).send({ error: "Sesión no iniciada." });
    return null;
  }
  return request.identidad;
}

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
        .selectFrom("usuarios")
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
          .updateTable("usuarios")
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
        .updateTable("usuarios")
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
    const suplantacion = request.identidad?.suplantacion;
    if (suplantacion) {
      await finalizar(db, suplantacion.id, ahora());
      if (request.auditoria) request.auditoria.detalle.evento = "logout";
    }
    await cerrarSesion(db, request, reply);
    return reply.code(204).send();
  });

  app.get("/api/me", async (request, reply): Promise<Me | undefined> => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return undefined;
    const usuario = await db
      .selectFrom("usuarios")
      .select(["id", "email", "nombre", "cargo", "es_admin"])
      .where("id", "=", sesion.efectivoId)
      .executeTakeFirstOrThrow();
    const apps = await db
      .selectFrom("aplicaciones as a")
      .leftJoin("accesos as x", (j) =>
        j.onRef("x.aplicacion_id", "=", "a.id").on("x.usuario_id", "=", usuario.id),
      )
      .select(["a.clave", "a.nombre", "a.descripcion", "x.perfil"])
      .orderBy("a.id")
      .execute();

    const aplicaciones: Me["aplicaciones"] = [];
    const otrasAplicaciones: Me["otrasAplicaciones"] = [];
    for (const { perfil, ...app } of apps) {
      if (perfil) aplicaciones.push({ ...app, perfil });
      else otrasAplicaciones.push(app);
    }
    return {
      ahora: ahora().toISOString(),
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        cargo: usuario.cargo,
      },
      esAdmin: usuario.es_admin,
      aplicaciones,
      otrasAplicaciones,
      suplantacion: sesion.suplantacion ? suplantacionPublica(sesion.suplantacion) : null,
    };
  });
}
