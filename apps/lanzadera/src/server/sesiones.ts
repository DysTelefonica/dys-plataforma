import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { expressionBuilder, type Kysely, type Transaction } from "kysely";
import { CABECERA_DE_FONDO } from "../shared/sesion.js";
import type { Database, SesionesTable } from "./db.js";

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

/**
 * Crea la sesión y anota la entrada en la transacción de quien llama. Devuelve cómo dejarla en una cookie firmada con el
 * identificador opaco: solo se llama con la transacción ya confirmada.
 */
export async function abrirSesion(
  trx: Transaction<Database>,
  request: FastifyRequest,
  reply: FastifyReply,
  usuarioId: number,
  ahora: Date,
  plazos: PlazosSesion,
  cookieSegura = false,
): Promise<() => void> {
  const token = randomBytes(32).toString("base64url");
  const expiraEn = new Date(ahora.getTime() + plazos.maximoMs);
  const id = hashId(token);
  await trx
    .insertInto("sesiones")
    .values({ id, usuario_id: usuarioId, expira_en: expiraEn, ultima_actividad: ahora })
    .execute();
  await trx
    .insertInto("accesos_sesion")
    .values({
      momento: ahora,
      evento: "entrada",
      motivo: null,
      usuario_id: usuarioId,
      sesion_id: id,
      ip: request.ip,
    })
    .execute();
  return () => {
    reply.setCookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      // En producción se exige `Secure` salvo opt-out; fuera de ella, `protocol` respeta X-Forwarded-Proto con trustProxy.
      secure: cookieSegura || request.protocol === "https",
      path: "/",
      expires: expiraEn,
      signed: true,
    });
  };
}

/**
 * Abre la sesión y deja su cookie. En la misma transacción retira las sesiones caducadas de cualquiera, anotando cuándo
 * caducó cada una.
 */
export async function iniciarSesion(
  db: Kysely<Database>,
  request: FastifyRequest,
  reply: FastifyReply,
  usuarioId: number,
  ahora: Date,
  plazos: PlazosSesion,
  cookieSegura = false,
): Promise<void> {
  const darCookie = await db.transaction().execute(async (trx) => {
    const caducadas = await trx
      .deleteFrom("sesiones")
      .where((eb) =>
        eb.or([
          eb("expira_en", "<=", ahora),
          eb("ultima_actividad", "<=", new Date(ahora.getTime() - plazos.inactividadMs)),
        ]),
      )
      .returning(["id", "usuario_id", "expira_en", "ultima_actividad"])
      .execute();
    if (caducadas.length > 0) {
      await trx
        .insertInto("accesos_sesion")
        .values(
          caducadas.map((s) => ({
            momento: new Date(
              Math.min(s.expira_en.getTime(), s.ultima_actividad.getTime() + plazos.inactividadMs),
            ),
            evento: "caducidad" as const,
            motivo: null,
            usuario_id: s.usuario_id,
            sesion_id: s.id,
            ip: null,
          })),
        )
        .execute();
    }
    return abrirSesion(trx, request, reply, usuarioId, ahora, plazos, cookieSegura);
  });
  darCookie();
}

function tokenDe(request: FastifyRequest): string | null {
  const raw = request.cookies[COOKIE];
  if (!raw) return null;
  const { valid, value } = request.unsignCookie(raw);
  return valid && value ? value : null;
}

/** La condición de una sesión vigente, sobre `sesiones as s`: ni sin actividad más del plazo, ni pasado el máximo. */
export function sesionVigente(ahora: Date, { inactividadMs }: PlazosSesion) {
  const eb = expressionBuilder<{ s: SesionesTable }, "s">();
  return eb.and([
    eb("s.expira_en", ">", ahora),
    eb("s.ultima_actividad", ">", new Date(ahora.getTime() - inactividadMs)),
  ]);
}

/**
 * Devuelve la sesión vigente de la petición, o `null` si no hay cookie válida o ha caducado, por inactividad o por
 * llegar al máximo. Si la petición es de la persona y no de fondo, cuenta como actividad, salvo con `renovar` en falso.
 */
export async function sesionDe(
  db: Kysely<Database>,
  request: FastifyRequest,
  ahora: Date,
  plazos: PlazosSesion,
  renovar = true,
): Promise<Sesion | null> {
  const token = tokenDe(request);
  if (!token) return null;
  const id = hashId(token);
  const fila = await db
    .selectFrom("sesiones as s")
    .innerJoin("usuarios as u", "u.id", "s.usuario_id")
    .select(["s.usuario_id", "s.suplantacion_id", "s.ultima_actividad", "u.email"])
    .where("s.id", "=", id)
    .where(sesionVigente(ahora, plazos))
    .executeTakeFirst();
  if (!fila) return null;

  const renovarAntesDe = new Date(ahora.getTime() - RENOVACION_MS);
  if (renovar && !request.headers[CABECERA_DE_FONDO] && fila.ultima_actividad <= renovarAntesDe) {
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

/** Cierra la sesión y anota la salida, las dos cosas o ninguna. */
export async function cerrarSesion(
  db: Kysely<Database>,
  request: FastifyRequest,
  reply: FastifyReply,
  ahora: Date,
): Promise<void> {
  const token = tokenDe(request);
  if (token) {
    await db.transaction().execute(async (trx) => {
      const cerrada = await trx
        .deleteFrom("sesiones")
        .where("id", "=", hashId(token))
        .returning(["id", "usuario_id"])
        .executeTakeFirst();
      if (!cerrada) return;
      await trx
        .insertInto("accesos_sesion")
        .values({
          momento: ahora,
          evento: "salida",
          motivo: null,
          usuario_id: cerrada.usuario_id,
          sesion_id: cerrada.id,
          ip: request.ip,
        })
        .execute();
    });
  }
  reply.clearCookie(COOKIE, { path: "/" });
}
