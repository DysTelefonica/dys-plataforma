import type { Kysely, Transaction } from "kysely";
import type { Database } from "./db.js";

/**
 * Runs `operacion` in a transaction that first locks the project row, so every write on a project
 * (its editions, risks, plans, annexes or publication) waits for the previous one to finish.
 * `operacion` must read what it validates through `trx`: anything read earlier may be out of date.
 */
export function conProyectoBloqueado<T>(
  db: Kysely<Database>,
  idProyecto: number,
  operacion: (trx: Transaction<Database>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await trx
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select("idproyecto")
      .where("idproyecto", "=", idProyecto)
      .forUpdate()
      .execute();
    return operacion(trx);
  });
}
