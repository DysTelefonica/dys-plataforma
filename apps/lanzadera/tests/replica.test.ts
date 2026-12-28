import { spawnSync } from "node:child_process";
import { crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { migrar } from "../src/server/migrator.js";
import { registrarAplicaciones } from "../src/server/seed-datos.js";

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
    await sql<{
      n: string;
      tipo: string;
      largo: number | null;
      identidad: string;
      anulable: string;
    }>`
      SELECT column_name AS n, data_type AS tipo, character_maximum_length AS largo,
             COALESCE(identity_generation, '') AS identidad, is_nullable AS anulable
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
      const texto = (n: string, largo: number, anulable = "YES") => ({
        n,
        tipo: "character varying",
        largo,
        identidad: "",
        anulable,
      });
      expect(await columnas(bd.db, "tbaplicaciones")).toEqual([
        {
          n: "idaplicacion",
          tipo: "integer",
          largo: null,
          identidad: "BY DEFAULT",
          anulable: "NO",
        },
        texto("nombreaplicacion", 255, "NO"),
        texto("nombrecorto", 255, "NO"),
        texto("nombreejecutable", 255),
        texto("nombrearchivodatos", 255),
        texto("pass", 255),
        texto("nombrecarpeta", 255),
        texto("nombrefuncionpublicacion", 255),
        texto("nombrecarpetatemporal", 255),
        texto("tituloaplicacion", 255),
        texto("nombreiconoparaarbol", 255),
        texto("nombreicono", 255),
        texto("nombreiconolanzadera", 255),
        texto("ejecucionenoficina", 2),
        texto("nombrecarpetadocumentacion", 255),
        texto("nombredirectorioiconos", 255),
        texto("nombredirectorioayuda", 255),
        texto("nombredirectoriorecursos", 255),
        texto("urldirectorioiconoaplicacion", 255),
        texto("enpruebas", 2),
        texto("coniconoenlanzadera", 2),
        { n: "comando", tipo: "text", largo: null, identidad: "", anulable: "YES" },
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

  it(
    "tbaplicaciones exige los dos nombres y no admite repetirlos con otro id, tampoco cambiando mayúsculas",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      const insertar = (id: number, nombre: string | null, corto: string | null) =>
        sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
          VALUES (${id}, ${nombre}, ${corto})`.execute(bd.db);
      await insertar(7, "Gestión de prueba", "Prueba");
      for (const [nombre, corto, code] of [
        ["Gestión de prueba", "Otra", "23505"],
        ["GESTIÓN DE PRUEBA", "Otra", "23505"],
        ["Otra", "Prueba", "23505"],
        ["Otra", "PRUEBA", "23505"],
        [null, "Otra", "23502"],
        ["Otra", null, "23502"],
      ] as const) {
        await expect(insertar(8, nombre, corto), `${nombre} / ${corto}`).rejects.toMatchObject({
          code,
        });
      }
      await insertar(8, "Otra", "Otra");
    },
  );

  it(
    "una réplica creada con la forma anterior se vuelve a migrar y a sembrar sin error ni cambios de forma",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      // Como la creaban las versiones anteriores: nombres opcionales y sin índices únicos.
      await sql
        .raw(`DROP INDEX lanzadera_legacy.tbaplicaciones_nombreaplicacion,
        lanzadera_legacy.tbaplicaciones_nombreaplicacion1,
        lanzadera_legacy.tbaplicaciones_nombreaplicacion1_ci,
        lanzadera_legacy.tbaplicaciones_nombreaplicacion_ci`)
        .execute(bd.db);
      await sql
        .raw(`ALTER TABLE lanzadera_legacy.tbaplicaciones
        ALTER COLUMN nombreaplicacion DROP NOT NULL, ALTER COLUMN nombrecorto DROP NOT NULL`)
        .execute(bd.db);
      // Datos que la forma nueva no admitiría: si algo intentara imponerla, fallaría aquí.
      await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
        VALUES (900, 'Repetida', NULL), (901, 'Repetida', NULL)`.execute(bd.db);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      await registrarAplicaciones(bd.db);
      await registrarAplicaciones(bd.db);
      const { rows } = await sql<{ n: number }>`
        SELECT count(*)::int AS n FROM lanzadera_legacy.tbaplicaciones WHERE nombreaplicacion = 'Repetida'`.execute(
        bd.db,
      );
      expect(rows).toEqual([{ n: 2 }]);
      const indices = await sql<{ n: string }>`
        SELECT indexname AS n FROM pg_indexes
        WHERE schemaname = 'lanzadera_legacy' AND tablename = 'tbaplicaciones'`.execute(bd.db);
      expect(indices.rows).toEqual([{ n: "tbaplicaciones_primarykey" }]);
    },
  );

  it(
    "una réplica creada antes de las columnas de la ficha de aplicación arranca de nuevo, conserva sus datos y su forma",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      // Como la creaban las versiones anteriores: solo las cinco columnas que entonces usaba la web.
      await sql
        .raw(`ALTER TABLE lanzadera_legacy.tbaplicaciones
          DROP COLUMN nombreejecutable, DROP COLUMN nombrearchivodatos, DROP COLUMN pass,
          DROP COLUMN nombrecarpeta, DROP COLUMN nombrefuncionpublicacion,
          DROP COLUMN nombrecarpetatemporal, DROP COLUMN nombreiconoparaarbol,
          DROP COLUMN nombreicono, DROP COLUMN nombreiconolanzadera, DROP COLUMN ejecucionenoficina,
          DROP COLUMN nombrecarpetadocumentacion, DROP COLUMN nombredirectorioiconos,
          DROP COLUMN nombredirectorioayuda, DROP COLUMN nombredirectoriorecursos,
          DROP COLUMN urldirectorioiconoaplicacion, DROP COLUMN coniconoenlanzadera,
          DROP COLUMN comando`)
        .execute(bd.db);
      await sql`INSERT INTO lanzadera_legacy.tbaplicaciones
        (idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, enpruebas)
        VALUES (910, 'Anterior', 'Ant', 'Título anterior', 'Sí')`.execute(bd.db);
      const antes = (await columnas(bd.db, "tbaplicaciones")).map((c) => c.n);
      expect(antes).toEqual([
        "idaplicacion",
        "nombreaplicacion",
        "nombrecorto",
        "tituloaplicacion",
        "enpruebas",
      ]);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      await registrarAplicaciones(bd.db);
      expect((await columnas(bd.db, "tbaplicaciones")).map((c) => c.n)).toEqual(antes);
      const { rows } = await sql<{ nombreaplicacion: string; tituloaplicacion: string }>`
        SELECT nombreaplicacion, tituloaplicacion FROM lanzadera_legacy.tbaplicaciones
        WHERE idaplicacion = 910`.execute(bd.db);
      expect(rows).toEqual([{ nombreaplicacion: "Anterior", tituloaplicacion: "Título anterior" }]);
    },
  );

  it("es idempotente: repetirla no cambia nada de lo que ya hay", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
      VALUES (7, 'Dato previo', 'Previo')`.execute(bd.db);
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
