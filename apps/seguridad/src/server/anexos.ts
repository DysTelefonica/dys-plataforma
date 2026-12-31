import { createHash } from "node:crypto";
import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import {
  consultaAyudaDocumentalSchema,
  paramsAdjuntoRegistroSchema,
  paramsAyudaDocumentalSchema,
  type RespuestaAyudaDocumental,
} from "../shared/ficha.js";
import { obtenerTipo } from "../shared/tipos.js";
import { errorDeConsulta, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";
import { leerDocumentosAyuda } from "./ficha.js";

const SIN_ALMACEN = "El almacén de documentos no está disponible temporalmente.";
const ADJUNTO_NO_ENCONTRADO = "No se ha encontrado el documento adjunto.";
const AYUDA_NO_ENCONTRADA = "No se ha encontrado el documento de ayuda.";
const FICHERO_NO_ACCESIBLE = "El archivo no está disponible o no se ha podido leer.";

/** RFC 5987 encoding for `filename*=UTF-8''...`. */
const codificar5987 = (nombre: string): string =>
  encodeURIComponent(nombre).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Safe ASCII fallback for clients ignoring `filename*`: strips quotes, slashes, percent, and non-ASCII. */
const alternativaAscii = (nombre: string): string =>
  [...nombre].map((c) => (/^[\x20-\x7e]$/.test(c) && !'/"\\%'.includes(c) ? c : "_")).join("");

export function cabeceraDescarga(nombre: string): string {
  return `attachment; filename="${alternativaAscii(nombre)}"; filename*=UTF-8''${codificar5987(nombre)}`;
}

/** Candidate storage keys: raw DB value first, then Unicode NFC fallback for normalized mounts. */
function clavesConNfc(clave: string): string[] {
  const nfc = clave.normalize("NFC");
  return nfc !== clave ? [clave, nfc] : [clave];
}

type ResultadoLectura =
  | { estado: 200; leido: Awaited<ReturnType<PuertoAlmacenAnexos["leer"]>> }
  | { estado: 404 }
  | { estado: 502; error: unknown }
  | { estado: 503 };

async function leerDesdeAlmacen(
  almacen: PuertoAlmacenAnexos,
  claves: readonly string[],
): Promise<ResultadoLectura> {
  for (const clave of claves) {
    try {
      const leido = await almacen.leer(clave);
      return { estado: 200, leido };
    } catch (error) {
      if (error instanceof ErrorAlmacenAnexos) {
        if (error.causa === "raiz-inexistente") return { estado: 503 };
        if (error.causa === "error-lectura") return { estado: 502, error };
        continue;
      }
      throw error;
    }
  }
  return { estado: 404 };
}

/** Opaque identifier for contextual help audit events (never logs filenames or paths). */
function idOpacoAyuda(formulario: string, archivo: string): string {
  return createHash("sha256")
    .update(`${formulario}\0${archivo}`, "utf8")
    .digest("hex")
    .slice(0, 12);
}

export function registrarAnexos(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
): void {
  // SEG-060: Stream record attachment derived strictly from `tb0adjuntos.nombreadjunto`.
  app.get<{ Params: { idTipo: string; id: string; idAdjunto: string } }>(
    "/api/registros/:idTipo/:id/adjuntos/:idAdjunto",
    async (request, reply) => {
      const parsed = paramsAdjuntoRegistroSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

      const { idTipo, id, idAdjunto } = parsed.data;
      const { rows } = await sql<{
        id: number;
        nombre_local: string | null;
        nombre_almacen: string | null;
      }>`SELECT
        idadjunto::int AS id,
        nullif(btrim(nombreadjuntolocal), '') AS nombre_local,
        nullif(btrim(nombreadjunto), '') AS nombre_almacen
      FROM seguridad_legacy.tb0adjuntos
      WHERE idadjunto = ${idAdjunto}
        AND idtiporegistro = ${idTipo}
        AND idregistro = ${id}
      LIMIT 1`.execute(db);

      const fila = rows[0];
      if (!fila?.nombre_almacen) {
        return reply.code(404).send({ error: ADJUNTO_NO_ENCONTRADO });
      }

      const resultado = await leerDesdeAlmacen(almacen, clavesConNfc(fila.nombre_almacen));
      if (resultado.estado === 503) return reply.code(503).send({ error: SIN_ALMACEN });
      if (resultado.estado === 502) {
        request.log.error(
          { err: resultado.error, tipo_id: idTipo, registro_id: id, adjunto_id: idAdjunto },
          "Failed to read attachment from storage",
        );
        return reply.code(502).send({ error: FICHERO_NO_ACCESIBLE });
      }
      if (resultado.estado === 404) {
        return reply.code(404).send({ error: ADJUNTO_NO_ENCONTRADO });
      }

      // D106: Audit log with opaque IDs only; never log filenames or server paths.
      app.observability.audit({
        action: "seguridad.adjunto.download",
        outcome: "success",
        resource: { type: "adjunto", id: String(idAdjunto) },
        message: "Seguridad attachment downloaded",
        details: {
          tipo_id: idTipo,
          registro_id: id,
          adjunto_id: idAdjunto,
          bytes: resultado.leido.bytes,
        },
      });

      const nombreDescarga = fila.nombre_local ?? fila.nombre_almacen;
      return reply
        .header("content-type", "application/octet-stream")
        .header("content-disposition", cabeceraDescarga(nombreDescarga))
        .header("x-content-type-options", "nosniff")
        .header("content-length", resultado.leido.bytes)
        .send(resultado.leido.flujo);
    },
  );

  // SEG-062: Help documents of a screen, by the names its legacy forms have in `tb0herramientadocayuda`.
  app.get("/api/ayuda-documental", async (request, reply): Promise<RespuestaAyudaDocumental> => {
    const parsed = consultaAyudaDocumentalSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

    const { pantalla, tipo } = parsed.data;
    const ficha = tipo === undefined ? undefined : obtenerTipo(tipo)?.nombreFormulario;
    const formularios =
      pantalla === "registro"
        ? [ficha]
        : ["Form0RegistrosBusquedaAvanzada", ficha && `${ficha}Busqueda`];
    return { documentos: await leerDocumentosAyuda(db, formularios) };
  });

  // SEG-062: Stream contextual help document verified against `tb0herramientadocayuda`.
  app.get<{ Params: { formulario: string; archivo: string } }>(
    "/api/ayuda-documental/:formulario/:archivo",
    async (request, reply) => {
      const parsed = paramsAyudaDocumentalSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

      const { formulario, archivo } = parsed.data;
      const { rows } = await sql<{ formulario: string; archivo: string }>`
        SELECT
          btrim(nombreformulario) AS formulario,
          btrim(nombrearchivoayuda) AS archivo
        FROM seguridad_legacy.tb0herramientadocayuda
        WHERE lower(btrim(nombreformulario)) = lower(${formulario})
          AND btrim(nombrearchivoayuda) = ${archivo}
        LIMIT 1`.execute(db);

      const fila = rows[0];
      if (!fila?.archivo) {
        return reply.code(404).send({ error: AYUDA_NO_ENCONTRADA });
      }

      const idOpaco = idOpacoAyuda(fila.formulario, fila.archivo);
      const resultado = await leerDesdeAlmacen(
        almacen,
        clavesConNfc(`documentos de ayuda/${fila.archivo}`),
      );
      if (resultado.estado === 503) return reply.code(503).send({ error: SIN_ALMACEN });
      if (resultado.estado === 502) {
        request.log.error(
          { err: resultado.error, ayuda_id: idOpaco },
          "Failed to read contextual help document from storage",
        );
        return reply.code(502).send({ error: FICHERO_NO_ACCESIBLE });
      }
      if (resultado.estado === 404) {
        return reply.code(404).send({ error: AYUDA_NO_ENCONTRADA });
      }

      // D106: Audit log with opaque hash ID only; never log filenames or server paths.
      app.observability.audit({
        action: "seguridad.ayuda_documental.download",
        outcome: "success",
        resource: { type: "ayuda_documental", id: idOpaco },
        message: "Seguridad contextual help document downloaded",
        details: { bytes: resultado.leido.bytes },
      });

      return reply
        .header("content-type", "application/octet-stream")
        .header("content-disposition", cabeceraDescarga(fila.archivo))
        .header("x-content-type-options", "nosniff")
        .header("content-length", resultado.leido.bytes)
        .send(resultado.leido.flujo);
    },
  );
}
