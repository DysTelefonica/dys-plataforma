import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
  type RecepcionAlmacenAnexos,
} from "@dys/almacen-ficheros";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  CABECERA_NOMBRE_ADJUNTO,
  CODIGO_ADJUNTO_DUPLICADO,
  construirClaveAdjunto,
  MAX_BYTES_ADJUNTO,
  MAX_LONGITUD_NOMBRE_ADJUNTO,
  sanearNombreLocalAdjunto,
} from "../shared/fase3.js";
import {
  type AdjuntoFicha,
  paramsAdjuntoRegistroSchema,
  paramsFichaRegistroSchema,
} from "../shared/ficha.js";
import { type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import { dia, errorDeConsulta, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";

export const SIN_ALMACEN = "El almacén de documentos no está disponible temporalmente.";
const REGISTRO_NO_ENCONTRADO = "No se ha encontrado el registro.";
const ADJUNTO_NO_ENCONTRADO = "No se ha encontrado el documento adjunto.";
const ADJUNTO_DUPLICADO = "Ya existe un archivo adjunto con el mismo nombre en este registro.";
const ARCHIVO_VACIO = "El archivo está vacío.";
const TIPO_NO_ADMITIDO = "El archivo debe enviarse con tipo de contenido application/octet-stream.";
const NOMBRE_REQUERIDO = `Debe indicar el nombre del archivo en la cabecera ${CABECERA_NOMBRE_ADJUNTO}.`;
const NOMBRE_CODIFICACION_INVALIDA = "El nombre del archivo no está codificado correctamente.";
const EXTENSION_NO_ADMITIDA =
  "La extensión del archivo no se puede guardar. Cámbiele el nombre y vuelva a intentarlo.";
const DEMASIADO_GRANDE = `El archivo supera el tamaño máximo permitido de ${Math.round(MAX_BYTES_ADJUNTO / (1024 * 1024))} MB.`;
const SIN_DATOS = "La subida se ha interrumpido porque no han llegado datos a tiempo.";
const ERROR_ESCRITURA = "No se ha podido guardar el archivo en el almacén.";
const ERROR_ACCESO_ALMACEN = "No se ha podido acceder al almacén de documentos.";
const CLAVE_CONFLICTO = "Ya existe un archivo con esa clave en el almacén.";
const PLAZO_SIN_DATOS_MS = 30_000;

/** Original `Content-Type` header before normalizing to `application/octet-stream` for streaming. */
const tipoRecibido = new WeakMap<FastifyRequest, string>();

class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 404 | 408 | 409 | 413 | 415 | 502 | 503,
    mensaje: string,
    readonly codigo?: string,
  ) {
    super(mensaje);
  }
}

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

function responderRechazo(reply: FastifyReply, rechazo: Rechazo) {
  return reply.code(rechazo.estado).send({
    error: rechazo.message,
    ...(rechazo.codigo ? { codigo: rechazo.codigo } : {}),
  });
}

function mapearErrorAlmacen(error: ErrorAlmacenAnexos): Rechazo {
  switch (error.causa) {
    case "demasiado-grande":
      return new Rechazo(413, DEMASIADO_GRANDE);
    case "raiz-inexistente":
      return new Rechazo(503, SIN_ALMACEN);
    case "sin-datos":
      return new Rechazo(408, SIN_DATOS);
    case "clave-invalida":
      return new Rechazo(400, EXTENSION_NO_ADMITIDA);
    case "ya-existe":
      return new Rechazo(409, CLAVE_CONFLICTO);
    default:
      return new Rechazo(502, ERROR_ESCRITURA);
  }
}

function extraerNombreAdjunto(
  request: FastifyRequest,
): { ok: true; nombre: string } | { ok: false; error: string } {
  const crudo = request.headers[CABECERA_NOMBRE_ADJUNTO.toLowerCase()];
  if (typeof crudo !== "string" || crudo.trim() === "") {
    return { ok: false, error: NOMBRE_REQUERIDO };
  }
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(crudo);
  } catch {
    return { ok: false, error: NOMBRE_CODIFICACION_INVALIDA };
  }
  return sanearNombreLocalAdjunto(decodificado);
}

