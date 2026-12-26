import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import type { ZodError } from "zod";
import {
  type Catalogo,
  type Decision,
  datosCatalogoSchema,
  ETIQUETA_DECISION,
  guardarRespuestaSchema,
  type Respuesta,
  type Resultados,
  terminadoSchema,
} from "../shared/catalogo.js";
import datosBrutos from "./catalogo/expedientes.json" with { type: "json" };
import { alSustituir, conservar, respuestaParaCambiar } from "./catalogo-historial.js";
import type { Database } from "./db.js";
import { responderXlsx } from "./exportar.js";
import { hoyEnMadrid } from "./fechas.js";
import { SIN_SEPARADAS } from "./identidad/lanzadera/personas.js";

/** El cuestionario de funciones del legacy, validado al arrancar: la versión sale de aquí. */
export const CATALOGO = datosCatalogoSchema.parse(datosBrutos);
const FUNCIONES = new Map(CATALOGO.funciones.map((f) => [f.id, f]));
const AREAS = new Map(CATALOGO.areas.map((a) => [a.id, a.nombre]));

const SOLO_ADMIN = "Solo las personas administradoras pueden hacer esto.";

const errorDeCuerpo = (error: ZodError) =>
  `Respuesta no válida: ${[...new Set(error.issues.map((i) => i.path.join(".") || "cuerpo"))].join(", ")}.`;

/** Quien pide, tal como la ve la aplicación: con una suplantación, el sujeto. */
function identidadDe(request: FastifyRequest) {
  const identidad = request.identidad;
  if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return identidad;
}

/** Los resultados son de las personas administradoras; `false` ya ha respondido 403 (el handler async debe devolver `reply`). */
function exigirAdmin(request: FastifyRequest, reply: FastifyReply): boolean {
  if (identidadDe(request).esAdmin) return true;
  reply.code(403).send({ error: SOLO_ADMIN });
  return false;
}

