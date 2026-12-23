import { spawnSync } from "node:child_process";
import { crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { migrar } from "../src/server/migrator.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 60_000 };

const cierres: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cerrar of cierres.splice(0)) await cerrar();
});

/** Base desechable propia; `migrada` aplica solo la cadena web (nunca la réplica). */
async function baseNueva(migrada: boolean) {
  const bd = await crearBd(
    {
      conectar: createDb,
      migrar: async (db) => {
        const { error } = await migrar(db, { replica: false });
        if (error) throw error;
      },
    },
    migrada,
  );
  cierres.push(bd.cerrar);
  return bd;
}

function migrarProceso(url: string, variables: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/server/migrate.ts"], {
    env: { ...process.env, DATABASE_URL: url, MIGRAR_REPLICA: undefined, ...variables },
    encoding: "utf8",
  });
}

async function tablas(db: Kysely<Database>, esquema: string): Promise<string[]> {
  const { rows } = await sql<{ n: string }>`
    SELECT tablename AS n FROM pg_tables WHERE schemaname = ${esquema} ORDER BY 1`.execute(db);
  return rows.map((r) => r.n);
}

async function esquemas(db: Kysely<Database>): Promise<string[]> {
  const { rows } = await sql<{ n: string }>`
    SELECT nspname AS n FROM pg_namespace WHERE nspname IN ('lanzadera', 'lanzadera_legacy') ORDER BY 1`.execute(
    db,
  );
  return rows.map((r) => r.n);
}

const columnas = async (db: Kysely<Database>, tabla: string) =>
  (
    await sql<{ n: string; tipo: string; largo: number | null; identidad: string }>`
      SELECT column_name AS n, data_type AS tipo, character_maximum_length AS largo,
             COALESCE(identity_generation, '') AS identidad
      FROM information_schema.columns
      WHERE table_schema = 'lanzadera_legacy' AND table_name = ${tabla}
      ORDER BY ordinal_position`.execute(db)
  ).rows;

const REGISTRADA = sql`SELECT count(*)::int AS n FROM lanzadera.replica_legacy`;

describe("réplica de lanzadera_legacy (S1)", () => {
  it.each([
    ["sin definir", undefined],
    ["a 0", "0"],
    ["a true", "true"],
  ])(
    "con MIGRAR_REPLICA %s migra la web y no crea nada en lanzadera_legacy",
    LIMITE,
    async (_c, valor) => {
      const bd = await baseNueva(false);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: valor });
      expect(r.status).toBe(0);
      expect(await esquemas(bd.db)).toEqual(["lanzadera"]);
    },
  );

  it(
    "con MIGRAR_REPLICA=1 crea las tres tablas con la forma pedida y deja su registro",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await tablas(bd.db, "lanzadera_legacy")).toEqual([
        "tbaplicaciones",
        "tbusuariosaplicaciones",
        "tbusuariosaplicacionespermisos",
      ]);
      expect(await columnas(bd.db, "tbaplicaciones")).toEqual([
        { n: "idaplicacion", tipo: "integer", largo: null, identidad: "BY DEFAULT" },
        { n: "nombreaplicacion", tipo: "character varying", largo: 255, identidad: "" },
        { n: "nombrecorto", tipo: "character varying", largo: 255, identidad: "" },
        { n: "tituloaplicacion", tipo: "character varying", largo: 255, identidad: "" },
        { n: "enpruebas", tipo: "character varying", largo: 2, identidad: "" },
      ]);
      const usuarios = await columnas(bd.db, "tbusuariosaplicaciones");
      expect(usuarios).toHaveLength(26);
      expect(usuarios.find((c) => c.n === "id")).toMatchObject({ identidad: "BY DEFAULT" });
      expect(usuarios.map((c) => c.n)).toEqual(
        expect.arrayContaining(["password", "passincialplana"]),
      );
      expect(await columnas(bd.db, "tbusuariosaplicacionespermisos")).toHaveLength(9);
      const restricciones = await sql<{ n: string }>`
      SELECT conname AS n FROM pg_constraint
      WHERE connamespace = 'lanzadera_legacy'::regnamespace ORDER BY 1`.execute(bd.db);
      expect(restricciones.rows.map((x) => x.n)).toEqual(
        expect.arrayContaining([
          "tbaplicaciones_primarykey",
          "tbusuariosaplicaciones_primarykey",
          "tbusuariosaplicaciones_activado_ck",
          "tbusuariosaplicacionespermisos_primarykey",
          "fk_{cc570485-919b-4483-817f-22cc7ed23d6e}",
          "fk_{d37b534e-7186-4341-95de-c52bb833445f}",
        ]),
      );
      expect((await REGISTRADA.execute(bd.db)).rows[0]).toEqual({ n: 1 });
    },
  );

  it("es idempotente: repetirla no cambia nada de lo que ya hay", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion)
      VALUES (7, 'Dato previo')`.execute(bd.db);
    const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const { rows } = await sql<{ nombreaplicacion: string }>`
      SELECT nombreaplicacion FROM lanzadera_legacy.tbaplicaciones`.execute(bd.db);
    expect(rows).toEqual([{ nombreaplicacion: "Dato previo" }]);
    expect((await REGISTRADA.execute(bd.db)).rows[0]).toEqual({ n: 1 });
  });

  it("se niega, sin tocar nada, si lanzadera_legacy tiene tablas que no creó", LIMITE, async () => {
    const bd = await baseNueva(false);
    await sql.raw("CREATE SCHEMA lanzadera_legacy").execute(bd.db);
    await sql.raw("CREATE TABLE lanzadera_legacy.tbajena (x integer)").execute(bd.db);
    const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("lanzadera_legacy");
    expect(await esquemas(bd.db)).toEqual(["lanzadera_legacy"]);
    expect(await tablas(bd.db, "lanzadera_legacy")).toEqual(["tbajena"]);
  });

  it("se niega, sin tocar nada, en una base con lanzadera.base_comun = 'on'", LIMITE, async () => {
    const bd = await baseNueva(false);
    const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
    await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET lanzadera.base_comun = 'on'`).execute(bd.db);
    const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("lanzadera.base_comun");
    expect(await esquemas(bd.db)).toEqual([]);
  });

  it("la marca de base común también frena una réplica ya creada", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
    await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET lanzadera.base_comun = 'on'`).execute(bd.db);
    const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("lanzadera.base_comun");
  });
});
