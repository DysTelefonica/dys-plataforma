import { type Kysely, sql, type Transaction } from "kysely";
import pg from "pg";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { ESTADO_ACCION, hechosAccion, type Origen, tabla } from "./ficha-comun.js";
import { PROYECTO } from "./ficha-proyecto.js";

const INTENTOS = 3;

/** Lo ha rechazado una de esas restricciones únicas: ese número ya lo tiene otra fila. */
export const numeroOcupado = (error: unknown, numeraciones: readonly string[]): boolean =>
  error instanceof pg.DatabaseError &&
  error.code === "23505" &&
  numeraciones.includes(error.constraint ?? "");

/**
 * Todo lo que hace `cambio` queda escrito o no queda nada. Si otra alta se ha quedado con el mismo número (una de las
 * restricciones de `numeraciones`), se repite entera, para que lo calcule de nuevo. Cualquier otro rechazo no se arregla
 * repitiendo: por ejemplo, `tbncaccioncorrectivas_segunda` es una acción repetida.
 */
export async function enTransaccion<T>(
  db: Kysely<Database>,
  numeraciones: readonly string[],
  cambio: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await db.transaction().execute(cambio);
    } catch (error) {
      if (!numeroOcupado(error, numeraciones) || intento === INTENTOS) throw error;
    }
  }
}

/**
 * Guarda en una NC, también si está borrada, el estado y las fechas que le tocan; `hoy`, AAAA-MM-DD. De serie, una de
 * proyecto. Para que dos cambios a la vez no guarden un estado atrasado, antes hay que bloquear la NC con
 * `leerNcBloqueada` o, si es de auditoría, `leerNcAuditoriaBloqueada`.
 */
export async function guardarEstado(
  trx: Transaction<Database>,
  id: number,
  hoy: string,
  { nc, acciones, tareas, clave }: Origen = PROYECTO,
  calculo = calculoProyecto,
): Promise<void> {
  // `cerrada` es «Sí» si no queda ninguna tarea sin terminar, así que también en una NC sin tareas. Es a propósito: copia
  // al Access (FuncionesGenerales.bas:3795) y nadie la lee.
  await sql`
    UPDATE ${tabla(nc)} n
    SET estado = calculo.estado, fprevcierre = calculo.fprevcierre,
      fechacierre = calculo.fechacierre,
      cerrada = CASE WHEN EXISTS (
        SELECT 1 FROM ${tabla(acciones)} a
        JOIN ${tabla(tareas)} t USING (idaccioncorrectiva)
        WHERE ${sql.ref(`a.${clave}`)} = ${sql.ref(`n.${clave}`)} AND t.fechafinreal IS NULL
      ) THEN 'No' ELSE 'Sí' END
    FROM ${calculo(hoy)}
    WHERE calculo.id = ${sql.ref(`n.${clave}`)} AND ${sql.ref(`n.${clave}`)} = ${id}`.execute(trx);
}

/**
 * Guarda en una acción, de serie de proyecto, el estado y las tres fechas que salen de sus tareas, como los calcula la
 * ficha; `hoy`, AAAA-MM-DD (ACProyectoOperaciones.cls:342 y ACAuditoriaOperaciones.cls:302). Va antes de `guardarEstado`
 * y, como él, con la NC bloqueada.
 */
export async function guardarCalculoAccion(
  trx: Transaction<Database>,
  idaccioncorrectiva: number,
  hoy: string,
  { acciones, tareas, finReal }: Origen = PROYECTO,
): Promise<void> {
  await sql`
    UPDATE ${tabla(acciones)} a
    SET estado = ${ESTADO_ACCION}, fechainicialminima = h.inicio,
      fechafinprevistaultima = h.previsto, fechafinalultima = ${finReal}
    FROM (SELECT ${hechosAccion(hoy)} FROM ${tabla(tareas)} t
      WHERE t.idaccioncorrectiva = ${idaccioncorrectiva}) h
    WHERE a.idaccioncorrectiva = ${idaccioncorrectiva}`.execute(trx);
}
