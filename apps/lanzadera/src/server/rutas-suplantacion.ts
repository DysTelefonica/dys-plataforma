import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, sql } from "kysely";
import {
  actuarSchema,
  type Historial,
  iniciarSuplantacionSchema,
  type Persona,
  type ResumenSalida,
  type SuplantacionActiva,
} from "../shared/suplantacion.js";
import type { AuthDeps } from "./auth.js";
import type { Database } from "./db.js";
import { tieneAmbito } from "./ordenes.js";
import { activasLegacy, administradoresLegacy, personaLegacyDe } from "./permisos-legacy.js";
import {
  anotarEvento,
  aSuplantacionPublica,
  caducarVencidas,
  cargarSuplantacion,
  consultaSuplantaciones,
  type FilaSuplantacion,
  finalizar,
  ipDe,
  modoDe,
  requerirAdmin,
  rutaDe,
} from "./suplantacion.js";
import { requerirTokenAdmin, type UsoTokens } from "./uso-tokens.js";

const LIMITE_HISTORIAL = 200;
class YaEnCurso extends Error {}
const EVENTO_SALIR = { evento: "salir" };
const NO_HAY = { error: "No hay ninguna suplantación en curso." };

type AplicacionAbierta = { clave: string; nombre: string };

/** Aplicaciones abiertas en cada suplantación: las que tienen una entrada registrada por la puerta. */
async function aplicacionesAbiertas(
  db: Kysely<Database>,
  ids: number[],
): Promise<Map<number, AplicacionAbierta[]>> {
  const porSuplantacion = new Map<number, AplicacionAbierta[]>();
  if (ids.length === 0) return porSuplantacion;
  const [entradas, aplicaciones] = await Promise.all([
    db
      .selectFrom("entradas_aplicacion")
      .select(["suplantacion_id", "aplicacion"])
      .distinct()
      .where("suplantacion_id", "in", ids)
      .where("resultado", "=", "entrada")
      .execute(),
    db.selectFrom("aplicaciones").select(["clave", "nombre"]).orderBy("id").execute(),
  ]);
  for (const id of ids) {
    const abiertas = new Set(
      entradas.filter((e) => e.suplantacion_id === id).map((e) => e.aplicacion),
    );
    porSuplantacion.set(
      id,
      aplicaciones.filter((a) => abiertas.has(a.clave)),
    );
  }
  return porSuplantacion;
}

/** El resultado está en `auditoria_resultados` o, si la anotó una versión anterior, en la propia fila. */
const RESULTADO = sql<number | null>`coalesce(r.resultado, a.resultado)`;

/** Las escrituras anotadas, una fila por petición, con su respuesta si consta. */
const escrituras = (db: Kysely<Database>) =>
  db
    .selectFrom("auditoria as a")
    .leftJoin("auditoria_resultados as r", (j) =>
      j.onRef("r.auditoria_id", "=", "a.id").on("r.resultado", "is not", null),
    )
    .where(sql<boolean>`a.detalle @> '{"escritura": true}'::jsonb`);

async function escriturasHechas(db: Kysely<Database>, id: number): Promise<number> {
  const { total } = await escrituras(db)
    .select((eb) => eb.fn.countAll<string>().as("total"))
    .where("a.suplantacion_id", "=", id)
    .where(RESULTADO, "<", 400)
    .executeTakeFirstOrThrow();
  return Number(total);
}

/** Escrituras de cada suplantación que empezaron y de las que no consta la respuesta. */
async function escriturasSinResultado(
  db: Kysely<Database>,
  ids: number[],
): Promise<Map<number | null, number>> {
  if (ids.length === 0) return new Map();
  const filas = await escrituras(db)
    .select((eb) => ["a.suplantacion_id", eb.fn.countAll<string>().as("total")])
    .where("a.suplantacion_id", "in", ids)
    .where(RESULTADO, "is", null)
    .groupBy("a.suplantacion_id")
    .execute();
  return new Map(filas.map((f) => [f.suplantacion_id, Number(f.total)]));
}

function segundosEntre(desde: Date, hasta: Date): number {
  return Math.max(0, Math.floor((hasta.getTime() - desde.getTime()) / 1000));
}

function nota(request: FastifyRequest, detalle: Record<string, unknown>): void {
  if (request.auditoria) Object.assign(request.auditoria.detalle, detalle);
}

