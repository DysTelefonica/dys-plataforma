import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";

/*
 * Descargar el fichero de un documento de una NC de proyecto o de una de sus tareas. Lo abre cualquiera con acceso, como
 * en el Access (Form_FormNCProyectoDocumentos.cls:503 y Form_FormARProyectoDocumentos.cls:493).
 */

const RUTA = "/api/nc-proyecto/documentos/:id";
const SIN_ALMACEN = "Los documentos no están disponibles en esta instalación.";
const NO_EXISTE = "El documento no existe o ya no está.";
const SIN_FICHERO = "El fichero de este documento no está en la carpeta de anexos.";
const NO_LEIDO = "No se ha podido leer el fichero de este documento.";

/** La carpeta se usa en solo lectura: aquí no llega nada que escriba en ella. */
export type AlmacenDocumentos = Pick<PuertoAlmacenAnexos, "leer">;

/** `raiz`: la carpeta «Anexos» del Access (Entorno.cls:1054). Sin ella, no hay ficheros. */
export const crearAlmacen = (raiz: string | undefined): AlmacenDocumentos | undefined =>
  raiz === undefined ? undefined : adaptadorAnexosFs(raiz);

export function registrarDocumentos(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  almacen: AlmacenDocumentos | undefined,
): void {
  app.get(RUTA, async (request, reply) => {
    if (!db || !almacen) return reply.code(503).send({ error: SIN_ALMACEN });
    const id = idSchema.safeParse((request.params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: "Identificador no válido." });
    const { rows } = await sql<{ archivo: string }>`
      SELECT coalesce(nombreanexo, '') AS archivo FROM noconformidades_legacy.tbncdocumentos
      WHERE iddocumento = ${id.data}`.execute(db);
    const documento = rows[0];
    if (!documento) return reply.code(404).send({ error: NO_EXISTE });
    // El nombre sale de la base, nunca de la petición (DocumentoProyecto.cls:66).
    const { archivo } = documento;
    let leido: Awaited<ReturnType<AlmacenDocumentos["leer"]>>;
    try {
      leido = await almacen.leer(archivo);
    } catch (error) {
      if (!(error instanceof ErrorAlmacenAnexos)) throw error;
      if (error.causa === "no-existe" || error.causa === "clave-invalida") {
        return reply.code(404).send({ error: SIN_FICHERO });
      }
      request.log.error({ err: error, documento: id.data }, "Project document could not be read");
      return error.causa === "raiz-inexistente"
        ? reply.code(503).send({ error: SIN_ALMACEN })
        : reply.code(502).send({ error: NO_LEIDO });
    }
    return (
      reply
        // Siempre se descarga: nunca se abre dentro de la aplicación.
        .header("Content-Type", "application/octet-stream")
        .header(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(archivo)}`,
        )
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Length", leido.bytes)
        .send(leido.flujo)
    );
  });
}
