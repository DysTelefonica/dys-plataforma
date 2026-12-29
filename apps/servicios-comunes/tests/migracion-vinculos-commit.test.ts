import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

/*
 * Migración 0012: `commit` y `fecha_union` en `desarrollo.vinculos`, solo para PR. Solo añade dos columnas que admiten
 * vacío y dos comprobaciones; las filas existentes quedan intactas con las columnas nuevas vacías.
 */

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBd<Kysely<Database>>({ conectar: createDb, migrar: async () => {} }, false);
});
afterAll(async () => {
  await bd.cerrar();
});

const vinculos = async () =>
  (
    await sql<{ fila: object }>`
      SELECT to_jsonb(v) AS fila FROM desarrollo.vinculos v ORDER BY id`.execute(bd.db)
  ).rows.map((r) => r.fila);

describe("migración 0012: commit y fecha de unión en vínculos", () => {
  it("conserva todas las filas existentes y añade solo `commit` y `fecha_union` vacías", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0011_confirmaciones_pendientes")).error).toBeUndefined();
    await sql`INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, columna, creada_en, actualizada_en)
      VALUES ('alfa', 'Un título', 'Una descripción', 'Persona Prueba01', '{Persona Prueba01}', 'desarrollo', now(), now())`.execute(
      bd.db,
    );
    await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (1, 1)`.execute(bd.db);
    await sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en) VALUES
      (1, 1, 'issue', 'org-ejemplo/repo-alfa', 10, 'Persona Prueba02', now()),
      (1, 1, 'pr', 'org-ejemplo/repo-alfa', 20, 'Persona Prueba02', now())`.execute(bd.db);
    const antes = await vinculos();
    expect(antes).toHaveLength(2);
    expect(antes[0]).not.toHaveProperty("commit");

    const { error, results } = await migrator.migrateToLatest();
    expect(error).toBeUndefined();
    expect(results?.map((r) => r.migrationName)).toContain("0012_vinculos_commit");

    const despues = await vinculos();
    expect(despues).toHaveLength(2);
    expect(despues).toMatchObject(antes);
    for (const fila of despues) expect(fila).toMatchObject({ commit: null, fecha_union: null });
    expect(
      Object.keys(despues[0] as object)
        .filter((k) => !(k in (antes[0] as object)))
        .sort(),
    ).toEqual(["commit", "fecha_union"]);
  });

  it("exige que `commit` (7..40 hex minúsculas) y `fecha_union` solo existan en `tipo = 'pr'`", async () => {
    const { rows } = await sql<{ columna: string; tipo: string; nulo: string }>`
      SELECT column_name AS columna, data_type AS tipo, is_nullable AS nulo
      FROM information_schema.columns
      WHERE table_schema = 'desarrollo' AND table_name = 'vinculos'
        AND column_name IN ('commit', 'fecha_union')
      ORDER BY 1`.execute(bd.db);
    expect(rows).toEqual([
      { columna: "commit", tipo: "text", nulo: "YES" },
      { columna: "fecha_union", tipo: "timestamp with time zone", nulo: "YES" },
    ]);

    // PR válida con commit y fecha de unión.
    await expect(
      sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en, commit, fecha_union)
        VALUES (1, 1, 'pr', 'org-ejemplo/repo-alfa', 21, 'Persona Prueba02', now(), 'a1b2c3d', now())`.execute(
        bd.db,
      ),
    ).resolves.toBeDefined();

    // Issue con commit o fecha_union -> rechazado por CHECK.
    await expect(
      sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en, commit)
        VALUES (1, 1, 'issue', 'org-ejemplo/repo-alfa', 11, 'Persona Prueba02', now(), 'a1b2c3d')`.execute(
        bd.db,
      ),
    ).rejects.toThrow();
    await expect(
      sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en, fecha_union)
        VALUES (1, 1, 'issue', 'org-ejemplo/repo-alfa', 12, 'Persona Prueba02', now(), now())`.execute(
        bd.db,
      ),
    ).rejects.toThrow();

    // PR con commit inválido -> rechazado por CHECK.
    for (const malo of ["abc123", "ABCDEF1", "zzzzzzz", "a".repeat(41)]) {
      await expect(
        sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en, commit)
          VALUES (1, 1, 'pr', 'org-ejemplo/repo-alfa', 99, 'Persona Prueba02', now(), ${malo})`.execute(
          bd.db,
        ),
      ).rejects.toThrow();
    }
  });

  it("down (solo en test) quita las columnas y up las rehace, y se niega fuera de development y test", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0011_confirmaciones_pendientes")).error).toBeUndefined();
    expect((await vinculos())[0]).not.toHaveProperty("commit");
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    expect((await vinculos())[0]).toHaveProperty("commit");

    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0012_vinculos_commit.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});
