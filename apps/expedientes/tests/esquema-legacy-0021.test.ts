import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0021: retira de la réplica las claves ajenas de las tres copias viejas hacia tbexpedientes. Quedan las otras 11 de la 0020, con sus nombres
 * y su NOT VALID. Los nombres de las tres retiradas están copiados a propósito de la 0020.
 */

const RETIRADAS = [
  "agedys_legacy.tbexpedientesanualidades.fk_tbexpedientesanualidades_idexpediente_tbexpedientes",
  "agedys_legacy.tbexpedientescodigocompras.fk_tbexpedientescodigocompras_idexpediente_tbexpedientes",
  "hpst_legacy.tbusuariosentidades.fk_tbusuariosentidades_idexpediente_tbexpedientes",
];

type Bd = Awaited<ReturnType<typeof crearBd>>;

const hacia = async (bd: Bd) =>
  (
    await sql<{ c: string; validada: boolean; def: string }>`
      SELECT c.conrelid::regclass::text || '.' || c.conname AS c, c.convalidated AS validada,
        pg_get_constraintdef(c.oid) AS def
      FROM pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = 'expedientes_legacy.tbexpedientes'::regclass
        AND c.conrelid::regclass::text !~ '^expedientes_legacy\\.'
      ORDER BY 1`.execute(bd.db)
  ).rows;

describe("migración 0021: retira las claves ajenas de las copias viejas", () => {
  it("sube desde la 0020: de las 14 claves quedan 11 y las tres retiradas son las de las copias", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0020_replica_fk_idexpediente")).error).toBeUndefined();
      const antes = await hacia(bd);
      expect(antes).toHaveLength(14);

      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0021_replica_retirar_fk_copias",
      ]);

      const despues = await hacia(bd);
      expect(despues).toHaveLength(11);
      expect(antes.filter((f) => !despues.some((d) => d.c === f.c)).map((f) => f.c)).toEqual(
        [...RETIRADAS].sort(),
      );
      // Las 11 que quedan no cambian: mismo nombre, definición y validación.
      expect(despues).toEqual(antes.filter((f) => !RETIRADAS.includes(f.c)));
    } finally {
      await bd.cerrar();
    }
  }, 120_000);

  it("down repone las tres con el DDL de la 0020 (anualidades NOT VALID, las otras validadas) y up las vuelve a retirar", async () => {
    const bd = await crearBd();
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0021_replica_retirar_fk_copias")).error).toBeUndefined();
      const sin = await hacia(bd);
      expect(sin).toHaveLength(11);

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.map((r) => r.migrationName)).toEqual([
        "0021_replica_retirar_fk_copias",
      ]);
      const con = await hacia(bd);
      expect(con).toHaveLength(14);
      const repuestas = con.filter((f) => !sin.some((s) => s.c === f.c));
      expect(repuestas.map((f) => f.c)).toEqual([...RETIRADAS].sort());
      for (const f of repuestas) {
        expect(f.def).toContain(
          "FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
        );
        expect(f.validada, f.c).toBe(!f.c.includes("tbexpedientesanualidades"));
      }

      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await hacia(bd)).toEqual(sin);
    } finally {
      await bd.cerrar();
    }
  }, 120_000);
});
