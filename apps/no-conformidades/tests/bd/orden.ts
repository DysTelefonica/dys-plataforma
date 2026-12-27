import { type Kysely, sql, type Transaction } from "kysely";
import { expect } from "vitest";
import type { Database } from "../../src/server/db.js";

/** Lanza las escrituras con algo bloqueado, cada una cuando la anterior ya espera: se atienden en ese orden. */
export async function enOrden<T>(
  db: Kysely<Database>,
  bloquear: (trx: Transaction<Database>) => Promise<unknown>,
  escrituras: (() => Promise<T>)[],
): Promise<T[]> {
  const { lanzadas } = await db.transaction().execute(async (trx) => {
    await bloquear(trx);
    const peticiones: Promise<T>[] = [];
    for (const escritura of escrituras) {
      peticiones.push(escritura());
      await expect
        .poll(
          // Fuera de la transacción: dentro, esa vista no se actualiza.
          async () =>
            (
              await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db)
            ).rows[0]?.n,
          { timeout: 20_000 },
        )
        .toBe(peticiones.length);
    }
    return { lanzadas: Promise.all(peticiones) };
  });
  return lanzadas;
}
