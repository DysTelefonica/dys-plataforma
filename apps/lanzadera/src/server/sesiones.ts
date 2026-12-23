import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import type { Database } from "./db.js";

export const COOKIE = "lanzadera_sid";
export const DURACION_SESION_MS = 8 * 60 * 60 * 1000;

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
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(ahora.getTime() + DURACION_SESION_MS);
  await db.deleteFrom("sesiones").where("expira_en", "<", ahora).execute();
  await db
    .insertInto("sesiones")
    .values({ id: hashId(token), usuario_id: usuarioId, expira_en: expiraEn })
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

/** Devuelve la sesión vigente de la petición, o `null` si no hay cookie válida o ha caducado. */
export async function sesionDe(
  db: Kysely<Database>,
  request: FastifyRequest,
  ahora: Date,
): Promise<Sesion | null> {
  const token = tokenDe(request);
  if (!token) return null;
  const id = hashId(token);
  const fila = await db
    .selectFrom("sesiones as s")
    .innerJoin("usuarios as u", "u.id", "s.usuario_id")
    .select(["s.usuario_id", "s.suplantacion_id", "u.email"])
    .where("s.id", "=", id)
    .where("s.expira_en", ">", ahora)
    .executeTakeFirst();
  return fila
    ? { id, usuarioId: fila.usuario_id, correo: fila.email, suplantacionId: fila.suplantacion_id }
    : null;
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
