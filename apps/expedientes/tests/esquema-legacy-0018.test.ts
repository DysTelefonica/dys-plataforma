import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0018: réplica de `expedientes_legacy.tbexpedientesanexos` (odd/tasks/anexos.md L4, DDL literal de
 * SANEAMIENTO en odd/ddl/ddl-anexos.sql). Los nombres de restricciones, índices y columnas están copiados a
 * propósito del DDL, no de la migración.
 */

const T = "expedientes_legacy.tbexpedientesanexos";

const existe = async (bd: Awaited<ReturnType<typeof crearBd>>, tabla: string) =>
  (await sql<{ n: string | null }>`SELECT to_regclass(${tabla}) AS n`.execute(bd.db)).rows[0]?.n;

describe("migración 0018: réplica de tbexpedientesanexos", () => {
  it("crea la tabla con las columnas, la identidad, la clave, los índices y la clave ajena del DDL", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0017_replica_lanzadera_usuarios")).error).toBeUndefined();
      expect(await existe(bd, T)).toBeNull();
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0018_replica_tbexpedientesanexos",
      ]);

      const columnas = await sql<{ c: string; t: string; n: string }>`SELECT column_name AS c,
          data_type || coalesce('(' || character_maximum_length || ')', '') AS t, is_nullable AS n
        FROM information_schema.columns
        WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbexpedientesanexos'
        ORDER BY ordinal_position`.execute(bd.db);
      expect(columnas.rows).toEqual([
        { c: "iddocumento", t: "integer", n: "NO" },
        { c: "idexpediente", t: "integer", n: "YES" },
        { c: "nombredocumento", t: "character varying(255)", n: "YES" },
      ]);

      const identidad = await sql<{ i: string; g: string; s: string }>`SELECT is_identity AS i,
          identity_generation AS g, pg_get_serial_sequence(${T}, 'iddocumento') AS s
        FROM information_schema.columns
        WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbexpedientesanexos'
          AND column_name = 'iddocumento'`.execute(bd.db);
      expect(identidad.rows[0]).toEqual({
        i: "YES",
        g: "BY DEFAULT",
        s: "expedientes_legacy.tbexpedientesanexos_iddocumento_seq",
      });

      const pk = await sql<{
        n: string;
        d: string;
      }>`SELECT conname AS n, pg_get_constraintdef(oid) AS d
        FROM pg_constraint WHERE conrelid = ${T}::regclass AND contype = 'p'`.execute(bd.db);
      expect(pk.rows).toEqual([
        { n: "tbexpedientesanexos_primarykey", d: "PRIMARY KEY (iddocumento)" },
      ]);

      const indices = await sql<{ n: string; d: string }>`SELECT indexname AS n, indexdef AS d
        FROM pg_indexes WHERE schemaname = 'expedientes_legacy' AND tablename = 'tbexpedientesanexos'
          AND indexname <> 'tbexpedientesanexos_primarykey' ORDER BY 1`.execute(bd.db);
      expect(indices.rows.map((r) => r.n)).toEqual([
        "tbexpedientesanexos_iddocrequerida",
        "tbexpedientesanexos_idexpediente",
        "tbexpedientesanexos_sec",
        "tbexpedientesanexos_sec_ci",
        "tbexpedientesanexos_tbexpedientestbexpedientesdocrequeridos",
      ]);
      const unicos = indices.rows.filter((r) => r.d.includes("UNIQUE"));
      expect(unicos.map((r) => r.n)).toEqual([
        "tbexpedientesanexos_sec",
        "tbexpedientesanexos_sec_ci",
      ]);
      expect(unicos[1]?.d).toContain("lower((nombredocumento)::text)");

      const fk = await sql<{
        n: string;
        d: string;
        u: string;
        destino: string;
      }>`SELECT conname AS n,
          confdeltype::text AS d, confupdtype::text AS u, confrelid::regclass::text AS destino
        FROM pg_constraint WHERE conrelid = ${T}::regclass AND contype = 'f'`.execute(bd.db);
      expect(fk.rows).toEqual([
        {
          n: "fk_tbexpedientestbexpedientesdocrequeridos",
          d: "c",
          u: "c",
          destino: "expedientes_legacy.tbexpedientes",
        },
      ]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("el INSERT sin iddocumento lo asigna la base; los dos únicos rechazan el duplicado (también por mayúsculas) y la FK es en cascada", async () => {
    const bd = await crearBd();
    try {
      await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo)
        VALUES (98001, 'Anexos A'), (98002, 'Anexos B')`.execute(bd.db);
      const ins = (id: number, nombre: string) =>
        sql<{ iddocumento: number }>`INSERT INTO ${sql.table(T)} (idexpediente, nombredocumento)
          VALUES (${id}, ${nombre}) RETURNING iddocumento`.execute(bd.db);
      const a = (await ins(98001, "Acta.pdf")).rows[0]?.iddocumento as number;
      const b = (await ins(98001, "otro.pdf")).rows[0]?.iddocumento as number;
      expect(b).toBeGreaterThan(a);
      await expect(ins(98001, "Acta.pdf")).rejects.toMatchObject({ code: "23505" });
      await expect(ins(98001, "ACTA.PDF")).rejects.toMatchObject({ code: "23505" });
      await ins(98002, "ACTA.PDF"); // otro expediente: vale
      await expect(ins(99999, "x.pdf")).rejects.toMatchObject({ code: "23503" });
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 98001`.execute(
        bd.db,
      );
      const quedan = await sql<{
        id: number;
      }>`SELECT idexpediente AS id FROM ${sql.table(T)}`.execute(bd.db);
      expect(quedan.rows).toEqual([{ id: 98002 }]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la bajada deja la tabla fuera y la subida vuelve a dejarla", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0017_replica_lanzadera_usuarios")).error).toBeUndefined();
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect((await migrator.migrateDown()).error).toBeUndefined();
      expect(await existe(bd, T)).toBeNull();
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await existe(bd, T)).toBe(T);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
