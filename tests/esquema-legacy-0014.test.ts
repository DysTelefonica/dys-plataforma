import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { sembrar } from "../src/server/seed-datos.js";
import { crearBd } from "./pg.js";

const SECUENCIA = "expedientes_legacy.tbexpedientes_ordinale2e_seq";
const siguiente = (bd: Awaited<ReturnType<typeof crearBd>>) =>
  sql<{ n: string }>`SELECT nextval(${SECUENCIA}) AS n`
    .execute(bd.db)
    .then((r) => Number(r.rows[0]?.n));

describe("migración 0014: secuencia del ordinal de miembro de TbExpedientes", () => {
  it("con ordinales previos, la secuencia sigue al máximo; down() la retira y up() la repone", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0013_replica_ordinale2e_cola")).error).toBeUndefined();
      await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, ordinale2e)
        VALUES (1, 41), (2, 7), (3, NULL)`.execute(bd.db);
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await siguiente(bd)).toBe(42);

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0014_replica_ordinale2e_expediente",
        status: "Success",
      });
      expect(
        (
          await sql`SELECT 1 FROM pg_sequences WHERE sequencename = 'tbexpedientes_ordinale2e_seq'`.execute(
            bd.db,
          )
        ).rows,
      ).toEqual([]);

      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await siguiente(bd)).toBe(42);
    } finally {
      await bd.cerrar();
    }
  });

  it("sin ordinales previos, el primer valor es 1", async () => {
    const bd = await crearBd();
    try {
      expect(await siguiente(bd)).toBe(1);
    } finally {
      await bd.cerrar();
    }
  });

  it("sembrar adelanta la secuencia por encima de los ordinales sembrados y nunca la retrasa", async () => {
    const bd = await crearBd();
    try {
      await sembrar(bd.db);
      const maximo = Number(
        (
          await sql<{
            m: number;
          }>`SELECT max(ordinale2e) AS m FROM expedientes_legacy.tbexpedientes`.execute(bd.db)
        ).rows[0]?.m,
      );
      expect(maximo).toBeGreaterThan(1000);
      expect(await siguiente(bd)).toBe(maximo + 1);
      await sql`SELECT setval(${SECUENCIA}, ${maximo + 50})`.execute(bd.db);
      await sembrar(bd.db);
      expect(await siguiente(bd)).toBe(maximo + 51);
    } finally {
      await bd.cerrar();
    }
  });

  it("si la secuencia ya existe (la creó SANEAMIENTO), up() no la toca", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0013_replica_ordinale2e_cola")).error).toBeUndefined();
      await sql.raw(`CREATE SEQUENCE ${SECUENCIA} START 103`).execute(bd.db);
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await siguiente(bd)).toBe(103);
    } finally {
      await bd.cerrar();
    }
  });
});
