import { sql } from "kysely";
import type { EstadoNc } from "../shared/estado.js";

/** Lo que el Access recalcula de cada No Conformidad. Aquí se calcula al leer y no se guarda. */
export type CalculoNc = {
  id: number;
  estado: EstadoNc;
  /** El filtro «Abiertas»: sin borrar y con alguna tarea sin fecha de fin real. No sale del estado. */
  abierta: boolean;
  fprevcierre: Date | null;
  fechacierre: Date | null;
};

/**
 * Una fila por NC, como subconsulta `calculo`, para unirla por `id` a su tabla, filtrar, contar y paginar. `hoy` es la
 * fecha de Madrid, AAAA-MM-DD. Las citas `fichero:línea` son del código del Access. Con `sinBorrado`, el estado que tendría
 * cada una si no estuviera borrada: es el que se enseña de la original en una vinculada, que nunca se ve «Borrada» por
 * ella. A propósito, a diferencia del Access (modNCVinculada.bas:61 y 86).
 */
export const calculoProyecto = (hoy: string, sinBorrado = false) =>
  calculo(hoy, {
    sinBorrado,
    nc: "tbnoconformidades",
    acciones: "tbncaccioncorrectivas",
    tareas: "tbncaccionesrealizadas",
    clave: "idnoconformidad",
    noRequiereAccion: sql`false`,
    // Solo en proyecto: con fecha de cierre, una acción sin tareas no impide el cierre (NCProyecto.cls:508).
    cierraSinTareas: sql`fechacierre IS NOT NULL`,
  });

/** Lo mismo que `calculoProyecto`, para las NC de auditoría. */
export const calculoAuditoria = (hoy: string) =>
  calculo(hoy, {
    nc: "tbnoconformidadesauditoria",
    acciones: "tbncauditoriaaccioncorrectivas",
    tareas: "tbncauditoriaaccionesrealizadas",
    clave: "id",
    // modNCAuditoriaEstados.bas:126.
    noRequiereAccion: sql`coalesce(lower(n.requiereaccioncorrectiva) = 'no', false)`,
    cierraSinTareas: sql`false`,
  });

type Origen = {
  nc: string;
  acciones: string;
  tareas: string;
  /** El identificador de la NC, con el mismo nombre en su tabla y en la de acciones. */
  clave: string;
  noRequiereAccion: ReturnType<typeof sql>;
  cierraSinTareas: ReturnType<typeof sql>;
  sinBorrado?: boolean;
};

/**
 * El árbol de NCProyecto.cls:474 y modNCAuditoriaEstados.bas:115, en su orden. El Access lee un nulo como texto vacío y
 * no distingue mayúsculas (`Option Compare Database`). Antes del estado recalcula las dos fechas
 * (NCProyectoOperaciones.cls:1512-1524), así que el estado usa la de cierre calculada, no la guardada.
 */
function calculo(hoy: string, origen: Origen) {
  const tabla = (nombre: string) => sql.table(`noconformidades_legacy.${nombre}`);
  const clave = sql.ref(origen.clave);
  return sql<CalculoNc>`(
    SELECT id, abierta, fprevcierre, fechacierre, CASE
      ${origen.sinBorrado ? sql`` : sql`WHEN borrado <> 0 THEN 'BORRADA'`}
      WHEN norequiereaccion THEN 'Cerrada'
      WHEN NOT conacciones THEN 'REGISTRADA'
      WHEN sintareas AND ${origen.cierraSinTareas} THEN 'Cerrada'
      WHEN sintareas THEN 'ACSSINTAREAS'
      WHEN NOT coninicio THEN 'PLANIFICADA'
      WHEN vencidas THEN 'ENEJECUCIONFUERADEPLAZO'
      WHEN pendientes THEN 'ENEJECUCION'
      WHEN lower(requierecontroleficacia) IS DISTINCT FROM 'sí' THEN 'Cerrada'
      WHEN coalesce(controleficacia, '') = '' THEN 'CERRADAPTECE'
      WHEN fechacontroleficacia IS NULL AND fechaprevistacontroleficacia < ${hoy}::date
        THEN 'CERRADAPTECECADUCADA'
      WHEN fechacontroleficacia IS NULL THEN 'CERRADAPTECE'
      WHEN lower(conformecontroleficacia) = 'no' THEN 'CERRADACENOCONFORME'
      ELSE 'Cerrada' END AS estado
    FROM (
      SELECT n.${clave} AS id, n.borrado, n.requierecontroleficacia, n.controleficacia,
        n.fechacontroleficacia, n.fechaprevistacontroleficacia, n.conformecontroleficacia,
        r.norequiereaccion, h.id IS NOT NULL AS conacciones, h.sintareas, h.coninicio,
        h.vencidas, h.pendientes,
        -- constructor.bas:1924-1929 y 1989-1994.
        n.borrado = 0 AND coalesce(h.pendientes, false) AS abierta,
        -- FuncionesGenerales.bas:3622 y 3627; sin acción correctiva, la de apertura (NCAuditoria.cls:296).
        (CASE WHEN r.norequiereaccion THEN n.fechaapertura ELSE h.finprevisto END)::date AS fprevcierre,
        -- Vacía si queda alguna tarea pendiente (NCProyecto.cls:307, NCAuditoria.cls:232-240).
        (CASE WHEN r.norequiereaccion THEN n.fechaapertura
              WHEN NOT h.pendientes THEN h.finreal END)::date AS fechacierre
      FROM ${tabla(origen.nc)} n
      CROSS JOIN LATERAL (SELECT ${origen.noRequiereAccion} AS norequiereaccion) r
      -- Los hechos de NCProyecto.cls:2191 y modNCAuditoriaEstados.bas:228.
      LEFT JOIN (
        SELECT a.${clave} AS id,
          bool_or(t.idaccionrealizada IS NULL) AS sintareas,
          bool_or(t.fechainicio IS NOT NULL) AS coninicio,
          bool_or(t.idaccionrealizada IS NOT NULL AND t.fechafinreal IS NULL) AS pendientes,
          bool_or(t.fechafinreal IS NULL AND t.fechafinprevista < ${hoy}::date) AS vencidas,
          max(t.fechafinprevista) AS finprevisto,
          max(t.fechafinreal) AS finreal
        FROM ${tabla(origen.acciones)} a
        LEFT JOIN ${tabla(origen.tareas)} t USING (idaccioncorrectiva)
        GROUP BY a.${clave}
      ) h ON h.id = n.${clave}
    ) datos
  )`.as("calculo");
}
