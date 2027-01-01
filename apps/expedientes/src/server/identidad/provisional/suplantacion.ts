import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import type { Modo, SuplantacionActiva } from "../../../shared/suplantacion.js";
import { registrarControlSuplantacion } from "../../control-suplantacion.js";
import type { Database } from "../../db.js";
import type { AuthDeps } from "./auth.js";
import { sesionDe } from "./sesiones.js";

export type PersonaRef = { id: number; nombre: string };

export type SuplantacionEnCurso = {
  id: number;
  actor: PersonaRef;
  sujeto: PersonaRef;
  motivo: string;
  inicio: Date;
  finPrevisto: Date;
  modo: Modo;
  motivoActuar: string | null;
};

/** Lo que el adaptador sabe de la sesión: la sesión ya resuelta, con la caducidad aplicada. */
export type Contexto = {
  sesionId: string;
  /** La persona que ha iniciado sesión; es quien debe ser administradora para controlar la suplantación. */
  actorId: number;
  /** De quién son los datos que se devuelven: el sujeto mientras dura la suplantación, si no el actor. */
  efectivoId: number;
  suplantacion: SuplantacionEnCurso | null;
};

declare module "fastify" {
  interface FastifyRequest {
    /** Detalle propio del adaptador provisional; el resto de la aplicación usa `request.identidad`. */
    contexto: Contexto | null;
  }
}

/** Los únicos POST que siguen permitidos en solo lectura y sin confirmación (por patrón de ruta). */
const RUTA_LOGIN = "/api/auth/login";
const RUTAS_DE_CONTROL = new Set([
  RUTA_LOGIN,
  "/api/suplantacion",
  "/api/suplantacion/actuar",
  "/api/suplantacion/salir",
  "/api/auth/logout",
]);
const LOGIN_SUPLANTANDO = "Salga de la suplantación antes de iniciar sesión.";

/** El control común con lo que solo sabe este adaptador; además, no deja iniciar sesión suplantando. */
export function registrarControlProvisional(app: FastifyInstance, deps: AuthDeps): void {
  app.decorateRequest("contexto", null);
  registrarControlSuplantacion(app, deps, {
    rutasDeControl: RUTAS_DE_CONTROL,
    datosPropios: (request) => {
      const s = request.contexto?.suplantacion;
      if (!s) throw new Error("Falta la suplantación en el contexto del adaptador provisional");
      return { suplantacionId: s.id, motivoActuar: s.motivoActuar };
    },
  });
  app.addHook("onRequest", async (request, reply) => {
    if (
      request.contexto?.suplantacion &&
      request.method === "POST" &&
      request.routeOptions.url === RUTA_LOGIN
    ) {
      return reply.code(409).send({ error: LOGIN_SUPLANTANDO });
    }
  });
}

export function consultaSuplantaciones(db: Kysely<Database>) {
  return db
    .selectFrom("expedientes.suplantaciones as s")
    .innerJoin("expedientes.usuarios as a", "a.id", "s.actor_id")
    .innerJoin("expedientes.usuarios as u", "u.id", "s.sujeto_id")
    .select([
      "s.id",
      "s.actor_id",
      "a.nombre as actor_nombre",
      "s.sujeto_id",
      "u.nombre as sujeto_nombre",
      "s.motivo",
      "s.inicio",
      "s.fin_previsto",
      "s.fin_real",
      "s.modo_actuar_desde",
      "s.motivo_actuar",
      "s.finalizada_por",
      "a.es_admin as actor_es_admin",
      "u.es_admin as sujeto_es_admin",
    ]);
}
export type FilaSuplantacion = Awaited<
  ReturnType<ReturnType<typeof consultaSuplantaciones>["executeTakeFirstOrThrow"]>
>;

export const modoDe = (fila: Pick<FilaSuplantacion, "modo_actuar_desde">): Modo =>
  fila.modo_actuar_desde ? "actuar" : "ver";

export function cargarSuplantacion(db: Kysely<Database>, id: number) {
  return consultaSuplantaciones(db).where("s.id", "=", id).executeTakeFirst();
}

const aEnCurso = (f: FilaSuplantacion): SuplantacionEnCurso => ({
  id: f.id,
  actor: { id: f.actor_id, nombre: f.actor_nombre },
  sujeto: { id: f.sujeto_id, nombre: f.sujeto_nombre },
  motivo: f.motivo,
  inicio: f.inicio,
  finPrevisto: f.fin_previsto,
  modo: modoDe(f),
  motivoActuar: f.motivo_actuar,
});

/** La forma que se envía a la interfaz: los ids son opacos (cadenas). */
export const suplantacionPublica = (s: SuplantacionEnCurso): SuplantacionActiva => ({
  actor: { id: String(s.actor.id), nombre: s.actor.nombre },
  sujeto: { id: String(s.sujeto.id), nombre: s.sujeto.nombre },
  motivo: s.motivo,
  finPrevisto: s.finPrevisto.toISOString(),
  modo: s.modo,
});

export const aSuplantacionPublica = (f: FilaSuplantacion) => suplantacionPublica(aEnCurso(f));

async function cerrar(
  trx: Transaction<Database>,
  id: number,
  por: "actor" | "caducada" | "revocada",
  fin: Date,
): Promise<boolean> {
  const { numUpdatedRows } = await trx
    .updateTable("expedientes.suplantaciones")
    .set({ fin_real: fin, finalizada_por: por })
    .where("id", "=", id)
    .where("fin_real", "is", null)
    .executeTakeFirst();
  if (numUpdatedRows === 0n) return false;
  await trx
    .updateTable("expedientes.sesiones")
    .set({ suplantacion_id: null })
    .where("suplantacion_id", "=", id)
    .execute();
  return true;
}