/** Key that no attachment has: looking for it only tells whether the storage answers. */
export const CLAVE_COMPROBACION = "comprobacion-raiz";

type IdentificadoresLog = { tipo_id: number; registro_id: number; adjunto_id?: number };

/** What to answer when the storage cannot be used, or `null` when it can. */
export async function comprobarAlmacen(
  almacen: PuertoAlmacenAnexos,
  clave: string,
  log: FastifyBaseLogger,
  identificadores: IdentificadoresLog,
): Promise<{ estado: 502 | 503; error: string } | null> {
  try {
    await almacen.existe(clave);
  } catch (error) {
    if (!(error instanceof ErrorAlmacenAnexos)) throw error;
    if (error.causa === "raiz-inexistente") return { estado: 503, error: SIN_ALMACEN };
    if (error.causa === "error-lectura") {
      log.error(
        { causa: error.causa, ...identificadores },
        "Failed to verify attachment storage before deletion",
      );
      return { estado: 502, error: ERROR_ACCESO_ALMACEN };
    }
    // Legacy invalid keys (`clave-invalida`) still verify root reachability via a safe probe.
    if (error.causa === "clave-invalida") {
      try {
        await almacen.existe(CLAVE_COMPROBACION);
      } catch (probeErr) {
        if (probeErr instanceof ErrorAlmacenAnexos && probeErr.causa === "raiz-inexistente") {
          return { estado: 503, error: SIN_ALMACEN };
        }
      }
    }
  }
  return null;
}

/** Removes the file of an attachment already deleted from the database; a failure is only logged. */
export async function borrarFicheroAdjunto(
  almacen: PuertoAlmacenAnexos,
  clave: string,
  log: FastifyBaseLogger,
  identificadores: IdentificadoresLog,
): Promise<void> {
  const nfc = clave.normalize("NFC");
  const claves = nfc !== clave ? [clave, nfc] : [clave];
  for (const candidata of claves) {
    try {
      await almacen.borrar(candidata);
    } catch (error) {
      // Post-commit physical delete failure: log opaque IDs only (never filenames or paths).
      const causa = error instanceof ErrorAlmacenAnexos ? error.causa : "error-desconocido";
      log.warn(
        { event_code: "seguridad.adjunto.fichero_huerfano", causa, ...identificadores },
        "Failed to remove physical attachment file after DB deletion",
      );
    }
  }
}

