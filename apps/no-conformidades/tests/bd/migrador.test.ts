import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd(false);
});
afterEach(async () => {
  await bd.cerrar();
});

/** Lo mismo que `pnpm db:migrate` y `pnpm db:migrate:replica`. */
function migrar(...opciones: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      ...["--conditions=development", "--import", "tsx"],
      ...[join("src", "server", "migrate.ts"), ...opciones],
    ],
    {
      cwd: join(import.meta.dirname, "..", ".."),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: bd.url },
    },
  );
  return { status, stdout, stderr };
}

/** Todas las tablas e índices de la base, con su definición, y los esquemas. */
async function contenido(): Promise<string[]> {
  const { rows } = await sql<{ x: string }>`
    SELECT 'esquema ' || nspname AS x FROM pg_namespace
    WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema'
    UNION ALL
    SELECT 'columna ' || table_schema || '.' || table_name || '.' || column_name || ' ' || data_type
    FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    UNION ALL
    SELECT 'índice ' || indexdef FROM pg_indexes WHERE schemaname <> 'pg_catalog'
    ORDER BY 1`.execute(bd.db);
  return rows.map((r) => r.x);
}
const legacy = async () => (await contenido()).filter((x) => x.includes("noconformidades_legacy"));

async function tablaAjena() {
  await sql`CREATE SCHEMA noconformidades_legacy`.execute(bd.db);
  await sql`CREATE TABLE noconformidades_legacy.tbnoconformidades (idnoconformidad integer PRIMARY KEY)`.execute(
    bd.db,
  );
}

async function marcarComun() {
  const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
  await sql
    .raw(`ALTER DATABASE "${rows[0]?.n}" SET noconformidades.base_comun = 'on'`)
    .execute(bd.db);
}

describe("sin opción", () => {
  it("en una base vacía solo crea el esquema propio, no el del Access", async () => {
    expect(migrar()).toMatchObject({
      status: 0,
      stdout: "Success: 0001_esquema\nSuccess: 0002_auditoria\n",
    });
    expect(await legacy()).toEqual([]);
    expect(await contenido()).toContain("esquema noconformidades");
  });

  it("en el PostgreSQL común deja `noconformidades_legacy` como estaba", async () => {
    await tablaAjena();
    await marcarComun();
    const antes = await legacy();
    expect(migrar().status).toBe(0);
    expect(await legacy()).toEqual(antes);
  });
});

describe("con --replica", () => {
  it("construye una base desechable, y repetirla no cambia nada", async () => {
    expect(migrar("--replica")).toMatchObject({
      status: 0,
      stdout:
        "Success: 0001_noconformidades_legacy\nSuccess: 0001_esquema\nSuccess: 0002_auditoria\n",
    });
    const antes = await contenido();
    expect(migrar("--replica")).toMatchObject({ status: 0, stdout: "" });
    expect(migrar()).toMatchObject({ status: 0, stdout: "" });
    expect(await contenido()).toEqual(antes);
  });

  it.each([
    ["la marca de base común", marcarComun, "marca de base común"],
    ["tablas que no creó la réplica", tablaAjena, "tablas que la réplica no ha creado"],
  ])("se niega en una base con %s, sin tocar nada", async (_caso, preparar, motivo) => {
    await preparar();
    const antes = await contenido();
    const { status, stdout, stderr } = migrar("--replica");
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toContain(motivo);
    expect(await contenido()).toEqual(antes);
  });

  it("la marca también frena una réplica ya creada", async () => {
    expect(migrar("--replica").status).toBe(0);
    await marcarComun();
    const { status, stderr } = migrar("--replica");
    expect(status).toBe(1);
    expect(stderr).toContain("marca de base común");
  });
});