export function registrarSuplantacion(
  app: FastifyInstance,
  deps: AuthDeps,
  usoTokens?: UsoTokens,
): void {
  const { db, ahora } = deps;

  app.post("/api/suplantacion", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    if (identidad.suplantacion) {
      return reply.code(409).send({ error: "Ya hay una suplantación en curso." });
    }
    const entrada = iniciarSuplantacionSchema.safeParse(request.body);
    if (!entrada.success) {
      return reply.code(400).send({
        error: "Indica un motivo de al menos 10 caracteres y una duración de 15, 30 o 60 minutos.",
      });
    }
    const { sujetoId, motivo, minutos } = entrada.data;
    if (sujetoId === identidad.actorId) {
      return reply.code(403).send({ error: "No puedes ver como tu propio usuario." });
    }
    const sujeto = await db
      .selectFrom("usuarios")
      .select(["id", "email"])
      .where("id", "=", sujetoId)
      .executeTakeFirst();
    if (!sujeto) return reply.code(404).send({ error: "La persona no existe." });
    const estado = await personaLegacyDe(db, sujeto.email);
    if (estado?.esAdministrador) {
      return reply.code(403).send({ error: "No se puede ver como una persona administradora." });
    }
    if (!estado?.activa) return reply.code(409).send({ error: "Esa persona no está activa." });

    const inicio = ahora();
    let id: number;
    try {
      id = await db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto("suplantaciones")
          .values({
            actor_id: identidad.actorId,
            sujeto_id: sujeto.id,
            motivo,
            inicio,
            fin_previsto: new Date(inicio.getTime() + minutos * 60_000),
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        const { numUpdatedRows } = await trx
          .updateTable("sesiones")
          .set({ sujeto_id: sujeto.id, suplantacion_id: id })
          .where("id", "=", identidad.sesionId)
          .where("suplantacion_id", "is", null)
          .executeTakeFirst();
        // Perdió la carrera con otro inicio de la misma sesión: se lanza para deshacer también el insert.
        if (numUpdatedRows === 0n) throw new YaEnCurso();
        // La auditoría del inicio va en la misma transacción: si falla, el inicio no se confirma.
        await trx
          .insertInto("auditoria")
          .values({
            momento: inicio,
            actor_id: identidad.actorId,
            sujeto_id: sujeto.id,
            suplantacion_id: id,
            metodo: request.method,
            ruta: rutaDe(request),
            ip: ipDe(request),
            resultado: 201,
            detalle: { modo: "ver", evento: "inicio", motivo, minutos },
          })
          .execute();
        return id;
      });
    } catch (error) {
      if (error instanceof YaEnCurso) {
        return reply.code(409).send({ error: "Ya hay una suplantación en curso." });
      }
      throw error;
    }

    const fila = await cargarSuplantacion(db, id);
    if (!fila) throw new Error("Suplantación recién creada no encontrada");
    return reply.code(201).send({ suplantacion: aSuplantacionPublica(fila) });
  });

  app.post("/api/suplantacion/actuar", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    const actual = identidad.suplantacion;
    if (!actual) return reply.code(409).send(NO_HAY);
    const entrada = actuarSchema.safeParse(request.body);
    if (!entrada.success) {
      return reply.code(400).send({ error: "Indica un motivo de al menos 10 caracteres." });
    }
    const evento = { evento: "actuar", motivo: entrada.data.motivo };
    // El evento se anota en la misma transacción: si la auditoría falla, no se pasa a «actuar».
    const momento = ahora();
    const actuando = await db.transaction().execute(async (trx) => {
      const { numUpdatedRows } = await trx
        .updateTable("suplantaciones")
        .set({ modo_actuar_desde: momento, motivo_actuar: entrada.data.motivo })
        .where("id", "=", actual.id)
        .where("modo_actuar_desde", "is", null)
        .where("fin_real", "is", null)
        .executeTakeFirst();
      if (numUpdatedRows === 0n) return false;
      await anotarEvento(trx, request.auditoria?.filaId, momento, evento);
      return true;
    });
    if (!actuando) {
      return reply.code(409).send({ error: "Ya estás actuando como esta persona." });
    }
    nota(request, evento);
    const fila = await cargarSuplantacion(db, actual.id);
    if (!fila) throw new Error("Suplantación en curso no encontrada");
    const suplantacion: SuplantacionActiva = aSuplantacionPublica(fila);
    return { suplantacion };
  });

  app.post(
    "/api/suplantacion/salir",
    async (request, reply): Promise<ResumenSalida | undefined> => {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return undefined;
      const actual = identidad.suplantacion;
      if (!actual) {
        await reply.code(409).send(NO_HAY);
        return undefined;
      }
      const fin = ahora();
      if (
        !(await finalizar(db, actual.id, fin, {
          filaId: request.auditoria?.filaId,
          detalle: EVENTO_SALIR,
        }))
      ) {
        await reply.code(409).send(NO_HAY);
        return undefined;
      }
      nota(request, EVENTO_SALIR);
      const [abiertas, hechas] = await Promise.all([
        aplicacionesAbiertas(db, [actual.id]),
        escriturasHechas(db, actual.id),
      ]);
      return {
        actor: actual.actor,
        sujeto: actual.sujeto,
        motivo: actual.motivo,
        modo: actual.modo,
        inicio: actual.inicio.toISOString(),
        fin: fin.toISOString(),
        duracionSegundos: segundosEntre(actual.inicio, fin),
        aplicacionesAbiertas: abiertas.get(actual.id) ?? [],
        escrituras: hechas,
      };
    },
  );

  app.get("/api/suplantaciones", async (request, reply): Promise<Historial | undefined> => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return undefined;
    await caducarVencidas(deps, request);
    const filas: FilaSuplantacion[] = await consultaSuplantaciones(db)
      .orderBy("s.inicio", "desc")
      .orderBy("s.id", "desc")
      .limit(LIMITE_HISTORIAL)
      .execute();
    const ids = filas.map((f) => f.id);
    const [abiertas, sinResultado] = await Promise.all([
      aplicacionesAbiertas(db, ids),
      escriturasSinResultado(db, ids),
    ]);
    const momento = ahora();
    const primera = await db
      .selectFrom("entradas_aplicacion")
      .select((eb) => eb.fn.min("momento").as("momento"))
      .executeTakeFirst();
    return {
      aplicacionesDesde: primera?.momento?.toISOString() ?? null,
      suplantaciones: filas.map((f) => ({
        id: f.id,
        actor: { id: f.actor_id, nombre: f.actor_nombre },
        sujeto: { id: f.sujeto_id, nombre: f.sujeto_nombre },
        motivo: f.motivo,
        inicio: f.inicio.toISOString(),
        finPrevisto: f.fin_previsto.toISOString(),
        fin: f.fin_real?.toISOString() ?? null,
        duracionSegundos: segundosEntre(f.inicio, f.fin_real ?? momento),
        modo: modoDe(f),
        motivoActuar: f.motivo_actuar,
        finalizadaPor: f.finalizada_por,
        enCurso: f.fin_real === null,
        aplicacionesAbiertas: abiertas.get(f.id) ?? [],
        escriturasSinResultado: sinResultado.get(f.id) ?? 0,
      })),
    };
  });

  app.get("/api/personas", async (request, reply): Promise<{ personas: Persona[] } | undefined> => {
    if (request.tokenValor != null) {
      const token = await requerirTokenAdmin(usoTokens, request, reply, {
        comprobarAmbitos: (a) =>
          tieneAmbito(a, "personas", "datos", "leer") ||
          tieneAmbito(a, "personas", "registro", "leer") ||
          tieneAmbito(a, "permisos", "aplicaciones", "leer") ||
          tieneAmbito(a, "permisos", "administracion-global", "leer"),
      });
      if (!token) return undefined;
      reply.header("Cache-Control", "no-store");
    } else {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return undefined;
    }
    const filas = await db
      .selectFrom("usuarios")
      .select(["id", "nombre", "cargo", "email"])
      .orderBy("nombre")
      .execute();
    const correos = filas.map((p) => p.email);
    const administradores = await administradoresLegacy(db, correos);
    const activas = await activasLegacy(db, correos);
    return {
      personas: filas.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        cargo: p.cargo,
        email: p.email,
        esAdmin: administradores.has(p.email.toLowerCase()),
        activa: activas.has(p.email.toLowerCase()),
      })),
    };
  });
}
