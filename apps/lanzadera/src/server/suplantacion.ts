import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely, Transaction } from "kysely";
import type { Modo, SuplantacionActiva } from "../shared/suplantacion.js";
import type { AuthDeps } from "./auth.js";
import type { Database } from "./db.js";
import { personaLegacyDe } from "./permisos-legacy.js";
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

/** Quién hace la petición y a quién ve: la sesión ya resuelta, con la caducidad aplicada. */
export type Identidad = {
  sesionId: string;
  /** La persona que ha iniciado sesión; es quien debe ser administradora para controlar la suplantación. */
  actorId: number;
  /** Su correo (en minúsculas), con el que se busca en el legacy. */
  actorCorreo: string;
  /** ¿La persona que ha iniciado sesión es administradora general en el legacy? Se lee en cada petición. */
  actorEsAdmin: boolean;
  /** De quién son los datos que se devuelven: el sujeto mientras dura la suplantación, si no el actor. */
  efectivoId: number;
  /** Correo (en minúsculas) de la persona de `efectivoId`, con el que se buscan sus permisos en el legacy. */
  efectivoCorreo: string;
  suplantacion: SuplantacionEnCurso | null;
};

/** Lo que se anota en la auditoría de una petición hecha durante una suplantación. */
export type AuditoriaPeticion = {
  suplantacionId: number;
  actorId: number;
  actorNombre: string;
  sujetoId: number;
  motivoActuar: string | null;
  /** IP de la conexión, tomada al recibir la petición; si la conexión ya no la tiene, «desconocida». */
  ip: string;
  detalle: Record<string, unknown>;
  /** Fila «pendiente» ya insertada en `auditoria` antes de ejecutar el manejador. */
  filaId?: number;
  /** Aviso ya insertado junto a la fila pendiente (solo escrituras actuando). */
  avisoId?: number;
};

/** IP de la petición para la auditoría; una conexión ya cerrada puede no tener dirección. */
export const ipDe = (request: Pick<FastifyRequest, "ip">): string =>
  request.ip?.trim() || "desconocida";

declare module "fastify" {
  interface FastifyRequest {
    identidad: Identidad | null;
    auditoria: AuditoriaPeticion | null;
  }
}

const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Los únicos POST que siguen permitidos en solo lectura y sin confirmación (por patrón de ruta). */
const RUTAS_DE_CONTROL = new Set([
  "/api/suplantacion",
  "/api/suplantacion/actuar",
  "/api/suplantacion/salir",
  "/api/auth/logout",
]);

/** Por donde pregunta la puerta, en cada petición a una aplicación. Aplica sus propias reglas (`pase.ts`). */
export const RUTA_PASE = "/api/interno/pase";

/** La que pone la puerta, siempre, en la pregunta por el pase. `1`: el menú; `entrada`: los totales de una aplicación. */
export const MARCA_SIN_ANOTAR = "x-puerta-sin-anotar";
export const SOLO_LECTURA_DE_RESUMEN = "entrada";

/** Solo en la pregunta por el pase, que la puerta pone y el navegador no alcanza: en otra ruta no vale nada. */
const esLecturaDeResumen = (request: FastifyRequest) =>
  request.routeOptions.url === RUTA_PASE &&
  request.headers[MARCA_SIN_ANOTAR] === SOLO_LECTURA_DE_RESUMEN;

/** La piden las demás aplicaciones en cada página, solo lee y no se audita, ni siquiera durante una suplantación. */
export const RUTA_MARCO = "/api/marco";
const RUTA_AVISO_LEIDO = "/api/avisos/:id/leido";
const AVISOS_SUPLANTANDO = "No puede gestionar los avisos de otra persona mientras la ve.";
export const SOLO_LECTURA = "Solo lectura: está viendo como otra persona";
const CONFIRMACION_SIN_ACTUAR =
  "X-Confirmar-Actuar solo vale mientras está actuando como otra persona.";
/** Las que abren una sesión. */
const RUTAS_DE_ENTRADA = new Set(["/api/auth/login", "/api/auth/contrasena-caducada"]);
const LOGIN_SUPLANTANDO = "Salga de la suplantación antes de iniciar sesión.";
const FALTA_CONFIRMACION = "Confirme la acción: falta la cabecera X-Confirmar-Actuar.";

