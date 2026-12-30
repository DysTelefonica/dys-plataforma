import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { paramsTipoSchema } from "../shared/buscador.js";
import { CODIGO_CONFLICTO_DEPENDENCIAS, validarCuerpoParaTipo } from "../shared/escritura.js";
import { type FichaRegistro, paramsFichaRegistroSchema } from "../shared/ficha.js";
import { type CampoExtra, type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import { errorDeConsulta, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";
import { cargarFichaRegistro } from "./ficha.js";

const SI = "Sí";
const NO = "No";
const NO_ENCONTRADO = "No se ha encontrado el registro.";

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

function marcaJuridica(activo: boolean): string {
  return activo ? SI : NO;
}

function valorCampoExtraSql(campo: CampoExtra, valor: string | null): RawBuilder<unknown> {
  if (campo.tipo === "fecha") {
    return valor ? sql`${valor}::timestamp(0)` : sql`NULL`;
  }
  return sql`${valor}`;
}

function resolverUsuarioRegistra(request: FastifyRequest): string | null {
  const valor = (
    request.identidad?.usuarioRed?.trim() ||
    request.identidad?.nombre?.trim() ||
    ""
  ).slice(0, 255);
  return valor || null;
}

function mensajeConflictoDependencias(adjuntos: number, relaciones: number): string {
  const partes: string[] = [];
  if (adjuntos > 0) {
    partes.push(adjuntos === 1 ? "1 documento adjunto" : `${adjuntos} documentos adjuntos`);
  }
  if (relaciones > 0) {
    partes.push(relaciones === 1 ? "1 relación" : `${relaciones} relaciones`);
  }
  return `No se puede eliminar el registro porque tiene ${partes.join(" y ")}. Retire primero esas dependencias antes de eliminarlo.`;
}

export function registrarEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
): void {
  // SEG-008 & SEG-013: Create (and copy) a record in any of the 21 certified tables.
  app.post<{ Params: { idTipo: string } }>(
    "/api/registros/:idTipo",
    async (request, reply): Promise<FichaRegistro> => {
      const parsedParams = paramsTipoSchema.safeParse({ id: request.params.idTipo });
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const tipo = obtenerTipo(parsedParams.data.id);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const validacion = validarCuerpoParaTipo(tipo, request.body);
      if (!validacion.ok) {
        return reply.code(400).send({
          error: validacion.error,
          erroresCampo: validacion.erroresCampo,
        });
      }

      const { datos } = validacion;
      const usuarioRegistra = resolverUsuarioRegistra(request);

      const columnas: RawBuilder<unknown>[] = [
        sql.ref("fecharegistro"),
        sql.ref("usuarioregistra"),
        sql.ref("juridicatde"),
        sql.ref("juridicatme"),
        sql.ref("juridicatsol"),
        sql.ref("juridicatis"),
        sql.ref(tipo.asunto),
        sql.ref(tipo.fecha),
        sql.ref(tipo.notas),
        ...tipo.campos.map((c) => sql.ref(c.columna)),
      ];

      const valores: RawBuilder<unknown>[] = [
        sql`timezone('Europe/Madrid', now())::timestamp(0)`,
        sql`${usuarioRegistra}`,
        sql`${marcaJuridica(datos.juridicas.tde)}`,
        sql`${marcaJuridica(datos.juridicas.tme)}`,
        sql`${marcaJuridica(datos.juridicas.tsol)}`,
        sql`${marcaJuridica(datos.juridicas.tis)}`,
        sql`${datos.asunto}`,
        sql`${datos.fecha}::timestamp(0)`,
        sql`${datos.notas}`,
        ...tipo.campos.map((c) =>
          valorCampoExtraSql(c, datos.camposEspecificos[c.columna] ?? null),
        ),
      ];

      const { rows } = await sql<{ id: number }>`
        INSERT INTO ${tablaLegacy(tipo)} (${sql.join(columnas, sql`, `)})
        VALUES (${sql.join(valores, sql`, `)})
        RETURNING ${sql.ref(tipo.pk)}::int AS id`.execute(db);

      const nuevoId = rows[0]?.id;
      if (nuevoId === undefined) {
        throw new Error(`INSERT into ${tipo.tabla} did not return a primary key`);
      }

      // D106: Audit log with opaque IDs only; never log asunto, notas, field values, names, or emails.
      app.observability.audit({
        action: "seguridad.registro.create",
        outcome: "success",
        resource: { type: "registro", id: `${tipo.id}:${nuevoId}` },
        message: "Seguridad record created",
        details: {
          tipo_id: tipo.id,
          registro_id: nuevoId,
        },
      });

      const ficha = await cargarFichaRegistro(db, tipo, nuevoId, almacen);
      if (!ficha) {
        throw new Error(`Created record ${tipo.id}:${nuevoId} could not be reloaded`);
      }

      return reply.code(201).header("location", `/api/registros/${tipo.id}/${nuevoId}`).send(ficha);
    },
  );

  // Update an existing record in any of the 21 certified tables.
  app.put<{ Params: { idTipo: string; id: string } }>(
    "/api/registros/:idTipo/:id",
    async (request, reply): Promise<FichaRegistro> => {
      const parsedParams = paramsFichaRegistroSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsedParams.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const validacion = validarCuerpoParaTipo(tipo, request.body);
      if (!validacion.ok) {
        return reply.code(400).send({
          error: validacion.error,
          erroresCampo: validacion.erroresCampo,
        });
      }

      const { datos } = validacion;
      const usuarioRegistra = resolverUsuarioRegistra(request);

      const asignaciones: RawBuilder<unknown>[] = [
        sql`${sql.ref("fecharegistro")} = timezone('Europe/Madrid', now())::timestamp(0)`,
        sql`${sql.ref("usuarioregistra")} = ${usuarioRegistra}`,
        sql`${sql.ref("juridicatde")} = ${marcaJuridica(datos.juridicas.tde)}`,
        sql`${sql.ref("juridicatme")} = ${marcaJuridica(datos.juridicas.tme)}`,
        sql`${sql.ref("juridicatsol")} = ${marcaJuridica(datos.juridicas.tsol)}`,
        sql`${sql.ref("juridicatis")} = ${marcaJuridica(datos.juridicas.tis)}`,
        sql`${sql.ref(tipo.asunto)} = ${datos.asunto}`,
        sql`${sql.ref(tipo.fecha)} = ${datos.fecha}::timestamp(0)`,
        sql`${sql.ref(tipo.notas)} = ${datos.notas}`,
        ...tipo.campos.map(
          (c) =>
            sql`${sql.ref(c.columna)} = ${valorCampoExtraSql(c, datos.camposEspecificos[c.columna] ?? null)}`,
        ),
      ];

      const { rows } = await sql<{ id: number }>`
        UPDATE ${tablaLegacy(tipo)}
        SET ${sql.join(asignaciones, sql`, `)}
        WHERE ${sql.ref(tipo.pk)} = ${id}
        RETURNING ${sql.ref(tipo.pk)}::int AS id`.execute(db);

      if (!rows[0]) {
        return reply.code(404).send({ error: NO_ENCONTRADO });
      }

      // D106: Audit log with opaque IDs only; never log asunto, notas, field values, names, or emails.
      app.observability.audit({
        action: "seguridad.registro.update",
        outcome: "success",
        resource: { type: "registro", id: `${tipo.id}:${id}` },
        message: "Seguridad record updated",
        details: {
          tipo_id: tipo.id,
          registro_id: id,
        },
      });

      const ficha = await cargarFichaRegistro(db, tipo, id, almacen);
      if (!ficha) {
        return reply.code(404).send({ error: NO_ENCONTRADO });
      }

      return reply.code(200).send(ficha);
    },
  );

  // Safe delete: locks the row, rejects with 409 if attachments or relations exist, otherwise deletes.
  app.delete<{ Params: { idTipo: string; id: string } }>(
    "/api/registros/:idTipo/:id",
    async (request, reply) => {
      const parsedParams = paramsFichaRegistroSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsedParams.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const resultado = await db.transaction().execute(async (trx) => {
        const { rows: existentes } = await sql<{ id: number }>`
          SELECT ${sql.ref(tipo.pk)}::int AS id
          FROM ${tablaLegacy(tipo)}
          WHERE ${sql.ref(tipo.pk)} = ${id}
          FOR UPDATE`.execute(trx);

        if (!existentes[0]) {
          return { estado: "no_encontrado" as const };
        }

        const adjRes = await sql<{ total: number }>`
          SELECT count(*)::int AS total
          FROM seguridad_legacy.tb0adjuntos
          WHERE idtiporegistro = ${tipo.id} AND idregistro = ${id}`.execute(trx);

        const relRes = await sql<{ total: number }>`
          SELECT count(*)::int AS total
          FROM seguridad_legacy.tb0registrosrelacionados
          WHERE (idtiporegistroarelacionar = ${tipo.id} AND idregistroarelacionar = ${id})
             OR (idtiporegistrorelacionado = ${tipo.id} AND idregistrorelacionado = ${id})`.execute(
          trx,
        );

        const adjuntos = Number(adjRes.rows[0]?.total ?? 0);
        const relaciones = Number(relRes.rows[0]?.total ?? 0);
        if (adjuntos > 0 || relaciones > 0) {
          return { estado: "conflicto" as const, adjuntos, relaciones };
        }

        await sql`
          DELETE FROM ${tablaLegacy(tipo)}
          WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(trx);

        return { estado: "borrado" as const };
      });

      if (resultado.estado === "no_encontrado") {
        return reply.code(404).send({ error: NO_ENCONTRADO });
      }
      if (resultado.estado === "conflicto") {
        return reply.code(409).send({
          error: mensajeConflictoDependencias(resultado.adjuntos, resultado.relaciones),
          codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
          adjuntos: resultado.adjuntos,
          relaciones: resultado.relaciones,
        });
      }

      // D106: Audit log with opaque IDs only; never log asunto, notas, field values, names, or emails.
      app.observability.audit({
        action: "seguridad.registro.delete",
        outcome: "success",
        resource: { type: "registro", id: `${tipo.id}:${id}` },
        message: "Seguridad record deleted",
        details: {
          tipo_id: tipo.id,
          registro_id: id,
        },
      });

      return reply.code(204).send();
    },
  );
}
