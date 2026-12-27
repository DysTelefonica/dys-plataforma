import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
import { CARPETAS, DE_AUDITORIA } from "./documentos.js";
import { type ClaseDocumentos, COLUMNA, comparable } from "./fichero-proyecto.js";

/*
 * Dónde está el fichero de un documento de auditoría y quién más lo usa. La carpeta es la misma que al descargarlo:
 * `CARPETAS`, de documentos.ts. Las citas `fichero:línea` son del código del Access.
 */

/** La carpeta como la entiende Windows: sin distinguir mayúsculas ni los puntos y espacios del final de cada nombre. */
const carpetaComparable = (ruta: RawBuilder<unknown>) =>
  sql`lower(regexp_replace(${ruta}, '[. ]+(/|$)', '\\1', 'g'))`;

/**
 * De esos ficheros de una carpeta, con sus filas ya eliminadas, los que usa otro documento: uno de auditoría de esa misma
 * carpeta, que comparten las NC del mismo número y las tareas del mismo número; uno que lleve una ruta, que podría llegar
 * a ella, o uno de proyecto, como al eliminar uno de estos. Equivocarse así deja un fichero de más; al revés, borraría el
 * de otro.
 */
export async function leerCompartidos(
  db: Kysely<Database>,
  carpetas: string[],
  nombres: string[],
): Promise<string[]> {
  const { rows } = await sql<{ nombre: string }>`
    SELECT v.nombre FROM unnest(${nombres}::text[]) AS v (nombre)
    WHERE EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbncdocumentos d
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
    ) OR EXISTS (
      SELECT 1 ${DE_AUDITORIA}
      WHERE ${comparable(sql`d.nombreanexo`)} = ${comparable(sql`v.nombre`)}
        AND (${carpetaComparable(sql`array_to_string(${CARPETAS}, '/', '')`)}
            = ${carpetaComparable(sql`${carpetas.join("/")}::text`)}
          OR d.nombreanexo ~ '[\\\\/]')
    )`.execute(db);
  return rows.map((r) => r.nombre);
}

/** Las carpetas del documento, de fuera adentro. Un nombre que falta queda vacío, y ahí no se escribe ni se borra. */
async function leerCarpetas(trx: Transaction<Database>, id: number): Promise<string[]> {
  const { rows } = await sql<{ carpetas: (string | null)[] }>`
    SELECT ${CARPETAS} AS carpetas ${DE_AUDITORIA} WHERE d.iddocumento = ${id}`.execute(trx);
  if (!rows[0]) throw new Error("Falta el documento");
  return rows[0].carpetas.map((nombre) => nombre ?? "");
}

export const DOCUMENTOS_AUDITORIA: ClaseDocumentos = {
  tabla: "tbdocumentosauditorias",
  deQue: "Auditoría",
  // Su auditoría, siempre antes que la NC, como al darla de alta y al cambiar su tipo: nadie espera a quien le espera a
  // él, y mientras tanto no cambian ni el nombre de la auditoría ni el número de la NC, de los que sale la carpeta.
  // Sin bloquear su clave: quien guarda dos veces la NC en una transacción la vuelve a comprobar, y esperaría aquí.
  bloquear: async (trx, nc) => {
    await sql`SELECT 1 FROM noconformidades_legacy.tbauditorias WHERE idauditoria = (
      SELECT n.idauditoria FROM noconformidades_legacy.tbnoconformidadesauditoria n
      WHERE n.id = ${nc}) FOR NO KEY UPDATE`.execute(trx);
  },
  crear: async (trx, _nc, { de, id: dueno }, titulo) => {
    // DocumentoAuditoriaOperaciones.cls:62-77. Nadie da valor a `idauditoriaresultante`.
    const { rows } = await sql<{ id: number }>`
      INSERT INTO noconformidades_legacy.tbdocumentosauditorias (${sql.ref(COLUMNA[de])}, documento)
      VALUES (${dueno}, ${titulo}) RETURNING iddocumento AS id`.execute(trx);
    if (!rows[0]) throw new Error("No se ha creado el documento");
    const { id } = rows[0];
    const subcarpeta = await leerCarpetas(trx, id);
    // DocumentoAuditoria.cls:495 y 558, con el identificador en vez del ordinal: no se repite (D-59). Empieza como su
    // carpeta: `NC01_w7`, `AR01_w8`.
    return { id, nombre: `${subcarpeta.at(-1)}_w${id}`, subcarpeta };
  },
  ubicar: leerCarpetas,
  estaCompartido: async (db, nombre, carpetas) =>
    (await leerCompartidos(db, carpetas, [nombre])).length > 0,
};