export function registrarAdjuntosEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
): void {
  const { observability } = app;

  // Scoped sub-plugin so `application/octet-stream` streaming parser only applies to attachment writes.
  app.register(async (subApp) => {
    subApp.addContentTypeParser("application/octet-stream", (_request, payload, done) => {
      done(null, payload);
    });

    // SEG-061 + D-06 (`adjuntoencriptado = NULL`): Stream upload into `@dys/almacen-ficheros`.
    subApp.post<{ Params: { idTipo: string; id: string } }>(
      "/api/registros/:idTipo/:id/adjuntos",
      {
        // Preserve original Content-Type for our Spanish 415 message while bypassing Fastify's default 415.
        onRequest: async (request) => {
          tipoRecibido.set(request, String(request.headers["content-type"] ?? ""));
          request.headers["content-type"] = "application/octet-stream";
        },
      },
      async (request, reply) => {
        const parsedParams = paramsFichaRegistroSchema.safeParse(request.params);
        if (!parsedParams.success) {
          return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
        }
        if (!db) return reply.code(503).send({ error: SIN_BD });
        if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

        const contentType = (tipoRecibido.get(request) ?? "").toLowerCase();
        if (!contentType.startsWith("application/octet-stream")) {
          return reply.code(415).send({ error: TIPO_NO_ADMITIDO });
        }

        const nombreRes = extraerNombreAdjunto(request);
        if (!nombreRes.ok) {
          return reply.code(400).send({ error: nombreRes.error });
        }
        const nombreLocal = nombreRes.nombre;

        const declarado = Number(request.headers["content-length"] ?? 0);
        if (Number.isFinite(declarado) && declarado > MAX_BYTES_ADJUNTO) {
          return reply.code(413).send({ error: DEMASIADO_GRANDE });
        }

        const { idTipo, id } = parsedParams.data;
        const tipo = obtenerTipo(idTipo);
        if (!tipo) {
          return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
        }

        let recepcion: RecepcionAlmacenAnexos | undefined;
        let claveConfirmada: string | undefined;

        try {
          const creado = await db.transaction().execute(async (trx) => {
            const { rows: registroRows } = await sql<{ id: number }>`
              SELECT ${sql.ref(tipo.pk)}::int AS id
              FROM ${tablaLegacy(tipo)}
              WHERE ${sql.ref(tipo.pk)} = ${id}
              FOR NO KEY UPDATE`.execute(trx);
            if (!registroRows[0]) {
              throw new Rechazo(404, REGISTRO_NO_ENCONTRADO);
            }

            const { rows: dupRows } = await sql<{ id: number }>`
              SELECT idadjunto::int AS id
              FROM seguridad_legacy.tb0adjuntos
              WHERE idtiporegistro = ${tipo.id}
                AND idregistro = ${id}
                AND lower(btrim(nombreadjuntolocal)) = lower(${nombreLocal})
              LIMIT 1`.execute(trx);
            if (dupRows[0]) {
              throw new Rechazo(409, ADJUNTO_DUPLICADO, CODIGO_ADJUNTO_DUPLICADO);
            }

            const provisional = `tmp_${randomUUID()}`;
            const { rows: insertRows } = await sql<{ id: number; fecha: string | null }>`
              INSERT INTO seguridad_legacy.tb0adjuntos (
                idregistro,
                idtiporegistro,
                fechaadjunto,
                nombreadjuntolocal,
                nombreadjunto,
                adjuntoencriptado
              )
              VALUES (
                ${id},
                ${tipo.id},
                timezone('Europe/Madrid', now())::timestamp(0),
                ${nombreLocal},
                ${provisional},
                NULL
              )
              RETURNING idadjunto::int AS id, ${dia(sql`fechaadjunto`)} AS fecha`.execute(trx);

            const fila = insertRows[0];
            if (!fila) {
              throw new Error("INSERT into tb0adjuntos did not return a primary key");
            }

            const claveFinal = construirClaveAdjunto(tipo.id, fila.id, nombreLocal);
            if (claveFinal.length > MAX_LONGITUD_NOMBRE_ADJUNTO) {
              throw new Rechazo(400, EXTENSION_NO_ADMITIDA);
            }
            await sql`
              UPDATE seguridad_legacy.tb0adjuntos
              SET nombreadjunto = ${claveFinal}
              WHERE idadjunto = ${fila.id}`.execute(trx);

            const recibida = await almacen.recibir(claveFinal, request.body as Readable, {
              maxBytes: MAX_BYTES_ADJUNTO,
              sinDatosMs: PLAZO_SIN_DATOS_MS,
            });
            recepcion = recibida;

            if (recibida.bytes === 0) {
              await recibida.descartar();
              throw new Rechazo(400, ARCHIVO_VACIO);
            }

            await recibida.confirmar();
            claveConfirmada = claveFinal;

            return {
              id: fila.id,
              fecha: fila.fecha,
              claveFinal,
              bytes: recibida.bytes,
            };
          });

          // D106: Audit log with opaque IDs and byte size only; never log filenames or paths.
          observability.audit({
            action: "seguridad.adjunto.create",
            outcome: "success",
            resource: { type: "adjunto", id: String(creado.id) },
            message: "Seguridad attachment created",
            details: {
              tipo_id: tipo.id,
              registro_id: id,
              adjunto_id: creado.id,
              bytes: creado.bytes,
            },
          });

          const respuesta: AdjuntoFicha = {
            id: creado.id,
            nombreLocal,
            nombreAlmacen: creado.claveFinal,
            fecha: creado.fecha,
            encriptado: false,
          };
          return reply.code(201).send(respuesta);
        } catch (error) {
          await recepcion?.descartar();
          // Compensate if storage commit succeeded right before a DB COMMIT failure.
          if (claveConfirmada) {
            await almacen.borrar(claveConfirmada).catch(() => undefined);
          }

          if (error instanceof Rechazo) {
            return responderRechazo(reply, error);
          }
          if (error instanceof ErrorAlmacenAnexos) {
            const rechazo = mapearErrorAlmacen(error);
            if (rechazo.estado === 502) {
              request.log.error(
                { causa: error.causa, tipo_id: tipo.id, registro_id: id },
                "Failed to store attachment in storage",
              );
            }
            return responderRechazo(reply, rechazo);
          }
          throw error;
        }
      },
    );

    // Delete attachment metadata and physical file (fails closed with 503 if storage root is unmounted).
    subApp.delete<{ Params: { idTipo: string; id: string; idAdjunto: string } }>(
      "/api/registros/:idTipo/:id/adjuntos/:idAdjunto",
      async (request, reply) => {
        const parsedParams = paramsAdjuntoRegistroSchema.safeParse(request.params);
        if (!parsedParams.success) {
          return reply.code(400).send({ error: errorDeConsulta(parsedParams.error) });
        }
        if (!db) return reply.code(503).send({ error: SIN_BD });
        if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

        const { idTipo, id, idAdjunto } = parsedParams.data;

        const { rows: existentes } = await sql<{ nombre_almacen: string | null }>`
          SELECT nullif(btrim(nombreadjunto), '') AS nombre_almacen
          FROM seguridad_legacy.tb0adjuntos
          WHERE idadjunto = ${idAdjunto}
            AND idtiporegistro = ${idTipo}
            AND idregistro = ${id}
          LIMIT 1`.execute(db);

        const existente = existentes[0];
        if (!existente) {
          return reply.code(404).send({ error: ADJUNTO_NO_ENCONTRADO });
        }

        // Verify storage root reachability BEFORE removing DB metadata to avoid silent orphans on unmounted volumes.
        const fallo = await comprobarAlmacen(
          almacen,
          existente.nombre_almacen ?? CLAVE_COMPROBACION,
          request.log,
          { tipo_id: idTipo, registro_id: id, adjunto_id: idAdjunto },
        );
        if (fallo) return reply.code(fallo.estado).send({ error: fallo.error });

        const { rows: borrados } = await sql<{ nombre_almacen: string | null }>`
          DELETE FROM seguridad_legacy.tb0adjuntos
          WHERE idadjunto = ${idAdjunto}
            AND idtiporegistro = ${idTipo}
            AND idregistro = ${id}
          RETURNING nullif(btrim(nombreadjunto), '') AS nombre_almacen`.execute(db);

        const borrado = borrados[0];
        if (!borrado) {
          return reply.code(404).send({ error: ADJUNTO_NO_ENCONTRADO });
        }

        if (borrado.nombre_almacen) {
          await borrarFicheroAdjunto(almacen, borrado.nombre_almacen, request.log, {
            tipo_id: idTipo,
            registro_id: id,
            adjunto_id: idAdjunto,
          });
        }

        // D106: Audit log with opaque IDs only; never log filenames or paths.
        observability.audit({
          action: "seguridad.adjunto.delete",
          outcome: "success",
          resource: { type: "adjunto", id: String(idAdjunto) },
          message: "Seguridad attachment deleted",
          details: {
            tipo_id: idTipo,
            registro_id: id,
            adjunto_id: idAdjunto,
          },
        });

        return reply.code(204).send();
      },
    );
  });
}