export function registrarCatalogo(app: FastifyInstance, db: Kysely<Database>, ahora: () => Date) {
  app.get("/api/catalogo", async (request): Promise<Catalogo> => {
    const usuarioId = Number(identidadDe(request).usuarioId);
    const [filas, cierre] = await Promise.all([
      db
        .selectFrom("expedientes.catalogo_respuestas")
        .select(["funcion_id", "decision", "comentario"])
        .where("usuario_id", "=", usuarioId)
        .execute(),
      db
        .selectFrom("expedientes.catalogo_cierres")
        .select("usuario_id")
        .where("usuario_id", "=", usuarioId)
        .executeTakeFirst(),
    ]);
    return {
      version: CATALOGO.version,
      fecha: CATALOGO.fecha,
      areas: CATALOGO.areas,
      funciones: CATALOGO.funciones,
      respuestas: Object.fromEntries(
        filas
          .filter((f) => FUNCIONES.has(f.funcion_id))
          .map((f) => [f.funcion_id, { decision: f.decision, comentario: f.comentario }]),
      ),
      terminado: cierre !== undefined,
    };
  });

  // El estado completo de la función: idempotente, así el guardado automático puede repetirse.
  app.put<{ Params: { funcionId: string } }>(
    "/api/catalogo/respuestas/:funcionId",
    async (request, reply): Promise<Respuesta> => {
      const { funcionId } = request.params;
      if (!FUNCIONES.has(funcionId)) {
        return reply.code(400).send({ error: "La función no existe en el catálogo." });
      }
      const parsed = guardarRespuestaSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: errorDeCuerpo(parsed.error) });
      const { decision, comentario } = parsed.data;
      const usuarioId = Number(identidadDe(request).usuarioId);

      // Lo que decía la respuesta se guarda en la misma transacción: si no se puede guardar, la respuesta no cambia.
      await db.transaction().execute(async (trx) => {
        const anterior = await respuestaParaCambiar(trx, usuarioId, funcionId);
        const momento = ahora();
        if (decision === null && comentario === "") {
          // Dejarla en blanco la quita de las respuestas vigentes, pero lo que decía queda. Repetirlo no encuentra nada.
          if (!anterior) return;
          await trx
            .deleteFrom("expedientes.catalogo_respuestas")
            .where("usuario_id", "=", usuarioId)
            .where("funcion_id", "=", funcionId)
            .execute();
          await conservar(trx, anterior, momento);
          return;
        }
        const que = anterior ? alSustituir(anterior, decision, comentario, momento) : "nueva";
        if (que === "igual") return;
        if (anterior && que === "conservar") await conservar(trx, anterior, momento);
        const valores = {
          decision,
          comentario,
          version: CATALOGO.version,
          actualizada_en: momento,
        };
        await trx
          .insertInto("expedientes.catalogo_respuestas")
          .values({ usuario_id: usuarioId, funcion_id: funcionId, ...valores })
          .onConflict((c) => c.columns(["usuario_id", "funcion_id"]).doUpdateSet(valores))
          .execute();
      });
      return { decision, comentario };
    },
  );

  app.put("/api/catalogo/terminado", async (request, reply) => {
    const parsed = terminadoSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: errorDeCuerpo(parsed.error) });
    const { terminado } = parsed.data;
    const usuarioId = Number(identidadDe(request).usuarioId);
    if (terminado) {
      const valores = { version: CATALOGO.version, terminado_en: ahora() };
      await db
        .insertInto("expedientes.catalogo_cierres")
        .values({ usuario_id: usuarioId, ...valores })
        .onConflict((c) => c.column("usuario_id").doUpdateSet(valores))
        .execute();
    } else {
      await db
        .deleteFrom("expedientes.catalogo_cierres")
        .where("usuario_id", "=", usuarioId)
        .execute();
    }
    return { terminado };
  });

  app.get("/api/catalogo/resultados", async (request, reply): Promise<Resultados | undefined> => {
    if (!exigirAdmin(request, reply)) return reply;
    const [personas, respuestas, cierres] = await Promise.all([
      db
        .selectFrom("expedientes.usuarios")
        .select(["id", "nombre"])
        .where(SIN_SEPARADAS)
        .orderBy("nombre")
        .execute(),
      db
        .selectFrom("expedientes.catalogo_respuestas")
        .select(["usuario_id", "funcion_id", "decision", "comentario"])
        .execute(),
      db
        .selectFrom("expedientes.catalogo_cierres")
        .select(["usuario_id", "terminado_en"])
        .execute(),
    ]);
    const nombres = new Map(personas.map((p) => [p.id, p.nombre]));
    const vigentes = respuestas.filter((r) => FUNCIONES.has(r.funcion_id));
    const cierreDe = new Map(cierres.map((c) => [c.usuario_id, c.terminado_en]));

    const progreso = personas
      .map((p) => ({
        id: p.id,
        nombre: p.nombre,
        respondidas: vigentes.filter((r) => r.usuario_id === p.id && r.decision !== null).length,
        terminado: cierreDe.has(p.id),
        terminadoEn: cierreDe.get(p.id)?.toISOString() ?? null,
      }))
      .sort((a, b) => b.respondidas - a.respondidas || a.nombre.localeCompare(b.nombre, "es"));

    const funciones = CATALOGO.funciones.map((f) => {
      const delas = vigentes.filter((r) => r.funcion_id === f.id);
      const cuenta = (d: Decision) => delas.filter((r) => r.decision === d).length;
      const [queda, depreca, nose] = [cuenta("queda"), cuenta("depreca"), cuenta("nose")];
      return {
        id: f.id,
        queda,
        depreca,
        nose,
        sinRespuesta: personas.length - queda - depreca - nose,
        comentarios: delas
          .filter((r) => r.comentario !== "")
          .map((r) => ({
            persona: nombres.get(r.usuario_id) ?? "",
            decision: r.decision,
            texto: r.comentario,
          }))
          .sort((a, b) => a.persona.localeCompare(b.persona, "es")),
      };
    });
    return {
      version: CATALOGO.version,
      totalFunciones: CATALOGO.funciones.length,
      personas: progreso,
      funciones,
    };
  });

  // Una fila por persona y función con respuesta (decisión o comentario), ordenadas por persona.
  app.get("/api/catalogo/resultados.xlsx", async (request, reply) => {
    if (!exigirAdmin(request, reply)) return reply;
    const filas = await db
      .selectFrom("expedientes.catalogo_respuestas as r")
      .innerJoin("expedientes.usuarios as u", "u.id", "r.usuario_id")
      .leftJoin("expedientes.catalogo_cierres as c", "c.usuario_id", "r.usuario_id")
      .select([
        "u.nombre as persona",
        "r.funcion_id",
        "r.decision",
        "r.comentario",
        "r.version",
        "c.usuario_id as cierre",
      ])
      .orderBy("u.nombre")
      .orderBy("r.funcion_id")
      .execute();
    const rows = filas.flatMap((f) => {
      const funcion = FUNCIONES.get(f.funcion_id);
      if (!funcion) return [];
      return [
        {
          c0: f.persona,
          c1: funcion.id,
          c2: AREAS.get(funcion.area) ?? funcion.area,
          c3: funcion.nombre,
          c4: f.decision ? ETIQUETA_DECISION[f.decision] : null,
          c5: f.comentario,
          c6: f.cierre === null ? "No" : "Sí",
          c7: f.version,
        },
      ];
    });
    return responderXlsx(
      reply,
      rows,
      `catalogo-funciones-${hoyEnMadrid(ahora()).replaceAll("-", "")}.xlsx`,
      {
        hoja: "Respuestas",
        columnas: [
          { cabecera: "Persona", tipo: "texto", ancho: 28 },
          { cabecera: "Función", tipo: "texto", ancho: 11 },
          { cabecera: "Área", tipo: "texto", ancho: 40 },
          { cabecera: "Nombre de la función", tipo: "texto", ancho: 50 },
          { cabecera: "Decisión", tipo: "texto", ancho: 13 },
          { cabecera: "Comentario", tipo: "texto", ancho: 60 },
          { cabecera: "Ha terminado", tipo: "texto", ancho: 13 },
          { cabecera: "Versión", tipo: "texto", ancho: 10 },
        ],
      },
    );
  });
}
