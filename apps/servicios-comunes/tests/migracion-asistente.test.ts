import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

/*
 * Migración 0010: el historial guarda qué token hizo cada movimiento. Solo añade dos columnas que admiten vacío; lo que
 * había queda igual, con esas columnas vacías.
 */

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBd<Kysely<Database>>({ conectar: createDb, migrar: async () => {} }, false);
});
afterAll(async () => {
  await bd.cerrar();
});

const filas = async () =>
  (
    await sql<{ fila: object }>`
      SELECT to_jsonb(m) AS fila FROM desarrollo.movimientos m ORDER BY id`.execute(bd.db)
  ).rows.map((r) => r.fila);

describe("migración 0010: el asistente en el historial", () => {
  it("sobre una base con datos de la versión anterior conserva todas las filas y deja las columnas nuevas vacías", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0009_editar")).error).toBeUndefined();
    await sql`INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, columna, creada_en, actualizada_en)
      VALUES ('alfa', 'Un título', 'Una descripción', 'Persona Prueba01', '{Persona Prueba01}', 'backlog', now(), now())`.execute(
      bd.db,
    );
    await sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, actor, tipo, texto) VALUES
      (1, now(), 'Persona Prueba01', NULL, 'alta', ''),
      (1, now(), 'Persona Prueba02', 'Persona Prueba03', 'comentario', 'Un comentario'),
      (1, now(), 'Persona Prueba01', NULL, 'editar', 'Título anterior: Uno')`.execute(bd.db);
    const antes = await filas();
    expect(antes).toHaveLength(3);
    expect(antes[0]).not.toHaveProperty("token_id");

    const { error, results } = await migrator.migrateToLatest();
    expect(error).toBeUndefined();
    expect(results?.map((r) => r.migrationName)).toEqual(["0010_asistente"]);

    const despues = await filas();
    expect(despues).toHaveLength(3);
    expect(despues).toMatchObject(antes);
    for (const fila of despues) expect(fila).toMatchObject({ token_id: null, token_nombre: null });
    // Y solo esas dos columnas son nuevas.
    expect(
      Object.keys(despues[0] as object)
        .filter((k) => !(k in (antes[0] as object)))
        .sort(),
    ).toEqual(["token_id", "token_nombre"]);
  });

  it("las dos columnas admiten vacío y admiten un token con su nombre", async () => {
    const { rows } = await sql<{ columna: string; tipo: string; nulo: string }>`
      SELECT column_name AS columna, data_type AS tipo, is_nullable AS nulo FROM information_schema.columns
      WHERE table_schema = 'desarrollo' AND table_name = 'movimientos' AND column_name LIKE 'token%'
      ORDER BY 1`.execute(bd.db);
    expect(rows).toEqual([
      { columna: "token_id", tipo: "integer", nulo: "YES" },
      { columna: "token_nombre", tipo: "text", nulo: "YES" },
    ]);
    await sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto, token_id, token_nombre)
      VALUES (1, now(), 'Persona Prueba01', 'comentario', 'x', 7, 'PC de casa')`.execute(bd.db);
    expect((await filas()).at(-1)).toMatchObject({ token_id: 7, token_nombre: "PC de casa" });
  });

  it("down (solo en test) quita las columnas y up las rehace, y se niega fuera de development y test", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0009_editar")).error).toBeUndefined();
    expect(await filas()).toHaveLength(4);
    expect((await filas())[0]).not.toHaveProperty("token_id");
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    expect((await filas())[0]).toHaveProperty("token_id");

    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0010_asistente.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});
