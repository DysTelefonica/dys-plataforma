import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { paramsTipoSchema } from "../shared/buscador.js";
import {
  CODIGO_CONFLICTO_DEPENDENCIAS,
  type CuerpoEdicionRegistro,
  consultaBajaRegistroSchema,
  cuerpoEdicionRegistroSchema,
  SIN_USUARIO_DE_RED,
  validarCuerpoParaTipo,
  validarEdicion,
} from "../shared/escritura.js";
import { type FichaRegistro, paramsFichaRegistroSchema } from "../shared/ficha.js";
import { type CampoExtra, type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import {
  borrarFicheroAdjunto,
  CLAVE_COMPROBACION,
  comprobarAlmacen,
  SIN_ALMACEN,
} from "./adjuntos-escritura.js";
import { errorDeConsulta, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";
import { cargarFichaRegistro, leerRegistroEditable } from "./ficha.js";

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

const usuarioDeRed = (request: FastifyRequest): string | null =>
  request.identidad?.usuarioRed?.trim().slice(0, 255) || null;

/** Only the columns that change, plus who and when. */
function asignaciones(
  tipo: DefinicionTipo,
  { asunto, fecha, notas, juridicas = {}, camposEspecificos = {} }: CuerpoEdicionRegistro,
  usuarioRegistra: string,
): RawBuilder<unknown>[] {
  const pone = (columna: string, valor: RawBuilder<unknown>) => sql`${sql.ref(columna)} = ${valor}`;
  return [
    pone("fecharegistro", sql`timezone('Europe/Madrid', now())::timestamp(0)`),
    pone("usuarioregistra", sql`${usuarioRegistra}`),
    ...(asunto === undefined ? [] : [pone(tipo.asunto, sql`${asunto}`)]),
    ...(fecha === undefined ? [] : [pone(tipo.fecha, sql`${fecha}::timestamp(0)`)]),
    ...(notas === undefined ? [] : [pone(tipo.notas, sql`${notas}`)]),
    ...Object.entries(juridicas).map(([clave, activa]) =>
      pone(`juridica${clave}`, sql`${marcaJuridica(activa === true)}`),
    ),
    ...tipo.campos
      .filter((c) => c.columna in camposEspecificos)
      .map((c) => pone(c.columna, valorCampoExtraSql(c, camposEspecificos[c.columna] ?? null))),
  ];
}

const ESPERA_MAXIMA_BAJA = "3s";
/** Lock wait that ran out, and deadlock: the transaction is rolled back and can be tried again. */
const SIN_BLOQUEO = new Set(["55P03", "40P01"]);
const GUARDANDO_A_LA_VEZ =
  "No se ha eliminado nada: en este momento alguien está guardando este registro, o un documento adjunto o una relación de cualquier otro, y hay que esperar a que termine. Inténtelo de nuevo en unos segundos.";

function mensajeConflictoDependencias(adjuntos: number, relaciones: number): string {
  const partes: string[] = [];
  if (adjuntos > 0) {
    partes.push(adjuntos === 1 ? "1 documento adjunto" : `${adjuntos} documentos adjuntos`);
  }
  if (relaciones > 0) {
    partes.push(relaciones === 1 ? "1 relación" : `${relaciones} relaciones`);
  }
  const tiene =
    partes.length > 0
      ? `tiene ${partes.join(" y ")}`
      : "no tiene documentos adjuntos ni relaciones";
  return `El registro ${tiene}. Para eliminarlo, confirme esos recuentos.`;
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
      const usuarioRegistra = usuarioDeRed(request);
      if (!usuarioRegistra) return reply.code(403).send({ error: SIN_USUARIO_DE_RED });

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

      const edicion = cuerpoEdicionRegistroSchema.safeParse(request.body);
      if (!edicion.success) {
        return reply.code(400).send({ error: errorDeConsulta(edicion.error) });
      }
      const usuarioRegistra = usuarioDeRed(request);
      if (!usuarioRegistra) return reply.code(403).send({ error: SIN_USUARIO_DE_RED });

      const resultado = await db.transaction().execute(async (trx) => {
        // Locked: what changes is decided against what is stored now.
        await sql`SELECT 1 FROM ${tablaLegacy(tipo)}
          WHERE ${sql.ref(tipo.pk)} = ${id} FOR UPDATE`.execute(trx);
        const actual = await leerRegistroEditable(trx, tipo, id);
        if (!actual) return null;
        const validacion = validarEdicion(tipo, actual, edicion.data);
        if (validacion.ok) {
          await sql`
            UPDATE ${tablaLegacy(tipo)}
            SET ${sql.join(asignaciones(tipo, validacion.cambios, usuarioRegistra), sql`, `)}
            WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(trx);
        }
        return validacion;
      });

      if (!resultado) return reply.code(404).send({ error: NO_ENCONTRADO });
      if (!resultado.ok) {
        const { error, erroresCampo } = resultado;
        return reply.code(400).send({ error, erroresCampo });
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

  // Deletes the record with its attachments and relations, only if they are as many as the person confirmed.
  app.delete<{ Params: { idTipo: string; id: string }; Querystring: Record<string, unknown> }>(
    "/api/registros/:idTipo/:id",
    async (request, reply) => {
      const parsedParams = paramsFichaRegistroSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
      }
      const confirmados = consultaBajaRegistroSchema.safeParse(request.query);
      if (!confirmados.success) {
        return reply.code(400).send({ error: errorDeConsulta(confirmados.error) });
      }
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsedParams.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      // Before the transaction: a storage that hangs must not hold locks.
      if (confirmados.data.adjuntos > 0) {
        const fallo = almacen
          ? await comprobarAlmacen(almacen, CLAVE_COMPROBACION, request.log, {
              tipo_id: tipo.id,
              registro_id: id,
            })
          : { estado: 503, error: SIN_ALMACEN };
        if (fallo) return reply.code(fallo.estado).send({ error: fallo.error });
      }

      const borrar = db.transaction().execute(async (trx) => {
        await sql.raw(`SET LOCAL lock_timeout = '${ESPERA_MAXIMA_BAJA}'`).execute(trx);
        const { rows: existentes } = await sql<{ id: number }>`
          SELECT ${sql.ref(tipo.pk)}::int AS id
          FROM ${tablaLegacy(tipo)}
          WHERE ${sql.ref(tipo.pk)} = ${id}
          FOR UPDATE`.execute(trx);

        if (!existentes[0]) {
          return { estado: "no_encontrado" as const };
        }

        // The legacy application adds attachments without locking the record, and commits after copying the file:
        // wait for it, and let nobody add anything between the count and the deletion.
        await sql`LOCK TABLE seguridad_legacy.tb0adjuntos, seguridad_legacy.tb0registrosrelacionados
          IN SHARE ROW EXCLUSIVE MODE`.execute(trx);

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
        if (adjuntos !== confirmados.data.adjuntos || relaciones !== confirmados.data.relaciones) {
          return { estado: "conflicto" as const, adjuntos, relaciones };
        }

        const { rows: adjuntosBorrados } = await sql<{ id: number; nombre_almacen: string | null }>`
          DELETE FROM seguridad_legacy.tb0adjuntos
          WHERE idtiporegistro = ${tipo.id} AND idregistro = ${id}
          RETURNING idadjunto::int AS id, nullif(btrim(nombreadjunto), '') AS nombre_almacen`.execute(
          trx,
        );

        await sql`
          DELETE FROM seguridad_legacy.tb0registrosrelacionados
          WHERE (idtiporegistroarelacionar = ${tipo.id} AND idregistroarelacionar = ${id})
             OR (idtiporegistrorelacionado = ${tipo.id} AND idregistrorelacionado = ${id})`.execute(
          trx,
        );

        await sql`
          DELETE FROM ${tablaLegacy(tipo)}
          WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(trx);

        return { estado: "borrado" as const, adjuntos, relaciones, adjuntosBorrados };
      });
      const resultado = await borrar.catch((error: unknown) => {
        if (!SIN_BLOQUEO.has((error as { code?: string } | null)?.code ?? "")) throw error;
        return { estado: "ocupado" as const };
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
      if (resultado.estado === "ocupado") {
        return reply.code(503).send({ error: GUARDANDO_A_LA_VEZ });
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
          adjuntos: resultado.adjuntos,
          relaciones: resultado.relaciones,
        },
      });

      // Only now that the database has confirmed: a file cannot be brought back.
      for (const { id: idAdjunto, nombre_almacen: clave } of resultado.adjuntosBorrados) {
        if (almacen && clave) {
          await borrarFicheroAdjunto(almacen, clave, request.log, {
            tipo_id: tipo.id,
            registro_id: id,
            adjunto_id: idAdjunto,
          });
        }
      }

      return reply.code(204).send();
    },
  );
}
