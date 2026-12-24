import { sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
import { CADENA_CONTRATISTAS } from "./exportar.js";

/*
 * NC-1 (#45, odd/tasks/nc1-juridicaexp.md; SANEAMIENTO corr. 97fe4cf3): `TbNoConformidades.JuridicaExp` guarda la
 * CadenaContratistas del expediente. El legacy la reescribe con `ActualizarNCsContratistas` (modules/FUNCIONES UTILES.bas
 * :5442-5467: `UPDATE TbNoConformidades SET JuridicaExp = '<cadena>' | Null WHERE IDExpediente = <id>`, Null si la cadena
 * está vacía) cuando cambia, desde `ExpedienteEntidadOperaciones.Registrar` (classes/ExpedienteEntidadOperaciones.cls
 * :90-96 y :147-150), dentro de la transacción de las empresas (ExpedienteSuministradorServicio.cls:70, :130, :213 y :265).
 *
 * La regla es la que ya calcula el buscador y el Excel (`CADENA_CONTRATISTAS`, exportar.ts): `GetCadenaJerarquica("MAIN")`
 * (classes/Expediente.cls:821-873), raíces contratistas principales, por nemotécnico y nombre, nemotécnico o nombre,
 * unidos con «|». La web no mantiene la caché `tbexpedientesconentidades` (Opción B), así que no hay valor previo con el
 * que comparar: se compara con la propia columna (`IS DISTINCT FROM`) y solo se escribe lo que cambia. El rol de la web
 * solo necesita SELECT y `UPDATE (juridicaexp)` sobre la tabla (scripts/cert/grants-web.sql).
 */

type Trx = Transaction<Database>;

/**
 * Recalcula la cadena del expediente y la escribe en sus No Conformidades (`idexpediente`) si difiere; devuelve cuántas filas
 * escribió. Va en la transacción del cambio de empresas, con la fila del expediente bloqueada por quien llama: si falla,
 * se deshace todo.
 */
export async function actualizarJuridicaExp(trx: Trx, id: number): Promise<number> {
  const { rows } = await sql`
    UPDATE noconformidades_legacy.tbnoconformidades nc
    SET juridicaexp = c.cadena
    FROM (SELECT ${CADENA_CONTRATISTAS} AS cadena
          FROM expedientes_legacy.tbexpedientes e WHERE e.idexpediente = ${id}) c
    WHERE nc.idexpediente = ${id} AND nc.juridicaexp IS DISTINCT FROM c.cadena
    RETURNING nc.idnoconformidad`.execute(trx);
  return rows.length;
}

/** Bloquea las filas de esos expedientes en orden de id (las escrituras de empresas de cada uno las bloquean primero). */
export async function bloquearExpedientes(trx: Trx, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${ids}) ORDER BY idexpediente FOR UPDATE`.execute(trx);
}

/**
 * Lo mismo para varios expedientes (renombrar una empresa cambia el texto de todos los que la tienen de contratista
 * principal). Quien llama ya los tiene bloqueados (`bloquearExpedientes`), antes que la empresa: las escrituras de
 * empresas de un expediente bloquean el expediente y luego toman la empresa por la clave ajena, y el orden contrario
 * se interbloquearía (40P01).
 */
export async function actualizarJuridicaExpDe(trx: Trx, ids: number[]): Promise<number> {
  let filas = 0;
  for (const id of [...ids].sort((a, b) => a - b)) filas += await actualizarJuridicaExp(trx, id);
  return filas;
}
