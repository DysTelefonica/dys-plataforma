import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Kysely } from "kysely";
import { loginSchema } from "../../../shared/auth.js";
import type { Database } from "../../db.js";
import { cerrarSesion, iniciarSesion } from "./sesiones.js";
import { finalizar } from "./suplantacion.js";

export const MAX_FALLOS = 5;
export const BLOQUEO_MS = 15 * 60 * 1000;

/** Fallos de login por IP y ventana. Solo cuentan los fallos: detrás de Citrix o de un NAT muchas personas comparten IP. */
export const MAX_INTENTOS_IP = 50;
export const VENTANA_INTENTOS_MS = 15 * 60 * 1000;
const MAX_IPS_EN_MEMORIA = 10_000;

export type AuthDeps = { db: Kysely<Database>; ahora: () => Date };

const incorrecto = (reply: FastifyReply) =>
  reply.code(401).send({ error: "Correo o contraseña incorrectos." });

export function registrarAuth(app: FastifyInstance, deps: AuthDeps): void {
  const { db, ahora } = deps;
  // Hash de relleno, calculado al arrancar: verificarlo cuando el correo no existe iguala el tiempo de respuesta.
  const relleno = hash("relleno-sin-usuario");
  const fallosPorIp = new Map<string, { desde: number; total: number }>();

  /** Fallos vigentes de la IP en su ventana (0 si la ventana ya venció). */
  const fallosDe = (ip: string, ahoraMs: number): number => {
    const v = fallosPorIp.get(ip);
    return v && ahoraMs - v.desde < VENTANA_INTENTOS_MS ? v.total : 0;
  };

  /** Anota un fallo. El mapa está acotado: al llenarse se descarta la entrada más antigua. */
  const anotarFallo = (ip: string, ahoraMs: number): void => {
    const previo = fallosPorIp.get(ip);
    const actual =
      previo && ahoraMs - previo.desde < VENTANA_INTENTOS_MS
        ? { desde: previo.desde, total: previo.total + 1 }
        : { desde: ahoraMs, total: 1 };
    fallosPorIp.delete(ip);
    if (fallosPorIp.size >= MAX_IPS_EN_MEMORIA) {
      const masAntigua = fallosPorIp.keys().next().value;
      if (masAntigua !== undefined) fallosPorIp.delete(masAntigua);
    }
    fallosPorIp.set(ip, actual);
  };

  /** Devuelve la reserva de un intento que acabó bien. */
  const devolverFallo = (ip: string): void => {
    const v = fallosPorIp.get(ip);
    if (v && v.total > 0) v.total -= 1;
  };

  app.post("/api/auth/login", async (request, reply) => {
    // El intento se reserva como fallo ANTES de esperar a Argon2, para que una ráfaga concurrente
    // no pase entera antes de contarse; si acaba bien, se devuelve.
    if (fallosDe(request.ip, ahora().getTime()) >= MAX_INTENTOS_IP) {
      app.observability.audit({
        action: "auth.login",
        outcome: "failure",
        resource: { type: "session", id: "login" },
        message: "Login blocked by IP rate limit",
        details: { reason: "rate_limited" },
      });
      return reply
        .code(429)
        .header("Retry-After", String(VENTANA_INTENTOS_MS / 1000))
        .send({ error: "Demasiados intentos. Inténtalo de nuevo más tarde." });
    }
    anotarFallo(request.ip, ahora().getTime());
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

    if (resultado.tipo === "incorrecto") {
      app.observability.audit({
        action: "auth.login",
        outcome: "failure",
        resource: { type: "session", id: "login" },
        message: "Login failed due to invalid credentials or locked account",
        details: { reason: "invalid_credentials" },
      });
      return incorrecto(reply);
    }
    devolverFallo(request.ip);
    await iniciarSesion(db, request, reply, resultado.usuarioId, ahoraMs);
    app.observability.audit({
      action: "auth.login",
      outcome: "success",
      resource: { type: "session", id: String(resultado.usuarioId) },
      user: { id: String(resultado.usuarioId) },
      message: "User session started",
    });
    return reply.code(204).send();
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const suplantacion = request.contexto?.suplantacion;
    if (suplantacion) {
      await finalizar(db, suplantacion.id, ahora());
      if (request.auditoria) request.auditoria.detalle.evento = "logout";
    }
    await cerrarSesion(db, request, reply);
    app.observability.audit({
      action: "auth.logout",
      outcome: "success",
      resource: { type: "session", id: request.identidad?.usuarioId ?? "anonymous" },
      message: "User session closed",
    });
    return reply.code(204).send();
  });
}