const bajoApi = (ruta: string) => ruta === "/api" || ruta.startsWith("/api/");

/** ¿Va a la API? La misma regla que `esApi` de `@dys/identidad`: se cambian juntas. Manda la ruta que Fastify ha enrutado. */
const esApi = (request: FastifyRequest) => {
  if (bajoApi(request.routeOptions?.url ?? "")) return true;
  let ruta = rutaDe(request);
  try {
    ruta = decodeURIComponent(ruta);
  } catch {
    // Ruta mal codificada: se trata como API para no saltarse el control.
    return true;
  }
  return bajoApi(ruta);
};

/** La ruta, sin consulta ni el origen que traiga la línea de petición: lo escribe quien llama. */
export const rutaDe = (request: FastifyRequest) =>
  (request.url.split("?")[0] ?? request.url).replace(/^https?:\/\/[^/]*/i, "");

export function consultaSuplantaciones(db: Kysely<Database>) {
  return db
    .selectFrom("suplantaciones as s")
    .innerJoin("usuarios as a", "a.id", "s.actor_id")
    .innerJoin("usuarios as u", "u.id", "s.sujeto_id")
    .select([
      "s.id",
      "s.actor_id",
      "a.nombre as actor_nombre",
      "s.sujeto_id",
      "u.nombre as sujeto_nombre",
      "u.email as sujeto_email",
      "s.motivo",
      "s.inicio",
      "s.fin_previsto",
      "s.fin_real",
      "s.modo_actuar_desde",
      "s.motivo_actuar",
      "s.finalizada_por",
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

/** La forma que se envía a la interfaz. */
export const suplantacionPublica = (s: SuplantacionEnCurso): SuplantacionActiva => ({
  actor: s.actor,
  sujeto: s.sujeto,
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
    .updateTable("suplantaciones")
    .set({ fin_real: fin, finalizada_por: por })
    .where("id", "=", id)
    .where("fin_real", "is", null)
    .executeTakeFirst();
  if (numUpdatedRows === 0n) return false;
  await trx
    .updateTable("sesiones")
    .set({ sujeto_id: null, suplantacion_id: null })
    .where("suplantacion_id", "=", id)
    .execute();
  return true;
}

/** Anota el evento de la petición, todavía sin su respuesta, dentro de la transacción de quien lo provoca. */
export async function anotarEvento(
  trx: Transaction<Database>,
  filaId: number | undefined,
  momento: Date,
  detalle: Record<string, unknown>,
): Promise<void> {
  if (filaId === undefined) return;
  await trx
    .insertInto("auditoria_resultados")
    .values({ auditoria_id: filaId, momento, resultado: null, detalle })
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
    if (anotar) await anotarEvento(trx, anotar.filaId, fin, anotar.detalle);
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
      .insertInto("auditoria")
      .values({
        momento,
        actor_id: fila.actor_id,
        sujeto_id: fila.sujeto_id,
        suplantacion_id: fila.id,
        metodo: "SISTEMA",
        ruta: "revocada",
        ip: ipDe(request),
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
        .insertInto("auditoria")
        .values({
          momento: v.fin_previsto,
          actor_id: v.actor_id,
          sujeto_id: v.sujeto_id,
          suplantacion_id: v.id,
          // Evento del sistema: no es la petición que lo detectó.
          metodo: "SISTEMA",
          ruta: "caducidad",
          ip: ipDe(request),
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
    .selectFrom("suplantaciones")
    .select(["id", "actor_id", "sujeto_id", "fin_previsto"])
    .where("fin_real", "is", null)
    .where("fin_previsto", "<=", ahora())
    .execute();
  await caducar(db, request, vencidas);
}

/** Resuelve la sesión de la petición; si su suplantación ha vencido, la cierra y devuelve a la persona administradora. */
async function resolverIdentidad(
  { db, ahora, plazos }: AuthDeps,
  request: FastifyRequest,
): Promise<Identidad | null> {
  const momento = ahora();
  const sesion = await sesionDe(db, request, momento, plazos, false);
  if (!sesion) return null;
  // Sin fila activa en el legacy la sesión ya no vale: responde igual que sin sesión.
  const actor = await personaLegacyDe(db, sesion.correo);
  if (!actor?.activa) {
    // Si estaba suplantando, la suplantación se cierra ahora: no espera a caducar.
    const abierta =
      sesion.suplantacionId === null
        ? undefined
        : await cargarSuplantacion(db, sesion.suplantacionId);
    if (abierta && !abierta.fin_real) await revocar(db, request, abierta, momento);
    await db.deleteFrom("sesiones").where("usuario_id", "=", sesion.usuarioId).execute();
    return null;
  }
  if (!esLecturaDeResumen(request) && !(await sesionDe(db, request, momento, plazos, true)))
    return null;
  const propia: Identidad = {
    sesionId: sesion.id,
    actorId: sesion.usuarioId,
    actorCorreo: sesion.correo,
    actorEsAdmin: actor.esAdministrador,
    efectivoId: sesion.usuarioId,
    efectivoCorreo: sesion.correo,
    suplantacion: null,
  };
  if (sesion.suplantacionId === null) return propia;

  const fila = await cargarSuplantacion(db, sesion.suplantacionId);
  if (!fila || fila.fin_real) return propia;
  if (fila.fin_previsto <= momento) {
    await caducar(db, request, [fila]);
    return propia;
  }
  // Los roles se vuelven a comprobar en cada petición: quien suplanta debe seguir siendo admin; el sujeto, seguir activo y no serlo.
  const sujeto = await personaLegacyDe(db, fila.sujeto_email);
  if (!actor.esAdministrador || !sujeto?.activa || sujeto.esAdministrador) {
    await revocar(db, request, fila, momento);
    return propia;
  }
  return {
    ...propia,
    efectivoId: fila.sujeto_id,
    efectivoCorreo: fila.sujeto_email,
    suplantacion: aEnCurso(fila),
  };
}

/**
 * Un único punto de control para toda petición a `/api` (los estáticos y la SPA no tocan la BD):
 * - `onRequest` resuelve la identidad (con la caducidad) y, durante una suplantación, aplica
 *   solo lectura («ver») o la confirmación obligatoria («actuar»);
 * - `preHandler` anota la petición ANTES de ejecutar el manejador. Para una escritura actuando,
 *   la fila de auditoría (con ambas identidades) y el aviso a la persona se insertan juntos en una
 *   transacción: si falla, la petición responde 500 y el manejador no llega a escribir nada.
 *   Así una escritura nunca se confirma sin su auditoría ni su aviso (diseño elegido por ser el
 *   más simple: el manejador usa su propia conexión y no puede compartir transacción);
 * - `onSend` añade el resultado de esa fila en `auditoria_resultados` (y retira el aviso si la
 *   escritura fue rechazada con 4xx) o, si la petición se rechazó antes del manejador, inserta la
 *   fila ya completa. La auditoría solo se añade: nunca se modifica ni se borra.
 */
export function registrarControlSuplantacion(app: FastifyInstance, deps: AuthDeps): void {
  const { db, ahora } = deps;
  app.decorateRequest("identidad", null);
  app.decorateRequest("auditoria", null);

  app.addHook("onRequest", async (request, reply) => {
    // Solo se libran de la BD las lecturas de estáticos y de la SPA; cualquier escritura se controla.
    if (!esApi(request) && METODOS_SEGUROS.has(request.method)) return;
    const identidad = await resolverIdentidad(deps, request);
    request.identidad = identidad;
    // Las cabeceras y el método son los de la petición a la aplicación, que es quien la audita: aquí se anotaría una
    // fila por cada recurso de cada página.
    if (request.routeOptions.url === RUTA_PASE || request.routeOptions.url === RUTA_MARCO) return;
    const s = identidad?.suplantacion;
    if (!s) {
      if (request.headers["x-confirmar-actuar"] !== undefined) {
        return reply.code(409).send({ error: CONFIRMACION_SIN_ACTUAR });
      }
      return;
    }

    request.auditoria = {
      suplantacionId: s.id,
      actorId: s.actor.id,
      actorNombre: s.actor.nombre,
      sujetoId: s.sujeto.id,
      motivoActuar: s.motivoActuar,
      ip: ipDe(request),
      detalle: { modo: s.modo },
    };
    if (request.method === "POST" && RUTAS_DE_ENTRADA.has(request.routeOptions.url ?? "")) {
      return reply.code(409).send({ error: LOGIN_SUPLANTANDO });
    }
    if (METODOS_SEGUROS.has(request.method)) return;
    // Quien suplanta nunca gestiona los avisos de la persona vista, ni en «ver» ni en «actuar».
    if (request.routeOptions.url === RUTA_AVISO_LEIDO) {
      return reply.code(409).send({ error: AVISOS_SUPLANTANDO });
    }
    if (request.method === "POST" && RUTAS_DE_CONTROL.has(request.routeOptions.url ?? "")) return;

    if (s.modo === "ver") return reply.code(403).send({ error: SOLO_LECTURA });
    if (request.headers["x-confirmar-actuar"] !== "1") {
      return reply.code(428).send({ error: FALTA_CONFIRMACION });
    }
    request.auditoria.detalle.escritura = true;
  });

  app.addHook("preHandler", async (request) => {
    const a = request.auditoria;
    if (!a) return;
    const momento = ahora();
    const ruta = rutaDe(request);
    try {
      await db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto("auditoria")
          .values({
            momento,
            actor_id: a.actorId,
            sujeto_id: a.sujetoId,
            suplantacion_id: a.suplantacionId,
            metodo: request.method,
            ruta,
            ip: a.ip,
            resultado: null,
            detalle: a.detalle,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        a.filaId = id;
        if (a.detalle.escritura) {
          const aviso = await trx
            .insertInto("avisos_usuario")
            .values({
              usuario_id: a.sujetoId,
              momento,
              texto: `${a.actorNombre} realizó ${request.method} ${ruta} actuando como tú. Motivo: ${a.motivoActuar}`,
            })
            .returning("id")
            .executeTakeFirstOrThrow();
          a.avisoId = aviso.id;
        }
      });
    } catch (error) {
      // No se ejecuta el manejador; la respuesta de error no intenta auditarse otra vez.
      request.auditoria = null;
      throw error;
    }
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const a = request.auditoria;
    if (!a) return payload;
    if (a.filaId === undefined) {
      // Rechazada antes del manejador, o ruta de control que anota su evento al final.
      try {
        await db
          .insertInto("auditoria")
          .values({
            momento: ahora(),
            actor_id: a.actorId,
            sujeto_id: a.sujetoId,
            suplantacion_id: a.suplantacionId,
            metodo: request.method,
            ruta: rutaDe(request),
            ip: a.ip,
            resultado: reply.statusCode,
            detalle: a.detalle,
          })
          .execute();
      } catch (error) {
        // Solo se perdona en los rechazos (p. ej. el 403 de solo lectura), donde no se hizo nada:
        // se conserva la respuesta y se deja constancia en el log. Un éxito sin auditoría no se oculta.
        if (reply.statusCode < 400) throw error;
        request.log.error({ err: error }, "no se pudo registrar la petición rechazada");
      }
      return payload;
    }
    try {
      const { filaId, avisoId } = a;
      const rechazada = reply.statusCode >= 400 && reply.statusCode < 500;
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto("auditoria_resultados")
          .values({
            auditoria_id: filaId,
            momento: ahora(),
            resultado: reply.statusCode,
            detalle: a.detalle,
          })
          .execute();
        if (avisoId !== undefined && rechazada) {
          await trx.deleteFrom("avisos_usuario").where("id", "=", avisoId).execute();
        }
      });
    } catch (error) {
      // Lo ya confirmado no se puede deshacer: la fila sin resultado queda como rastro de la petición.
      request.log.error({ err: error }, "no se pudo completar la auditoría de la petición");
    }
    return payload;
  });
}

/** Exige sesión y que quien la inició sea administrador, también mientras está viendo como otra persona. */
export async function requerirAdmin(
  _deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Identidad | null> {
  const identidad = request.identidad;
  if (!identidad) {
    await reply.code(401).send({ error: "Sesión no iniciada." });
    return null;
  }
  if (!identidad.actorEsAdmin) {
    await reply.code(403).send({ error: "Solo las personas administradoras pueden hacer esto." });
    return null;
  }
  return identidad;
}