/** Añade el evento al detalle de la fila de auditoría de la petición, dentro de la transacción de quien lo provoca. */
export async function anotarEvento(
  trx: Transaction<Database>,
  filaId: number | undefined,
  detalle: Record<string, unknown>,
): Promise<void> {
  if (filaId === undefined) return;
  await trx
    .updateTable("expedientes.auditoria")
    .set({ detalle: sql`detalle || ${JSON.stringify(detalle)}::jsonb` })
    .where("id", "=", filaId)
    .execute();
}

/**
 * Termina la suplantación y devuelve la sesión a la persona administradora. `false` si ya estaba terminada.
 * El evento de la petición se anota en la misma transacción: si falla, no se cierra nada.
 */
export function finalizar(
  db: Kysely<Database>,
  id: number,
  fin: Date,
  anotar?: { filaId: number | undefined; detalle: Record<string, unknown> },
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    if (!(await cerrar(trx, id, "actor", fin))) return false;
    if (anotar) await anotarEvento(trx, anotar.filaId, anotar.detalle);
    return true;
  });
}

/** Cierra como «revocada» una suplantación cuyos roles ya no la permiten, con su evento en la auditoría. */
async function revocar(
  db: Kysely<Database>,
  request: FastifyRequest,
  fila: Pick<FilaSuplantacion, "id" | "actor_id" | "sujeto_id">,
  momento: Date,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (!(await cerrar(trx, fila.id, "revocada", momento))) return;
    await trx
      .insertInto("expedientes.auditoria")
      .values({
        momento,
        actor_id: fila.actor_id,
        sujeto_id: fila.sujeto_id,
        suplantacion_id: fila.id,
        metodo: "SISTEMA",
        ruta: "revocada",
        ip: request.ip,
        resultado: null,
        detalle: { evento: "revocada" },
      })
      .execute();
  });
}

/** Cierra como «caducada» las suplantaciones vencidas, con su evento en la auditoría. */
async function caducar(
  db: Kysely<Database>,
  request: FastifyRequest,
  vencidas: Pick<FilaSuplantacion, "id" | "actor_id" | "sujeto_id" | "fin_previsto">[],
): Promise<void> {
  for (const v of vencidas) {
    await db.transaction().execute(async (trx) => {
      if (!(await cerrar(trx, v.id, "caducada", v.fin_previsto))) return;
      await trx
        .insertInto("expedientes.auditoria")
        .values({
          momento: v.fin_previsto,
          actor_id: v.actor_id,
          sujeto_id: v.sujeto_id,
          suplantacion_id: v.id,
          // Evento del sistema: no es la petición que lo detectó.
          metodo: "SISTEMA",
          ruta: "caducidad",
          ip: request.ip,
          resultado: null,
          detalle: { evento: "caducada" },
        })
        .execute();
    });
  }
}

/** Cierra todas las vencidas, las use o no alguien (p. ej. la sesión ya no existe). */
export async function caducarVencidas(
  { db, ahora }: AuthDeps,
  request: FastifyRequest,
): Promise<void> {
  const vencidas = await db
    .selectFrom("expedientes.suplantaciones")
    .select(["id", "actor_id", "sujeto_id", "fin_previsto"])
    .where("fin_real", "is", null)
    .where("fin_previsto", "<=", ahora())
    .execute();
  await caducar(db, request, vencidas);
}

/** Resuelve la sesión de la petición; si su suplantación ha vencido, la cierra y devuelve a la persona administradora. */
export async function resolverContexto(
  { db, ahora }: AuthDeps,
  request: FastifyRequest,
): Promise<Contexto | null> {
  const momento = ahora();
  const sesion = await sesionDe(db, request, momento);
  if (!sesion) return null;
  const propia: Contexto = {
    sesionId: sesion.id,
    actorId: sesion.usuarioId,
    efectivoId: sesion.usuarioId,
    suplantacion: null,
  };
  if (sesion.suplantacionId === null) return propia;

  const fila = await cargarSuplantacion(db, sesion.suplantacionId);
  if (!fila || fila.fin_real) return propia;
  if (fila.fin_previsto <= momento) {
    await caducar(db, request, [fila]);
    return propia;
  }
  // Los roles se vuelven a comprobar en cada petición: quien suplanta debe seguir siendo admin y el sujeto no.
  if (!fila.actor_es_admin || fila.sujeto_es_admin) {
    await revocar(db, request, fila, momento);
    return propia;
  }
  return { ...propia, efectivoId: fila.sujeto_id, suplantacion: aEnCurso(fila) };
}

/** Exige sesión y que quien la inició sea administrador, también mientras está viendo como otra persona. */
export async function requerirAdmin(
  { db }: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Contexto | null> {
  const contexto = request.contexto;
  if (!contexto) {
    await reply.code(401).send({ error: "Sesión no iniciada." });
    return null;
  }
  const actor = await db
    .selectFrom("expedientes.usuarios")
    .select("es_admin")
    .where("id", "=", contexto.actorId)
    .executeTakeFirst();
  if (!actor?.es_admin) {
    await reply.code(403).send({ error: "Solo las personas administradoras pueden hacer esto." });
    return null;
  }
  return contexto;
}
