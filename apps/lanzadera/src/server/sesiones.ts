import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { CABECERA_DE_FONDO } from "../shared/sesion.js";
import type { Database } from "./db.js";

export const COOKIE = "lanzadera_sid";

/** Cuánto vive una sesión. La actividad renueva la inactividad, nunca el máximo. */
export type PlazosSesion = { inactividadMs: number; maximoMs: number };
export const PLAZOS_POR_DEFECTO: PlazosSesion = {
  inactividadMs: 60 * 60_000,
  maximoMs: 8 * 60 * 60_000,
};
/** La última actividad se guarda como mucho una vez cada tanto: no se escribe en cada petición. */
export const RENOVACION_MS = 5 * 60_000;

const hashId = (token: string) => createHash("sha256").update(token).digest("hex");

export type Sesion = {
  /** Hash del identificador de la sesión (la clave en BD). */
  id: string;
  /** La persona que ha iniciado sesión, también durante una suplantación. */
  usuarioId: number;
  /** Su correo (en minúsculas), con el que se busca en el legacy. */
  correo: string;
  suplantacionId: number | null;
};

/** Crea la sesión en BD y la deja en una cookie firmada con el identificador opaco. */
export async function iniciarSesion(
  db: Kysely<Database>,
  request: FastifyRequest,
  reply: FastifyReply,
  usuarioId: number,
  ahora: Date,
  plazos: PlazosSesion,
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(ahora.getTime() + plazos.maximoMs);
  await db
    .deleteFrom("sesiones")
    .where((eb) =>
      eb.or([
        eb("expira_en", "<=", ahora),
        eb("ultima_actividad", "<=", new Date(ahora.getTime() - plazos.inactividadMs)),
      ]),
    )
    .execute();
  await db
    .insertInto("sesiones")
    .values({
      id: hashId(token),
      usuario_id: usuarioId,
      expira_en: expiraEn,
      ultima_actividad: ahora,
    })
    .execute();
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // Con trustProxy, `protocol` respeta X-Forwarded-Proto.
    secure: request.protocol === "https",
    path: "/",
    expires: expiraEn,
    signed: true,
  });
}

function tokenDe(request: FastifyRequest): string | null {
  const raw = request.cookies[COOKIE];
  if (!raw) return null;
  const { valid, value } = request.unsignCookie(raw);
  return valid && value ? value : null;
}

/**
 * Devuelve la sesión vigente de la petición, o `null` si no hay cookie válida o ha caducado, por inactividad o por
 * llegar al máximo. Si la petición es de la persona y no de fondo, cuenta como actividad.
 */
export async function sesionDe(
  db: Kysely<Database>,
  request: FastifyRequest,
  ahora: Date,
  { inactividadMs }: PlazosSesion,
): Promise<Sesion | null> {
  const token = tokenDe(request);
  if (!token) return null;
  const id = hashId(token);
  const fila = await db
    .selectFrom("sesiones as s")
    .innerJoin("usuarios as u", "u.id", "s.usuario_id")
    .select(["s.usuario_id", "s.suplantacion_id", "s.ultima_actividad", "u.email"])
    .where("s.id", "=", id)
    .where("s.expira_en", ">", ahora)
    .where("s.ultima_actividad", ">", new Date(ahora.getTime() - inactividadMs))
    .executeTakeFirst();
  if (!fila) return null;

  const renovarAntesDe = new Date(ahora.getTime() - RENOVACION_MS);
  if (!request.headers[CABECERA_DE_FONDO] && fila.ultima_actividad <= renovarAntesDe) {
    await db
      .updateTable("sesiones")
      .set({ ultima_actividad: ahora })
      .where("id", "=", id)
      // Si otra petición simultánea ya la ha renovado, no se escribe otra vez.
      .where("ultima_actividad", "<=", renovarAntesDe)
      .execute();
  }
  return {
    id,
    usuarioId: fila.usuario_id,
    correo: fila.email,
    suplantacionId: fila.suplantacion_id,
  };
}

export async function cerrarSesion(
  db: Kysely<Database>,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = tokenDe(request);
  if (token) await db.deleteFrom("sesiones").where("id", "=", hashId(token)).execute();
  reply.clearCookie(COOKIE, { path: "/" });
}
