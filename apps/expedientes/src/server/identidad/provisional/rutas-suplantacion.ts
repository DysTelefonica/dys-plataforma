import { rutaDe } from "@dys/identidad";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { sql } from "kysely";
import {
  actuarSchema,
  type Historial,
  iniciarSuplantacionSchema,
  type Persona,
  type ResumenSalida,
  type SuplantacionActiva,
} from "../../../shared/suplantacion.js";
import { SIN_SEPARADAS } from "../lanzadera/personas.js";
import type { AuthDeps } from "./auth.js";
import {
  anotarEvento,
  aSuplantacionPublica,
  caducarVencidas,
  cargarSuplantacion,
  consultaSuplantaciones,
  type FilaSuplantacion,
  finalizar,
  modoDe,
  requerirAdmin,
  suplantacionPublica,
} from "./suplantacion.js";

const LIMITE_HISTORIAL = 200;
class YaEnCurso extends Error {}
const EVENTO_SALIR = { evento: "salir" };
const NO_HAY = { error: "No hay ninguna suplantación en curso." };

async function escriturasHechas({ db }: AuthDeps, id: number): Promise<number> {
  const { total } = await db
    .selectFrom("expedientes.auditoria")
    .select((eb) => eb.fn.countAll<string>().as("total"))
    .where("suplantacion_id", "=", id)
    .where("resultado", "<", 400)
    .where(sql<boolean>`detalle @> '{"escritura": true}'::jsonb`)
    .executeTakeFirstOrThrow();
  return Number(total);
}

function segundosEntre(desde: Date, hasta: Date): number {
  return Math.max(0, Math.floor((hasta.getTime() - desde.getTime()) / 1000));
}

function nota(request: FastifyRequest, detalle: Record<string, unknown>): void {
  if (request.auditoria) Object.assign(request.auditoria.detalle, detalle);
}

/**
 * Rutas de «Ver como» / «Actuar como». En producción la suplantación se inicia solo desde la
 * Lanzadera; aquí las inicia la página /admin/personas mientras la Lanzadera no está integrada.
 */
