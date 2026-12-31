import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  CODIGO_RELACION_DUPLICADA,
  cuerpoCrearRelacionSchema,
  paramsRelacionRegistroSchema,
} from "../shared/fase3.js";
import { paramsFichaRegistroSchema, type RelacionFicha } from "../shared/ficha.js";
import { type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import { dia, errorDeConsulta, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";

const AUTO_RELACION = "No se puede relacionar un registro consigo mismo.";
const ORIGEN_NO_ENCONTRADO = "No se ha encontrado el registro de origen.";
const DESTINO_NO_ENCONTRADO = "No se ha encontrado el registro de destino.";
const RELACION_DUPLICADA = "Estos dos registros ya están relacionados.";
const RELACION_NO_ENCONTRADA = "No se ha encontrado la relación indicada.";

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

export function registrarRelacionesEscritura(app: FastifyInstance, db?: Kysely<Database>): void {
  // SEG-009 & SEG-016: Create a bidirectional link between two certified records.
  app.post<{ Params: { idTipo: string; id: string } }>(
    "/api/registros/:idTipo/:id/relaciones",
    async (request, reply): Promise<RelacionFicha> => {
      const parsedParams = paramsFichaRegistroSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }

      const parsedBody = cuerpoCrearRelacionSchema.safeParse(request.body);
      if (!parsedBody.success) {
        const mensaje =
          parsedBody.error.issues[0]?.message ?? "Los datos de la relación no son válidos.";
        return reply.code(400).send({ error: mensaje });
      }

      const { idTipo, id } = parsedParams.data;
      const { idTipoDestino, idRegistroDestino } = parsedBody.data;
      if (idTipo === idTipoDestino && id === idRegistroDestino) {
        return reply.code(400).send({ error: AUTO_RELACION });
      }

      if (!db) return reply.code(503).send({ error: SIN_BD });

      const tipoOrigen = obtenerTipo(idTipo);
      const tipoDestino = obtenerTipo(idTipoDestino);
      if (!tipoOrigen || !tipoDestino) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const resultado = await db.transaction().execute(async (trx) => {
        // Locked: two requests for the same origin check its relations one after the other.
        const origenRes = await sql<{ id: number }>`
          SELECT ${sql.ref(tipoOrigen.pk)}::int AS id
          FROM ${tablaLegacy(tipoOrigen)}
          WHERE ${sql.ref(tipoOrigen.pk)} = ${id}
          FOR NO KEY UPDATE`.execute(trx);
        if (!origenRes.rows[0]) {
          return { estado: "sin_origen" as const };
        }

        // Locked: it cannot be deleted before this relation is stored.
        const destinoRes = await sql<{
          id: number;
          asunto: string | null;
          fecha: string | null;
        }>`SELECT
            ${sql.ref(tipoDestino.pk)}::int AS id,
            nullif(btrim(${sql.ref(tipoDestino.asunto)}), '') AS asunto,
            ${dia(sql.ref(tipoDestino.fecha))} AS fecha
          FROM ${tablaLegacy(tipoDestino)}
          WHERE ${sql.ref(tipoDestino.pk)} = ${idRegistroDestino}
          FOR KEY SHARE`.execute(trx);
        const destino = destinoRes.rows[0];
        if (!destino) {
          return { estado: "sin_destino" as const };
        }

        const duplicadaRes = await sql<{ id: number }>`
          SELECT idregistrorelacion::int AS id
          FROM seguridad_legacy.tb0registrosrelacionados
          WHERE (
            idtiporegistroarelacionar = ${tipoOrigen.id}
            AND idregistroarelacionar = ${id}
            AND idtiporegistrorelacionado = ${tipoDestino.id}
            AND idregistrorelacionado = ${idRegistroDestino}
          ) OR (
            idtiporegistroarelacionar = ${tipoDestino.id}
            AND idregistroarelacionar = ${idRegistroDestino}
            AND idtiporegistrorelacionado = ${tipoOrigen.id}
            AND idregistrorelacionado = ${id}
          )
          LIMIT 1`.execute(trx);
        if (duplicadaRes.rows[0]) {
          return { estado: "duplicada" as const };
        }

        // The legacy application tells the related records of an origin apart only by their number.
        const mismoNumeroRes = await sql`
          SELECT 1 FROM seguridad_legacy.tb0registrosrelacionados
          WHERE idtiporegistroarelacionar = ${tipoOrigen.id}
            AND idregistroarelacionar = ${id}
            AND idregistrorelacionado = ${idRegistroDestino}
          LIMIT 1`.execute(trx);
        if (mismoNumeroRes.rows[0]) return { estado: "mismo_numero" as const };

        const insertRes = await sql<{ id: number }>`
          INSERT INTO seguridad_legacy.tb0registrosrelacionados (
            idtiporegistroarelacionar,
            idregistroarelacionar,
            idtiporegistrorelacionado,
            idregistrorelacionado
          )
          VALUES (${tipoOrigen.id}, ${id}, ${tipoDestino.id}, ${idRegistroDestino})
          RETURNING idregistrorelacion::int AS id`.execute(trx);

        const idRelacion = insertRes.rows[0]?.id;
        if (idRelacion === undefined) {
          throw new Error("INSERT into tb0registrosrelacionados did not return a primary key");
        }

        return {
          estado: "creada" as const,
          idRelacion,
          asunto: destino.asunto,
          fecha: destino.fecha,
        };
      });

      if (resultado.estado === "sin_origen") {
        return reply.code(404).send({ error: ORIGEN_NO_ENCONTRADO });
      }
      if (resultado.estado === "sin_destino") {
        return reply.code(404).send({ error: DESTINO_NO_ENCONTRADO });
      }
      if (resultado.estado === "duplicada") {
        return reply.code(409).send({
          error: RELACION_DUPLICADA,
          codigo: CODIGO_RELACION_DUPLICADA,
        });
      }

      if (resultado.estado === "mismo_numero") {
        return reply.code(409).send({
          error: `Este registro ya está relacionado con otro de distinto tipo que también es el n.º ${idRegistroDestino}. No puede tener dos con el mismo número.`,
          codigo: CODIGO_RELACION_DUPLICADA,
        });
      }

      // D106: Audit log with opaque IDs only; never log record subjects, notes, names, or emails.
      app.observability.audit({
        action: "seguridad.relacion.create",
        outcome: "success",
        resource: { type: "relacion", id: String(resultado.idRelacion) },
        message: "Seguridad relation created",
        details: {
          relacion_id: resultado.idRelacion,
          origen_tipo_id: tipoOrigen.id,
          origen_id: id,
          destino_tipo_id: tipoDestino.id,
          destino_id: idRegistroDestino,
        },
      });

      const relacion: RelacionFicha = {
        idRelacion: resultado.idRelacion,
        idTipo: tipoDestino.id,
        tipoAlias: tipoDestino.alias,
        idRegistro: idRegistroDestino,
        asunto: resultado.asunto,
        fecha: resultado.fecha,
        direccion: "origen",
      };
      return reply.code(201).send(relacion);
    },
  );

  // SEG-017: Delete a relation involving the given record (origin or destination), with every repeated row of the same
  // origin and related record: with one left, the relation would still be there. The inverse one stays.
  app.delete<{ Params: { idTipo: string; id: string; idRelacion: string } }>(
    "/api/registros/:idTipo/:id/relaciones/:idRelacion",
    async (request, reply) => {
      const parsedParams = paramsRelacionRegistroSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id, idRelacion } = parsedParams.data;
      const { rows } = await sql<{ id: number }>`
        DELETE FROM seguridad_legacy.tb0registrosrelacionados
        WHERE (idtiporegistroarelacionar, idregistroarelacionar,
               idtiporegistrorelacionado, idregistrorelacionado) = (
          SELECT idtiporegistroarelacionar, idregistroarelacionar,
                 idtiporegistrorelacionado, idregistrorelacionado
          FROM seguridad_legacy.tb0registrosrelacionados
          WHERE idregistrorelacion = ${idRelacion}
            AND (
              (idtiporegistroarelacionar = ${idTipo} AND idregistroarelacionar = ${id})
              OR (idtiporegistrorelacionado = ${idTipo} AND idregistrorelacionado = ${id})
            )
        )
        RETURNING idregistrorelacion::int AS id`.execute(db);

      if (!rows[0]) {
        return reply.code(404).send({ error: RELACION_NO_ENCONTRADA });
      }

      // D106: Audit log with opaque IDs only; never log record subjects, notes, names, or emails.
      app.observability.audit({
        action: "seguridad.relacion.delete",
        outcome: "success",
        resource: { type: "relacion", id: String(idRelacion) },
        message: "Seguridad relation deleted",
        details: {
          relacion_id: idRelacion,
          tipo_id: idTipo,
          registro_id: id,
          filas: rows.length,
        },
      });

      return reply.code(204).send();
    },
  );
}
