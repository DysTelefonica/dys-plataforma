import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBd<Kysely<Database>>({ conectar: createDb, migrar: async () => {} }, false);
});
afterAll(async () => {
  await bd.cerrar();
});

const esquemas = async () =>
  (
    await sql<{ nombre: string }>`
      SELECT nspname AS nombre FROM pg_namespace
      WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema' ORDER BY 1`.execute(bd.db)
  ).rows.map((r) => r.nombre);

const tablas = async () =>
  (
    await sql<{ nombre: string }>`
      SELECT table_schema || '.' || table_name AS nombre FROM information_schema.tables
      WHERE table_schema NOT LIKE 'pg\_%' AND table_schema <> 'information_schema' ORDER BY 1`.execute(
      bd.db,
    )
  ).rows.map((r) => r.nombre);

/** El esquema de la base (0001); el tablero (0002) se comprueba en `tablero-migracion.test.ts`. */
const BASE = "0001_esquema";

describe("migraciones", () => {
  it("solo crean el esquema desarrollo y sus tablas de migraciones; otro esquema no se toca", async () => {
    await sql`CREATE SCHEMA ajeno`.execute(bd.db);
    await sql`CREATE TABLE ajeno.dato (id int)`.execute(bd.db);
    const esquemasAntes = await esquemas();
    const tablasAntes = await tablas();

    const { error, results } = await crearMigrator(bd.db).migrateTo(BASE);
    expect(error).toBeUndefined();
    expect(results?.map((r) => r.status)).toEqual(["Success"]);

    const esquemasDespues = await esquemas();
    expect(esquemasDespues.filter((e) => !esquemasAntes.includes(e))).toEqual(["desarrollo"]);
    expect(esquemasAntes.filter((e) => !esquemasDespues.includes(e))).toEqual([]);
    expect((await tablas()).filter((t) => !tablasAntes.includes(t))).toEqual([
      "desarrollo.kysely_migration",
      "desarrollo.kysely_migration_lock",
    ]);
    expect(tablasAntes.filter((t) => t.startsWith("desarrollo."))).toEqual([]);
    expect((await tablas()).filter((t) => t.startsWith("ajeno."))).toEqual(["ajeno.dato"]);
  });

  it("repetirlas no cambia nada", async () => {
    const antes = await tablas();
    const { error, results } = await crearMigrator(bd.db).migrateTo(BASE);
    expect(error).toBeUndefined();
    expect(results).toEqual([]);
    expect(await tablas()).toEqual(antes);
  });
});
