import { sql } from "kysely";
import { comprobar, info, type Run } from "./comprobaciones.js";

/*
 * Limpieza y comprobación final del recorrido (T6, L14 de odd/tasks/gestor-e2e.md).
 *
 * «Eliminar» (src/server/eliminar.ts) borra solo las 12 tablas del expediente, como el legacy. El Gestor E2E
 * y los avisos a E2E escriben, además, en tablas compartidas que el recorrido no puede dejar con restos:
 * una fila Manual/Pendiente en `tbe2ecola` la recogería el drainer de PostgreSQL y la enviaría a E2E.
 * Es limpieza de la prueba, no una función de la aplicación: SQL plano con parámetros, siempre con
 * `WHERE idexpediente = ANY(<ids capturados>)` (`run.creados`, que cada alta rellena al crearse).
 */

const L = "expedientes_legacy";

/**
 * Tablas propias del expediente en las que es legítimo que sigan las filas de los expedientes que el
 * recorrido conserva a propósito (la familia AM/lote/basado): las 12 de «eliminar» y `tbe2eenlaces`.
 */
const PROPIAS = [
  "tbexpedientesconentidades",
  "tbexpedientessuministradores",
  "tbexpedienteshitos",
  "tbexpedientesanualidades",
  "tbexpedientesmodificados",
  "tbexpedientesresponsables",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientes",
  "tbe2eenlaces",
];

/** Borra los restos de la ejecución por los ids capturados y lo cuenta en líneas INFO (solo ids y recuentos). */
export async function limpiarRestos(run: Run): Promise<void> {
  const { db } = run;
  const ids = [...run.creados];
  if (ids.length === 0) {
    info(run, "limpieza: la ejecución no creó ningún expediente; nada que borrar");
    return;
  }
  const lista = ids.join(",");
  // «Exportar a E2E ahora» y los avisos a E2E: la cola.
  const cola = await sql`DELETE FROM expedientes_legacy.tbe2ecola
    WHERE idexpediente = ANY(${ids}::int[])`.execute(db);
  info(run, `limpieza: tbe2ecola ${cola.numAffectedRows ?? 0} filas (idexpediente ${lista})`);
  // El último cambio de la persona apunta al expediente (a veces ya eliminado).
  const cambio = await sql`DELETE FROM expedientes_legacy.tbultimocambio
    WHERE idexpediente = ANY(${ids}::int[])`.execute(db);
  info(
    run,
    `limpieza: tbultimocambio ${cambio.numAffectedRows ?? 0} filas (idexpediente ${lista})`,
  );
  // Los enlaces de un expediente eliminado (eliminar no los toca); los de los que siguen existiendo se quedan.
  const enlaces = await sql`DELETE FROM expedientes_legacy.tbe2eenlaces e
    WHERE e.idexpediente = ANY(${ids}::int[])
      AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes x WHERE x.idexpediente = e.idexpediente)`.execute(
    db,
  );
  info(
    run,
    `limpieza: tbe2eenlaces ${enlaces.numAffectedRows ?? 0} filas de expedientes eliminados (idexpediente ${lista})`,
  );
}

/**
 * Última comprobación: ninguna tabla de `expedientes_legacy` con `idexpediente` o `idexpedientepadre` conserva
 * filas de los expedientes creados, salvo las tablas propias del expediente respecto de los que siguen existiendo.
 */
export async function comprobarSinRestos(run: Run): Promise<void> {
  const { db } = run;
  const ids = [...run.creados];
  const columnas = (
    await sql<{
      tabla: string;
      columna: string;
    }>`SELECT c.table_name AS tabla, c.column_name AS columna
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = ${L} AND c.column_name IN ('idexpediente', 'idexpedientepadre')
      ORDER BY 1, 2`.execute(db)
  ).rows;
  const restos: string[] = [];
  for (const { tabla, columna } of columnas) {
    // Solo las propias del expediente pueden conservar filas, y solo de expedientes que siguen existiendo.
    const exenta = PROPIAS.includes(tabla)
      ? sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes x WHERE x.idexpediente = t.idexpediente)`
      : sql`false`;
    const n = (
      await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM ${sql.table(`${L}.${tabla}`)} t
        WHERE ${sql.ref(`t.${columna}`)} = ANY(${ids}::int[]) AND NOT ${exenta}`.execute(db)
    ).rows[0]?.n as number;
    if (n > 0) restos.push(`${tabla}.${columna}=${n}`);
  }
  const vivos = (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${ids}::int[])`.execute(db)
  ).rows[0]?.n as number;
  comprobar(
    run,
    "restos",
    `ninguna fila de expedientes_legacy referencia a los ${ids.length} expedientes creados (${columnas.length} columnas idexpediente/idexpedientepadre revisadas); solo se conservan, en las tablas propias del expediente y tbe2eenlaces, las de los ${vivos} que siguen existiendo`,
    restos.length === 0,
    `quedan filas: ${restos.join(", ")}`,
  );
}
