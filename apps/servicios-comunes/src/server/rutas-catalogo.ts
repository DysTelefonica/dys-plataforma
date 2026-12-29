import { tieneAcceso } from "@dys/identidad";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Kysely, Selectable, Transaction } from "kysely";
import {
  type Catalogo,
  type Cuestionario,
  guardarRespuestaSchema,
  type Respuesta,
  type Resultados,
  type ResumenCatalogo,
  terminadoSchema,
} from "../shared/catalogo.js";
import type { CatalogoRespuestasTable, Database } from "./db.js";
import { diaMadrid } from "./fechas.js";
import type { Identidad } from "./identidad.js";
import { libroDeResultados, resultadosDe, XLSX } from "./resultados-catalogo.js";
import { parsear, Rechazo } from "./tablero.js";

/** El mismo texto para una aplicación que no existe y para una a la que la persona no entra. */
const NO_CATALOGO = "El catálogo no existe.";

/** Un comentario que cambia antes de este tiempo es el mismo que se sigue escribiendo: la pantalla guarda en cada pausa. */
const BORRADOR_MS = 60_000;

const SOLO_PERSONAS = { config: { maquina: false } } as const;

type Accion = { accion: "responder"; funcionId: string } | { accion: "terminar" };

function identidadDe(request: FastifyRequest): Identidad {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
}

/** Si la persona entra en la aplicación `clave`: la misma regla para el catálogo y para ofrecer sus órdenes. */
export const entraEn = ({ permisosPorAplicacion, adminGeneral }: Identidad, clave: string) =>
  tieneAcceso(permisosPorAplicacion[clave], adminGeneral);

/**
 * El catálogo de funciones: responde cualquiera que entre en la aplicación, tenga o no papel en el tablero. Una
 * máquina, nunca.
 */