export function registrarSuplantacion(app: FastifyInstance, deps: AuthDeps): void {
  const { db, ahora } = deps;

  app.post("/api/suplantacion", async (request, reply) => {
    const contexto = await requerirAdmin(deps, request, reply);
    if (!contexto) return;
    if (contexto.suplantacion) {
      return reply.code(409).send({ error: "Ya hay una suplantación en curso." });
    }
    const entrada = iniciarSuplantacionSchema.safeParse(request.body);
    if (!entrada.success) {
      return reply.code(400).send({
        error: "Indica un motivo de al menos 10 caracteres y una duración de 15, 30 o 60 minutos.",
      });
    }
    const { sujetoId, motivo, minutos } = entrada.data;
    if (sujetoId === contexto.actorId) {
      return reply.code(403).send({ error: "No puedes ver como tu propio usuario." });
    }
    const sujeto = await db
      .selectFrom("expedientes.usuarios")
      .select(["id", "es_admin"])
      .where("id", "=", sujetoId)
      .executeTakeFirst();
    if (!sujeto) return reply.code(404).send({ error: "La persona no existe." });
    if (sujeto.es_admin) {
      return reply.code(403).send({ error: "No se puede ver como una persona administradora." });
    }

    const inicio = ahora();
    let id: number;
    try {
      id = await db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto("expedientes.suplantaciones")
          .values({
            actor_id: contexto.actorId,
            sujeto_id: sujeto.id,
            motivo,
            inicio,
            fin_previsto: new Date(inicio.getTime() + minutos * 60_000),
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        const { numUpdatedRows } = await trx
          .updateTable("expedientes.sesiones")
          .set({ suplantacion_id: id })
          .where("id", "=", contexto.sesionId)
          .where("suplantacion_id", "is", null)
          .executeTakeFirst();
        // Perdió la carrera con otro inicio de la misma sesión: se lanza para deshacer también el insert.
        if (numUpdatedRows === 0n) throw new YaEnCurso();
        // La auditoría del inicio va en la misma transacción: si falla, el inicio no se confirma.
        await trx
          .insertInto("expedientes.auditoria")
          .values({
            momento: inicio,
            actor_id: contexto.actorId,
            sujeto_id: sujeto.id,
            suplantacion_id: id,
            metodo: request.method,
            ruta: rutaDe(request),
            ip: request.ip,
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
    app.observability.audit({
      action: "impersonation.start",
      outcome: "success",
      resource: { type: "impersonation", id: String(id) },
      message: "Administrator started impersonation in view mode",
      details: {
        mode: "ver",
        actor_id: String(contexto.actorId),
        subject_id: String(sujeto.id),
        duration_minutes: minutos,
      },
    });
    return reply.code(201).send({ suplantacion: aSuplantacionPublica(fila) });
  });

  app.post("/api/suplantacion/actuar", async (request, reply) => {
    const contexto = await requerirAdmin(deps, request, reply);
    if (!contexto) return;
    const actual = contexto.suplantacion;
    if (!actual) return reply.code(409).send(NO_HAY);
    const entrada = actuarSchema.safeParse(request.body);
    if (!entrada.success) {
      return reply.code(400).send({ error: "Indica un motivo de al menos 10 caracteres." });
    }
    const evento = { evento: "actuar", motivo: entrada.data.motivo };
    // El evento se anota en la misma transacción: si la auditoría falla, no se pasa a «actuar».
    const actuando = await db.transaction().execute(async (trx) => {
      const { numUpdatedRows } = await trx
        .updateTable("expedientes.suplantaciones")
        .set({ modo_actuar_desde: ahora(), motivo_actuar: entrada.data.motivo })
        .where("id", "=", actual.id)
        .where("modo_actuar_desde", "is", null)
        .where("fin_real", "is", null)
        .executeTakeFirst();
      if (numUpdatedRows === 0n) return false;
      await anotarEvento(trx, request.auditoria?.filaId, evento);
      return true;
    });
    if (!actuando) {
      return reply.code(409).send({ error: "Ya estás actuando como esta persona." });
    }
    nota(request, evento);
    const fila = await cargarSuplantacion(db, actual.id);
    if (!fila) throw new Error("Suplantación en curso no encontrada");
    app.observability.audit({
      action: "impersonation.elevate_act",
      outcome: "success",
      resource: { type: "impersonation", id: String(actual.id) },
      message: "Administrator elevated impersonation to act mode",
      details: { mode: "actuar", actor_id: String(contexto.actorId) },
    });
    const suplantacion: SuplantacionActiva = aSuplantacionPublica(fila);
    return { suplantacion };
  });

  app.post(
    "/api/suplantacion/salir",
    async (request, reply): Promise<ResumenSalida | undefined> => {
      const contexto = await requerirAdmin(deps, request, reply);
      if (!contexto) return undefined;
      const actual = contexto.suplantacion;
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
      const publica = suplantacionPublica(actual);
      const duracionSegundos = segundosEntre(actual.inicio, fin);
      const escrituras = await escriturasHechas(deps, actual.id);
      app.observability.audit({
        action: "impersonation.end",
        outcome: "success",
        resource: { type: "impersonation", id: String(actual.id) },
        message: "Administrator ended impersonation",
        details: {
          mode: actual.modo,
          duration_seconds: duracionSegundos,
          writes_count: escrituras,
        },
      });
      return {
        actor: publica.actor,
        sujeto: publica.sujeto,
        motivo: actual.motivo,
        modo: actual.modo,
        inicio: actual.inicio.toISOString(),
        fin: fin.toISOString(),
        duracionSegundos,
        escrituras,
      };
    },
  );

  app.get("/api/suplantaciones", async (request, reply): Promise<Historial | undefined> => {
    const contexto = await requerirAdmin(deps, request, reply);
    if (!contexto) return undefined;
    await caducarVencidas(deps, request);
    const filas: FilaSuplantacion[] = await consultaSuplantaciones(db)
      .orderBy("s.inicio", "desc")
      .orderBy("s.id", "desc")
      .limit(LIMITE_HISTORIAL)
      .execute();
    const momento = ahora();
    return {
      suplantaciones: filas.map((f) => ({
        id: f.id,
        actor: { id: String(f.actor_id), nombre: f.actor_nombre },
        sujeto: { id: String(f.sujeto_id), nombre: f.sujeto_nombre },
        motivo: f.motivo,
        inicio: f.inicio.toISOString(),
        finPrevisto: f.fin_previsto.toISOString(),
        fin: f.fin_real?.toISOString() ?? null,
        duracionSegundos: segundosEntre(f.inicio, f.fin_real ?? momento),
        modo: modoDe(f),
        motivoActuar: f.motivo_actuar,
        finalizadaPor: f.finalizada_por,
        enCurso: f.fin_real === null,
      })),
    };
  });

  app.get("/api/personas", async (request, reply): Promise<{ personas: Persona[] } | undefined> => {
    const contexto = await requerirAdmin(deps, request, reply);
    if (!contexto) return undefined;
    const filas = await db
      .selectFrom("expedientes.usuarios")
      .select(["id", "nombre", "cargo", "email", "perfil", "es_admin"])
      .where(SIN_SEPARADAS)
      .orderBy("nombre")
      .execute();
    return {
      personas: filas.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        cargo: p.cargo,
        email: p.email,
        perfil: p.perfil,
        esAdmin: p.es_admin,
      })),
    };
  });
}
