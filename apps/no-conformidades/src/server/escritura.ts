import { type Kysely, sql, type Transaction } from "kysely";
import pg from "pg";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { ESTADO_ACCION, hechosAccion } from "./ficha-comun.js";
import { PROYECTO } from "./ficha-proyecto.js";

const INTENTOS = 3;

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
      const numeroOcupado =
        error instanceof pg.DatabaseError &&
        error.code === "23505" &&
        numeraciones.includes(error.constraint ?? "");
      if (!numeroOcupado || intento === INTENTOS) throw error;
    }
  }
}

/**
 * Guarda en una NC de proyecto, también si está borrada, el estado y las fechas que le tocan; `hoy`, AAAA-MM-DD. Para
 * que dos cambios a la vez no guarden un estado atrasado, antes hay que bloquear la NC con `leerNcBloqueada`.
 */
export async function guardarEstado(
  trx: Transaction<Database>,
  idnoconformidad: number,
  hoy: string,
): Promise<void> {
  // `cerrada` es «Sí» si no queda ninguna tarea sin terminar, así que también en una NC sin tareas. Es a propósito: copia
  // al Access (FuncionesGenerales.bas:3795) y nadie la lee.
  await sql`
    UPDATE noconformidades_legacy.tbnoconformidades n
    SET estado = calculo.estado, fprevcierre = calculo.fprevcierre,
      fechacierre = calculo.fechacierre,
      cerrada = CASE WHEN EXISTS (
        SELECT 1 FROM noconformidades_legacy.tbncaccioncorrectivas a
        JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccioncorrectiva)
        WHERE a.idnoconformidad = n.idnoconformidad AND t.fechafinreal IS NULL
      ) THEN 'No' ELSE 'Sí' END
    FROM ${calculoProyecto(hoy)}
    WHERE calculo.id = n.idnoconformidad AND n.idnoconformidad = ${idnoconformidad}`.execute(trx);
}

/**
 * Guarda en una acción de proyecto el estado y las tres fechas que salen de sus tareas, como los calcula la ficha; `hoy`,
 * AAAA-MM-DD (ACProyectoOperaciones.cls:342). Va antes de `guardarEstado` y, como él, con la NC bloqueada.
 */
export async function guardarCalculoAccion(
  trx: Transaction<Database>,
  idaccioncorrectiva: number,
  hoy: string,
): Promise<void> {
  await sql`
    UPDATE noconformidades_legacy.tbncaccioncorrectivas a
    SET estado = ${ESTADO_ACCION}, fechainicialminima = h.inicio,
      fechafinprevistaultima = h.previsto, fechafinalultima = ${PROYECTO.finReal}
    FROM (SELECT ${hechosAccion(hoy)} FROM noconformidades_legacy.tbncaccionesrealizadas t
      WHERE t.idaccioncorrectiva = ${idaccioncorrectiva}) h
    WHERE a.idaccioncorrectiva = ${idaccioncorrectiva}`.execute(trx);
}