export async function registrarCatalogos(
  app: FastifyInstance,
  db: Kysely<Database>,
  catalogos: ReadonlyMap<string, Catalogo>,
  ahora: () => Date,
): Promise<void> {
  /** El catálogo de la ruta, si la persona entra en su aplicación. */
  const catalogoDe = (request: FastifyRequest) => {
    const { aplicacion } = request.params as { aplicacion: string };
    const catalogo = catalogos.get(aplicacion);
    if (!catalogo || !entraEn(identidadDe(request), aplicacion)) {
      throw new Rechazo(404, NO_CATALOGO);
    }
    return { aplicacion, catalogo };
  };

  /** Los resultados llevan lo que ha respondido cada persona: solo el administrador general. */
  const resultadosPara = (request: FastifyRequest) => {
    const pedido = catalogoDe(request);
    if (!identidadDe(request).adminGeneral) {
      throw new Rechazo(403, "Solo la administración general puede ver los resultados.");
    }
    return pedido;
  };

  /** Guarda un cambio de la persona; con «Actuar como», deja constancia de las dos en la misma transacción. */
  async function escribir(
    identidad: Identidad,
    aplicacion: string,
    hecho: Accion,
    cambio: (trx: Transaction<Database>, momento: Date) => Promise<unknown>,
  ): Promise<void> {
    const { usuarioId: usuario_id, nombre, suplantacion, token } = identidad;
    const funcion_id = hecho.accion === "responder" ? hecho.funcionId : null;
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("desarrollo.catalogo_participantes")
        .values({ aplicacion, usuario_id, nombre })
        .onConflict((c) => c.columns(["aplicacion", "usuario_id"]).doUpdateSet({ nombre }))
        .execute();
      // La hora, ya con la fila de la persona bloqueada: el que espera a otro guardado es el posterior.
      const momento = ahora();
      await cambio(trx, momento);
      if (suplantacion) {
        await trx
          .insertInto("desarrollo.catalogo_suplantaciones")
          .values({
            aplicacion,
            usuario_id,
            actor_id: suplantacion.actor.id,
            actor_nombre: suplantacion.actor.nombre,
            accion: hecho.accion,
            funcion_id,
            hecho_en: momento,
          })
          .execute();
      }
    });
    app.observability.audit({
      action: `catalogo.${hecho.accion}`,
      outcome: "success",
      resource: { type: "catalogo", id: aplicacion },
      message: "Catálogo respondido",
      details: {
        sujeto_id: usuario_id,
        ...(suplantacion && { actor_id: suplantacion.actor.id }),
        // Con el pase de un token, su número, como en las tareas.
        ...(token && { asistente_id: token.id }),
        ...(funcion_id && { funcion_id }),
      },
    });
  }

  /** Lo que decía una respuesta antes de quitarla o cambiarla: solo se añade. */
  const conservar = (
    trx: Transaction<Database>,
    { actualizada_en: respondida_en, ...respuesta }: Selectable<CatalogoRespuestasTable>,
    momento: Date,
  ) =>
    trx
      .insertInto("desarrollo.catalogo_respuestas_quitadas")
      .values({ ...respuesta, respondida_en, quitada_en: momento })
      .execute();

  await app.register(async (sub) => {
    // Lo que no es un rechazo propio lo responde el manejador general.
    sub.setErrorHandler((error, _request, reply) => {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    });

    sub.get("/api/catalogos", SOLO_PERSONAS, async (request): Promise<ResumenCatalogo[]> => {
      const identidad = identidadDe(request);
      const suyos = [...catalogos].filter(([clave]) => entraEn(identidad, clave));
      if (suyos.length === 0) return [];
      const [respuestas, participaciones] = await Promise.all([
        db
          .selectFrom("desarrollo.catalogo_respuestas")
          .select(["aplicacion", "funcion_id"])
          .where("usuario_id", "=", identidad.usuarioId)
          .where("decision", "is not", null)
          .execute(),
        db
          .selectFrom("desarrollo.catalogo_participantes")
          .select("aplicacion")
          .where("usuario_id", "=", identidad.usuarioId)
          .where("terminado_en", "is not", null)
          .execute(),
      ]);
      const terminados = new Set(participaciones.map((p) => p.aplicacion));
      return suyos.map(([clave, { nombre, funciones }]) => {
        const respondidas = new Set(
          respuestas.filter((r) => r.aplicacion === clave).map((r) => r.funcion_id),
        );
        return {
          clave,
          nombre,
          totalFunciones: funciones.length,
          respondidas: funciones.filter((f) => respondidas.has(f.id)).length,
          terminado: terminados.has(clave),
        };
      });
    });

    sub.get("/api/catalogos/:aplicacion", SOLO_PERSONAS, async (request): Promise<Cuestionario> => {
      const { aplicacion, catalogo } = catalogoDe(request);
      const { usuarioId } = identidadDe(request);
      const [filas, participante] = await Promise.all([
        db
          .selectFrom("desarrollo.catalogo_respuestas")
          .select(["funcion_id", "decision", "comentario"])
          .where("aplicacion", "=", aplicacion)
          .where("usuario_id", "=", usuarioId)
          .execute(),
        db
          .selectFrom("desarrollo.catalogo_participantes")
          .select("terminado_en")
          .where("aplicacion", "=", aplicacion)
          .where("usuario_id", "=", usuarioId)
          .executeTakeFirst(),
      ]);
      // La respuesta a una función que ya no está en el catálogo se conserva, pero no se enseña.
      const vigentes = new Set(catalogo.funciones.map((f) => f.id));
      const { nombre, version, fecha, areas, funciones } = catalogo;
      return {
        nombre,
        version,
        fecha,
        areas,
        funciones,
        respuestas: Object.fromEntries(
          filas
            .filter((f) => vigentes.has(f.funcion_id))
            .map((f) => [f.funcion_id, { decision: f.decision, comentario: f.comentario }]),
        ),
        terminado: Boolean(participante?.terminado_en),
      };
    });

    // El estado completo de la función: idempotente, así el guardado automático puede repetirse.
    sub.put(
      "/api/catalogos/:aplicacion/respuestas/:funcionId",
      SOLO_PERSONAS,
      async (request): Promise<Respuesta> => {
        const { aplicacion, catalogo } = catalogoDe(request);
        const { funcionId } = request.params as { funcionId: string };
        if (!catalogo.funciones.some((f) => f.id === funcionId)) {
          throw new Rechazo(400, "La función no existe en el catálogo.");
        }
        const { decision, comentario } = parsear(guardarRespuestaSchema, request.body);
        const identidad = identidadDe(request);
        await escribir(
          identidad,
          aplicacion,
          { accion: "responder", funcionId },
          async (trx, momento) => {
            if (decision === null && comentario === "") {
              const quitada = await trx
                .deleteFrom("desarrollo.catalogo_respuestas")
                .where("aplicacion", "=", aplicacion)
                .where("usuario_id", "=", identidad.usuarioId)
                .where("funcion_id", "=", funcionId)
                .returningAll()
                .executeTakeFirst();
              // Deja de contar, pero lo que había se guarda. Repetirlo no encuentra nada que guardar.
              if (quitada) await conservar(trx, quitada, momento);
              return;
            }
            // `escribir` ya ha bloqueado la fila de la persona: nadie más cambia sus respuestas mientras tanto.
            const anterior = await trx
              .selectFrom("desarrollo.catalogo_respuestas")
              .selectAll()
              .where("aplicacion", "=", aplicacion)
              .where("usuario_id", "=", identidad.usuarioId)
              .where("funcion_id", "=", funcionId)
              .executeTakeFirst();
            if (anterior) {
              // Repetir lo mismo no la hace más reciente: así se sabe cuánto lleva sin cambiar.
              if (anterior.decision === decision && anterior.comentario === comentario) return;
              const otraDecision = anterior.decision !== null && anterior.decision !== decision;
              const edad = momento.getTime() - anterior.actualizada_en.getTime();
              // Si el reloj ha retrocedido no se sabe cuánto lleva: se guarda.
              const borrador = edad >= 0 && edad < BORRADOR_MS;
              if (otraDecision || !borrador) await conservar(trx, anterior, momento);
            }
            const valores = {
              decision,
              comentario,
              version: catalogo.version,
              actualizada_en: momento,
            };
            await trx
              .insertInto("desarrollo.catalogo_respuestas")
              .values({
                aplicacion,
                usuario_id: identidad.usuarioId,
                funcion_id: funcionId,
                ...valores,
              })
              .onConflict((c) =>
                c.columns(["aplicacion", "usuario_id", "funcion_id"]).doUpdateSet(valores),
              )
              .execute();
          },
        );
        return { decision, comentario };
      },
    );

    sub.put("/api/catalogos/:aplicacion/terminado", SOLO_PERSONAS, async (request) => {
      const { aplicacion, catalogo } = catalogoDe(request);
      const { terminado } = parsear(terminadoSchema, request.body);
      const identidad = identidadDe(request);
      await escribir(identidad, aplicacion, { accion: "terminar" }, (trx, momento) =>
        trx
          .updateTable("desarrollo.catalogo_participantes")
          .set({
            terminado_en: terminado ? momento : null,
            terminado_version: terminado ? catalogo.version : null,
          })
          .where("aplicacion", "=", aplicacion)
          .where("usuario_id", "=", identidad.usuarioId)
          .execute(),
      );
      return { terminado };
    });

    sub.get(
      "/api/catalogos/:aplicacion/resultados",
      SOLO_PERSONAS,
      async (request): Promise<Resultados> => {
        const { aplicacion, catalogo } = resultadosPara(request);
        return resultadosDe(db, aplicacion, catalogo);
      },
    );

    sub.get("/api/catalogos/:aplicacion/resultados.xlsx", SOLO_PERSONAS, async (request, reply) => {
      const { aplicacion, catalogo } = resultadosPara(request);
      const { libro, filas } = await libroDeResultados(db, aplicacion, catalogo);
      const { usuarioId, token } = identidadDe(request);
      app.observability.audit({
        action: "catalogo.exportar",
        outcome: "success",
        resource: { type: "catalogo", id: aplicacion },
        message: "Resultados del catálogo exportados",
        details: { sujeto_id: usuarioId, ...(token && { asistente_id: token.id }), filas },
      });
      const dia = diaMadrid(ahora()).replaceAll("-", "");
      return reply
        .header("content-type", XLSX)
        .header("content-disposition", `attachment; filename="catalogo-${aplicacion}-${dia}.xlsx"`)
        .send(libro);
    });
  });
}
