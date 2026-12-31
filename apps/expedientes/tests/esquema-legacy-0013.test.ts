import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

const FILA = (ordinal: string) => sql`INSERT INTO expedientes_legacy.tbe2ecola
  (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
  VALUES (1, ${sql.raw(ordinal)}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`;

describe("migración 0013: secuencia del ordinal de TbE2ECola", () => {
  it("con filas previas, el DEFAULT sigue al máximo; down() lo retira y up() lo repone", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0012_alinear_replica_ensayo_2")).error).toBeUndefined();
      await FILA("7").execute(bd.db);
      expect((await migrator.migrateUp()).error).toBeUndefined();

      await FILA("DEFAULT").execute(bd.db);
      const { rows } = await sql<{ o: number }>`SELECT ordinale2e AS o
        FROM expedientes_legacy.tbe2ecola ORDER BY ordinale2e`.execute(bd.db);
      expect(rows.map((r) => r.o)).toEqual([7, 8]);

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0013_replica_ordinale2e_cola",
        status: "Success",
      });
      const defecto = await sql<{ d: string | null }>`SELECT column_default AS d
        FROM information_schema.columns WHERE table_schema = 'expedientes_legacy'
        AND table_name = 'tbe2ecola' AND column_name = 'ordinale2e'`.execute(bd.db);
      expect(defecto.rows[0]?.d).toBeNull();
      expect(
        (
          await sql`SELECT 1 FROM pg_sequences WHERE sequencename = 'tbe2ecola_ordinale2e_seq'`.execute(
            bd.db,
          )
        ).rows,
      ).toEqual([]);

      expect((await migrator.migrateUp()).error).toBeUndefined();
      await FILA("DEFAULT").execute(bd.db);
      const max = await sql<{ m: number }>`SELECT max(ordinale2e) AS m
        FROM expedientes_legacy.tbe2ecola`.execute(bd.db);
      expect(max.rows[0]?.m).toBe(9);
    } finally {
      await bd.cerrar();
    }
  });

  it("con la cola vacía, el primer ordinal es 1", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0013_replica_ordinale2e_cola")).error).toBeUndefined();
      await FILA("DEFAULT").execute(bd.db);
      const { rows } = await sql<{ o: number }>`SELECT ordinale2e AS o
        FROM expedientes_legacy.tbe2ecola`.execute(bd.db);
      expect(rows).toEqual([{ o: 1 }]);
    } finally {
      await bd.cerrar();
    }
  });
});
