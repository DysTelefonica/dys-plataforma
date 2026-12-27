import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { ID_NO_VALIDO, NOMBRE } from "./ficha-comun.js";

/*
 * Descargar el fichero de un documento. Los de proyecto los abre cualquiera con acceso, como en el Access
 * (Form_FormNCProyectoDocumentos.cls:503 y Form_FormARProyectoDocumentos.cls:493); los de auditoría se registran dentro
 * de sus rutas, que ya exigen Calidad o administrador.
 */

export const SIN_ALMACEN = "Los documentos no están disponibles en esta instalación.";
const NO_EXISTE = "El documento no existe o ya no está.";
const SIN_FICHERO = "El fichero de este documento no está en la carpeta de anexos.";
const NO_LEIDO = "No se ha podido leer el fichero de este documento.";

/** Aquí solo se lee: escribe fichero-proyecto.ts. */
type AlmacenDocumentos = Pick<PuertoAlmacenAnexos, "leer">;

/** Sin `raiz`, no hay ficheros. */
const crearAlmacen = (raiz: string | undefined): AlmacenDocumentos | undefined =>
  raiz === undefined ? undefined : adaptadorAnexosFs(raiz);

/** Los de una NC de proyecto y sus tareas: todos juntos, en «Anexos» (DocumentoProyecto.cls:66). */
const PROYECTO = sql`SELECT coalesce(d.nombreanexo, '') AS archivo, '{}'::text[] AS carpetas
  FROM noconformidades_legacy.tbncdocumentos d`;

/** `Format(numero, "00")`. */
const dosCifras = (numero: RawBuilder<unknown>) =>
  sql`CASE WHEN length(${numero}) = 1 THEN '0' || ${numero} ELSE ${numero} END`;

/** Los documentos «d» de una auditoría «au»: los propios, los de sus NC «n» y los de sus tareas «t». */
export const DE_AUDITORIA = sql`FROM noconformidades_legacy.tbdocumentosauditorias d
  LEFT JOIN noconformidades_legacy.tbncauditoriaaccionesrealizadas t
    ON t.idaccionrealizada = d.idaccionrealizada
  LEFT JOIN noconformidades_legacy.tbncauditoriaaccioncorrectivas a USING (idaccioncorrectiva)
  LEFT JOIN noconformidades_legacy.tbnoconformidadesauditoria n
    ON n.id = coalesce(d.idnoconformidad, a.id)
  LEFT JOIN noconformidades_legacy.tbauditorias au
    ON au.idauditoria = coalesce(d.idauditoria, n.idauditoria)`;

const CARPETA_NC = sql`'NC' || ${dosCifras(sql`n.numero`)}`;
/**
 * Las carpetas de un documento de `DE_AUDITORIA`, de fuera adentro: una por auditoría y, dentro, `NCnn` y `ARnn`
 * (DocumentoAuditoria.cls:312-380). Las tareas del mismo número comparten carpeta aunque sean de otra acción, y las NC,
 * aunque sean de otro tipo. Un nombre que no se puede saber es nulo.
 */
export const CARPETAS = sql<(string | null)[]>`CASE
  WHEN d.idauditoria IS NOT NULL THEN ARRAY[${NOMBRE}]
  WHEN d.idnoconformidad IS NOT NULL THEN ARRAY[${NOMBRE}, ${CARPETA_NC}]
  ELSE ARRAY[${NOMBRE}, ${CARPETA_NC}, 'AR' || ${dosCifras(sql`t.naccion::text`)}] END`;
const AUDITORIA = sql`SELECT coalesce(d.nombreanexo, '') AS archivo, ${CARPETAS} AS carpetas
  ${DE_AUDITORIA}`;

function registrar(
  app: FastifyInstance,
  ruta: string,
  consulta: RawBuilder<unknown>,
  db: Kysely<Database> | undefined,
  almacen: AlmacenDocumentos | undefined,
): void {
  app.get(ruta, async (request, reply) => {
    if (!db || !almacen) return reply.code(503).send({ error: SIN_ALMACEN });
    const id = idSchema.safeParse((request.params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const { rows } = await sql<{ archivo: string; carpetas: (string | null)[] }>`
      ${consulta} WHERE d.iddocumento = ${id.data}`.execute(db);
    const documento = rows[0];
    if (!documento) return reply.code(404).send({ error: NO_EXISTE });
    // La carpeta y el nombre salen de la base, nunca de la petición.
    const { archivo, carpetas } = documento;
    if (carpetas.includes(null)) return reply.code(404).send({ error: SIN_FICHERO });
    let leido: Awaited<ReturnType<AlmacenDocumentos["leer"]>>;
    try {
      leido = await almacen.leer([...carpetas, archivo].join("/"));
    } catch (error) {
      if (!(error instanceof ErrorAlmacenAnexos)) throw error;
      if (error.causa === "no-existe" || error.causa === "clave-invalida") {
        return reply.code(404).send({ error: SIN_FICHERO });
      }
      request.log.error({ err: error, documento: id.data }, "Document could not be read");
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

export const registrarDocumentosProyecto = (
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string | undefined,
): void => registrar(app, "/api/nc-proyecto/documentos/:id", PROYECTO, db, crearAlmacen(raiz));

/** `rutas`: el contexto de auditorías, donde ya se ha comprobado el permiso. */
export const registrarDocumentosAuditoria = (
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string | undefined,
): void => registrar(rutas, "/api/nc-auditoria/documentos/:id", AUDITORIA, db, crearAlmacen(raiz));
