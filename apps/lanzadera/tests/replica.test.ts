import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { fichaAplicacion, listaAplicaciones } from "../src/server/aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import { createDb, type Database } from "../src/server/db.js";
import { migrar } from "../src/server/migrator.js";
import { sembrar } from "../src/server/seed-datos.js";
import { CREDENCIALES } from "./helpers.js";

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

/** Como `migrarProceso`, pero sin esperar: permite lanzar dos arranques a la vez. */
function migrarProcesoAsync(
  url: string,
  variables: Record<string, string | undefined> = {},
  timeout?: number,
) {
  return new Promise<{ status: number | null; stderr: string }>((resolver) => {
    const hijo = spawn(process.execPath, ["--import", "tsx", "src/server/migrate.ts"], {
      env: { ...process.env, DATABASE_URL: url, MIGRAR_REPLICA: undefined, ...variables },
      timeout,
    });
    let stderr = "";
    hijo.stderr.on("data", (d) => {
      stderr += d;
    });
    hijo.on("close", (status) => resolver({ status, stderr }));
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

const catalogo = async (db: Kysely<Database>) =>
  (
    await sql<
      Record<string, unknown>
    >`SELECT * FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`.execute(db)
  ).rows;
/** Quita las filas que pone la réplica nueva: así queda como la dejaban las versiones anteriores. */
const vaciarCatalogo = (db: Kysely<Database>) =>
  sql`DELETE FROM lanzadera_legacy.tbaplicaciones`.execute(db);

const REGISTRADA = sql`SELECT count(*)::int AS n FROM lanzadera.replica_legacy WHERE nombre = 'lanzadera_legacy'`;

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
      await vaciarCatalogo(bd.db);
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
      await sembrar(bd.db, CREDENCIALES);
      await sembrar(bd.db, CREDENCIALES);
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

  describe("una réplica creada con las cinco columnas anteriores de tbaplicaciones", () => {
    /** Las columnas que añaden las versiones nuevas, todas opcionales. */
    const AÑADIDAS = [
      "nombreejecutable",
      "nombrearchivodatos",
      "pass",
      "nombrecarpeta",
      "nombrefuncionpublicacion",
      "nombrecarpetatemporal",
      "nombreiconoparaarbol",
      "nombreicono",
      "nombreiconolanzadera",
      "ejecucionenoficina",
      "nombrecarpetadocumentacion",
      "nombredirectorioiconos",
      "nombredirectorioayuda",
      "nombredirectoriorecursos",
      "urldirectorioiconoaplicacion",
      "coniconoenlanzadera",
      "comando",
    ];
    const ANTIGUAS = [
      "idaplicacion",
      "nombreaplicacion",
      "nombrecorto",
      "tituloaplicacion",
      "enpruebas",
    ];
    const nombres = async (db: Kysely<Database>) =>
      (await columnas(db, "tbaplicaciones")).map((c) => c.n);
    const filas = async (db: Kysely<Database>) =>
      (
        await sql`SELECT idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, enpruebas
          FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`.execute(db)
      ).rows;

    /** Una réplica como la creaban las versiones anteriores, con filas, y lo que había antes de volver a arrancar. */
    async function antigua() {
      const bd = await baseNueva(false);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      await vaciarCatalogo(bd.db);
      await sql
        .raw(
          `ALTER TABLE lanzadera_legacy.tbaplicaciones ${AÑADIDAS.map((c) => `DROP COLUMN ${c}`).join(", ")}`,
        )
        .execute(bd.db);
      await sql`INSERT INTO lanzadera_legacy.tbaplicaciones
        (idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, enpruebas)
        VALUES (910, 'Anterior', 'Ant', 'Título anterior', 'Sí'),
               (911, 'Sin título', 'Sin', NULL, NULL)`.execute(bd.db);
      expect(await nombres(bd.db)).toEqual(ANTIGUAS);
      return bd;
    }

    it(
      "con MIGRAR_REPLICA=1 gana las columnas que faltan, vacías y sin defectos, y no toca ninguna fila",
      LIMITE,
      async () => {
        const bd = await antigua();
        const antes = await filas(bd.db);
        expect(antes).toHaveLength(2);
        const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
        expect(r.stderr).toBe("");
        expect(r.status).toBe(0);
        expect(await filas(bd.db)).toEqual(antes);
        // Mismas columnas, tipos y obligatoriedad que una réplica nueva, sin valor por defecto.
        const nueva = await baseNueva(false);
        expect(migrarProceso(nueva.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
        const ordenadas = (c: Awaited<ReturnType<typeof columnas>>) =>
          [...c].sort((a, b) => a.n.localeCompare(b.n));
        expect(ordenadas(await columnas(bd.db, "tbaplicaciones"))).toEqual(
          ordenadas(await columnas(nueva.db, "tbaplicaciones")),
        );
        const { rows } = await sql<{ n: string; defecto: string | null }>`
        SELECT column_name AS n, column_default AS defecto FROM information_schema.columns
        WHERE table_schema = 'lanzadera_legacy' AND table_name = 'tbaplicaciones'
          AND column_name IN (${sql.join(AÑADIDAS)})`.execute(bd.db);
        expect(rows).toHaveLength(AÑADIDAS.length);
        expect(rows.every((c) => c.defecto === null)).toBe(true);
        const vacias = await sql<Record<string, unknown>>`
        SELECT ${sql.join(AÑADIDAS.map((c) => sql.ref(c)))} FROM lanzadera_legacy.tbaplicaciones`.execute(
          bd.db,
        );
        expect(vacias.rows).toHaveLength(2);
        for (const fila of vacias.rows) {
          expect(Object.values(fila).every((v) => v === null)).toBe(true);
        }
        // Sin restricciones nuevas ni índices nuevos: solo la clave primaria y los índices que ya había.
        const restricciones = await sql<{ n: string }>`
        SELECT conname AS n FROM pg_constraint
        WHERE conrelid = 'lanzadera_legacy.tbaplicaciones'::regclass ORDER BY 1`.execute(bd.db);
        expect(restricciones.rows).toEqual([{ n: "tbaplicaciones_primarykey" }]);
      },
    );

    it(
      "la lista y la ficha de la aplicación funcionan con ella, con lo nuevo sin valor (la pantalla lo enseña como «Sin datos»)",
      LIMITE,
      async () => {
        const bd = await antigua();
        expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
        const lista = await listaAplicaciones(bd.db);
        expect(lista.map((a) => a.id)).toEqual([910, 911]);
        expect(lista[1]).toEqual({
          id: 911,
          nombre: "Sin título",
          nombreCorto: "Sin",
          titulo: null,
        });
        const ficha = await fichaAplicacion(bd.db, 910);
        expect(ficha).toMatchObject({ id: 910, titulo: "Título anterior", enPruebas: true });
        expect(ficha).toMatchObject({ comando: null, enOficina: null, conIconoEnLanzadera: null });
        await sembrar(bd.db, CREDENCIALES);
      },
    );

    it(
      "los permisos de config/permisos-rol.sql se aplican y dejan leer todo menos pass",
      LIMITE,
      async () => {
        const bd = await antigua();
        expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
        const rol = `replica_${randomBytes(5).toString("hex")}`;
        const clave = randomBytes(8).toString("hex");
        const grants = readFileSync(new URL("../config/permisos-rol.sql", import.meta.url), "utf8")
          .split("\n")
          .filter((l) => l.startsWith("GRANT "));
        await sql.raw(`CREATE ROLE ${rol} LOGIN PASSWORD '${clave}'`).execute(bd.db);
        const url = new URL(bd.url);
        url.username = rol;
        url.password = clave;
        const lector = createDb(url.href);
        try {
          for (const g of grants) await sql.raw(g.replaceAll("<rol>", rol)).execute(bd.db);
          const leidas = AÑADIDAS.filter((c) => c !== "pass");
          const { rows } = await sql
            .raw(
              `SELECT ${[...ANTIGUAS, ...leidas].join(", ")} FROM lanzadera_legacy.tbaplicaciones`,
            )
            .execute(lector);
          expect(rows).toHaveLength(2);
          for (const orden of [
            "SELECT pass FROM lanzadera_legacy.tbaplicaciones",
            "SELECT * FROM lanzadera_legacy.tbaplicaciones",
          ]) {
            await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(
              /permission denied/,
            );
          }
        } finally {
          await lector.destroy();
          await sql.raw(`DROP OWNED BY ${rol}`).execute(bd.db);
          await sql.raw(`DROP ROLE ${rol}`).execute(bd.db);
        }
      },
    );

    it("un segundo arranque no cambia nada", LIMITE, async () => {
      const bd = await antigua();
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      const foto = async () => ({
        columnas: (
          await sql`SELECT attnum, attname, atttypid, atttypmod, attnotnull FROM pg_attribute
            WHERE attrelid = 'lanzadera_legacy.tbaplicaciones'::regclass AND attnum > 0
              AND NOT attisdropped ORDER BY attnum`.execute(bd.db)
        ).rows,
        filas: await filas(bd.db),
        registro: (await sql`SELECT * FROM lanzadera.replica_legacy`.execute(bd.db)).rows,
      });
      const antes = await foto();
      expect(antes.columnas).toHaveLength(ANTIGUAS.length + AÑADIDAS.length);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await foto()).toEqual(antes);
    });

    it(
      "dos arranques a la vez terminan bien y la tabla queda con cada columna una vez",
      LIMITE,
      async () => {
        const bd = await antigua();
        const antes = await filas(bd.db);
        const [a, b] = await Promise.all([
          migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
          migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
        ]);
        expect(a.stderr).toBe("");
        expect(b.stderr).toBe("");
        expect([a.status, b.status]).toEqual([0, 0]);
        expect((await nombres(bd.db)).sort()).toEqual([...ANTIGUAS, ...AÑADIDAS].sort());
        expect(await filas(bd.db)).toEqual(antes);
      },
    );

    it(
      "una réplica al día no toma ningún cerrojo exclusivo: arranca con una lectura abierta sobre la tabla",
      LIMITE,
      async () => {
        const bd = await antigua();
        expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
        const antes = await nombres(bd.db);
        // Una lectura sin terminar retiene la tabla: un ALTER esperaría a que acabase.
        const resultado = await bd.db.transaction().execute(async (trx) => {
          await sql`SELECT count(*) FROM lanzadera_legacy.tbaplicaciones`.execute(trx);
          return migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }, 25_000);
        });
        expect(resultado.stderr).toBe("");
        expect(resultado.status).toBe(0);
        expect(await nombres(bd.db)).toEqual(antes);
      },
    );

    it("sin MIGRAR_REPLICA no se ejecuta ningún DDL", LIMITE, async () => {
      const bd = await antigua();
      expect(migrarProceso(bd.url).status).toBe(0);
      expect(await nombres(bd.db)).toEqual(ANTIGUAS);
    });

    it("la marca de base común lo impide y no se añade nada", LIMITE, async () => {
      const bd = await antigua();
      const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
      await sql
        .raw(`ALTER DATABASE "${rows[0]?.n}" SET lanzadera.base_comun = 'on'`)
        .execute(bd.db);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("lanzadera.base_comun");
      expect(await nombres(bd.db)).toEqual(ANTIGUAS);
    });

    it(
      "un esquema que la réplica no creó no se toca, ni con MIGRAR_REPLICA=1",
      LIMITE,
      async () => {
        const bd = await baseNueva(false);
        await sql.raw("CREATE SCHEMA lanzadera_legacy").execute(bd.db);
        await sql
          .raw(
            `CREATE TABLE lanzadera_legacy.tbaplicaciones (
            idaplicacion integer NOT NULL, nombreaplicacion character varying(255) NOT NULL,
            nombrecorto character varying(255) NOT NULL, tituloaplicacion character varying(255),
            enpruebas character varying(2))`,
          )
          .execute(bd.db);
        await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
        VALUES (1, 'Ajena', 'Ajena')`.execute(bd.db);
        const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain("lanzadera_legacy");
        expect(await nombres(bd.db)).toEqual(ANTIGUAS);
        expect(await filas(bd.db)).toHaveLength(1);
        expect(await esquemas(bd.db)).toEqual(["lanzadera_legacy"]);
      },
    );
  });

  it("es idempotente: repetirla no cambia nada de lo que ya hay", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    await vaciarCatalogo(bd.db);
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

describe("filas de tbaplicaciones en una base desechable", () => {
  it("una réplica nueva las trae completas y alta-admin funciona sin sembrar", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    const filas = await catalogo(bd.db);
    expect(filas.map((f) => f.idaplicacion)).toEqual(
      APLICACIONES_LEGACY.map((a) => a.idaplicacion).sort((a, b) => a - b),
    );
    expect(filas.find((f) => f.idaplicacion === 5)).toMatchObject({
      nombreaplicacion: "Gestión de Riesgos",
      nombrecorto: "Gestión de Riesgos",
      tituloaplicacion: "Gestión de Riesgos",
    });
    for (const f of filas) {
      for (const c of ["enpruebas", "ejecucionenoficina", "coniconoenlanzadera"]) {
        expect(["Sí", "No"], `${f.idaplicacion} ${c}`).toContain(f[c]);
      }
    }
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/server/alta-admin.ts"], {
      env: {
        ...process.env,
        DATABASE_URL: bd.url,
        LANZADERA_ADMIN_EMAIL: "prueba-alta@ejemplo.invalid",
        LANZADERA_ADMIN_NOMBRE: "Persona Prueba01",
        LANZADERA_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-alta`,
      },
      encoding: "utf8",
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(await catalogo(bd.db)).toEqual(filas);
  });

  it(
    "una réplica anterior con la tabla vacía las gana solo con MIGRAR_REPLICA=1 y nunca en la base común",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      const completas = await catalogo(bd.db);
      await vaciarCatalogo(bd.db);
      expect(migrarProceso(bd.url).status).toBe(0);
      expect(await catalogo(bd.db)).toEqual([]);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
      expect(completas).toHaveLength(APLICACIONES_LEGACY.length);
      expect(await catalogo(bd.db)).toEqual(completas);

      await vaciarCatalogo(bd.db);
      const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
      await sql
        .raw(`ALTER DATABASE "${rows[0]?.n}" SET lanzadera.base_comun = 'on'`)
        .execute(bd.db);
      expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(1);
      expect(await catalogo(bd.db)).toEqual([]);
    },
  );
});

describe("cola de correo de la réplica (B1)", () => {
  const COLA = "correos_legacy.tbcorreosenviados";
  const marcaDeBase = async (db: Kysely<Database>) => {
    const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(db);
    await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET lanzadera.base_comun = 'on'`).execute(db);
  };
  const esquemaCorreos = async (db: Kysely<Database>) =>
    (
      await sql<{ n: string }>`
        SELECT nspname AS n FROM pg_namespace WHERE nspname = 'correos_legacy'`.execute(db)
    ).rows.map((r) => r.n);
  const registroCorreos = async (db: Kysely<Database>) =>
    (
      await sql<{ n: string }>`
        SELECT nombre AS n FROM lanzadera.replica_legacy ORDER BY 1`.execute(db)
    ).rows.map((r) => r.n);
  /** Lo que guarda cada columna de la cola, en orden. */
  const columnasCola = async (db: Kysely<Database>) =>
    (
      await sql<{
        n: string;
        tipo: string;
        largo: number | null;
        identidad: string;
        anulable: string;
        defecto: string | null;
      }>`
        SELECT column_name AS n, data_type AS tipo, character_maximum_length AS largo,
               COALESCE(identity_generation, '') AS identidad, is_nullable AS anulable,
               column_default AS defecto
        FROM information_schema.columns
        WHERE table_schema = 'correos_legacy' AND table_name = 'tbcorreosenviados'
        ORDER BY ordinal_position`.execute(db)
    ).rows;
  /** Como la dejaban las versiones anteriores: la réplica de lanzadera_legacy y nada de correos. */
  async function sinCola() {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url, { MIGRAR_REPLICA: "1" }).status).toBe(0);
    await vaciarCatalogo(bd.db);
    await sql`DROP SCHEMA IF EXISTS correos_legacy CASCADE`.execute(bd.db);
    await sql`DELETE FROM lanzadera.replica_legacy WHERE nombre = 'correos_legacy'`.execute(bd.db);
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
      VALUES (930, 'Previa', 'Prev')`.execute(bd.db);
    return bd;
  }
  const lanzadera = async (db: Kysely<Database>) =>
    (
      await sql`SELECT idaplicacion, nombreaplicacion FROM lanzadera_legacy.tbaplicaciones ORDER BY 1`.execute(
        db,
      )
    ).rows;

  it(
    "con MIGRAR_REPLICA=1 crea la cola con la forma del PostgreSQL común y la anota en su registro",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbcorreosenviados"]);
      const texto = (n: string, largo: number) => ({
        n,
        tipo: "character varying",
        largo,
        identidad: "",
        anulable: "YES",
        defecto: null,
      });
      const libre = (n: string, tipo: string) => ({
        n,
        tipo,
        largo: null,
        identidad: "",
        anulable: "YES",
        defecto: null,
      });
      expect(await columnasCola(bd.db)).toEqual([
        {
          n: "idcorreo",
          tipo: "integer",
          largo: null,
          identidad: "BY DEFAULT",
          anulable: "NO",
          defecto: null,
        },
        libre("urladjunto", "text"),
        texto("aplicacion", 255),
        texto("originador", 50),
        libre("destinatarios", "text"),
        libre("destinatariosconcopia", "text"),
        libre("destinatariosconcopiaoculta", "text"),
        texto("asunto", 255),
        libre("cuerpo", "text"),
        libre("fechaenvio", "timestamp without time zone"),
        libre("observaciones", "text"),
        texto("ndpd", 50),
        texto("npedido", 50),
        texto("nfactura", 50),
        libre("fechagrabacion", "timestamp without time zone"),
        { ...libre("cuerpohtml", "smallint"), anulable: "NO", defecto: "0" },
        libre("idedicion", "integer"),
      ]);
      const restricciones = await sql<{ n: string; def: string }>`
        SELECT conname AS n, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = 'correos_legacy.tbcorreosenviados'::regclass ORDER BY 1`.execute(bd.db);
      expect(restricciones.rows).toEqual([
        {
          n: "tbcorreosenviados_cuerpohtml_ck",
          def: "CHECK ((cuerpohtml = ANY (ARRAY[0, '-1'::integer])))",
        },
        { n: "tbcorreosenviados_pkey", def: "PRIMARY KEY (idcorreo)" },
      ]);
      const indices = await sql<{ n: string }>`
        SELECT indexname AS n FROM pg_indexes
        WHERE schemaname = 'correos_legacy' AND tablename = 'tbcorreosenviados' ORDER BY 1`.execute(
        bd.db,
      );
      expect(indices.rows.map((i) => i.n)).toEqual([
        "tbcorreosenviados_idcorreo",
        "tbcorreosenviados_idedicion",
        "tbcorreosenviados_pkey",
      ]);
      // La numera la base y solo admite 0 o -1 en cuerpohtml.
      await sql`INSERT INTO correos_legacy.tbcorreosenviados (aplicacion) VALUES ('A'), ('B')`.execute(
        bd.db,
      );
      const { rows } = await sql<{ idcorreo: number; cuerpohtml: number }>`
        SELECT idcorreo, cuerpohtml FROM correos_legacy.tbcorreosenviados ORDER BY 1`.execute(
        bd.db,
      );
      expect(rows.map((f) => f.cuerpohtml)).toEqual([0, 0]);
      expect(rows[1]?.idcorreo).toBe((rows[0]?.idcorreo ?? 0) + 1);
      await expect(
        sql`INSERT INTO correos_legacy.tbcorreosenviados (cuerpohtml) VALUES (1)`.execute(bd.db),
      ).rejects.toMatchObject({ code: "23514" });
      expect(await registroCorreos(bd.db)).toEqual(["correos_legacy", "lanzadera_legacy"]);
    },
  );

  it("sin MIGRAR_REPLICA no crea la cola", LIMITE, async () => {
    const bd = await baseNueva(false);
    expect(migrarProceso(bd.url).status).toBe(0);
    expect(await esquemaCorreos(bd.db)).toEqual([]);
  });

  it(
    "la marca de base común lo impide: ni en una base nueva ni en una réplica sin cola",
    LIMITE,
    async () => {
      const nueva = await baseNueva(false);
      await marcaDeBase(nueva.db);
      const a = migrarProceso(nueva.url, { MIGRAR_REPLICA: "1" });
      expect(a.status).toBe(1);
      expect(a.stderr).toContain("lanzadera.base_comun");
      expect(await esquemaCorreos(nueva.db)).toEqual([]);

      const antigua = await sinCola();
      await marcaDeBase(antigua.db);
      const b = migrarProceso(antigua.url, { MIGRAR_REPLICA: "1" });
      expect(b.status).toBe(1);
      expect(b.stderr).toContain("lanzadera.base_comun");
      expect(await esquemaCorreos(antigua.db)).toEqual([]);
      expect(await registroCorreos(antigua.db)).toEqual(["lanzadera_legacy"]);
    },
  );

  it(
    "una réplica de la versión anterior gana la cola sin perder nada, y arrancar otra vez no cambia nada",
    LIMITE,
    async () => {
      const bd = await sinCola();
      const antes = await lanzadera(bd.db);
      expect(antes).toHaveLength(1);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await lanzadera(bd.db)).toEqual(antes);
      expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbcorreosenviados"]);
      expect(await registroCorreos(bd.db)).toEqual(["correos_legacy", "lanzadera_legacy"]);
      // Con una fila ya en la cola, repetir el arranque la deja como está y no reinicia la numeración.
      await sql`INSERT INTO correos_legacy.tbcorreosenviados (aplicacion, asunto) VALUES ('Previa', 'Uno')`.execute(
        bd.db,
      );
      const foto = async () => ({
        cola: (await sql`SELECT * FROM correos_legacy.tbcorreosenviados`.execute(bd.db)).rows,
        columnas: await columnasCola(bd.db),
        registro: (await sql`SELECT * FROM lanzadera.replica_legacy ORDER BY nombre`.execute(bd.db))
          .rows,
      });
      const antesDeRepetir = await foto();
      const otra = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(otra.stderr).toBe("");
      expect(otra.status).toBe(0);
      expect(await foto()).toEqual(antesDeRepetir);
      await sql`INSERT INTO correos_legacy.tbcorreosenviados (aplicacion, asunto) VALUES ('Previa', 'Dos')`.execute(
        bd.db,
      );
      const { rows } = await sql<{ n: number }>`
        SELECT count(*)::int AS n FROM correos_legacy.tbcorreosenviados`.execute(bd.db);
      expect(rows).toEqual([{ n: 2 }]);
    },
  );

  it(
    "dos arranques a la vez sobre una réplica sin cola terminan bien y la crean una vez",
    LIMITE,
    async () => {
      const bd = await sinCola();
      const [a, b] = await Promise.all([
        migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
        migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
      ]);
      expect(a.stderr).toBe("");
      expect(b.stderr).toBe("");
      expect([a.status, b.status]).toEqual([0, 0]);
      expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbcorreosenviados"]);
      expect(await columnasCola(bd.db)).toHaveLength(17);
      expect(await registroCorreos(bd.db)).toEqual(["correos_legacy", "lanzadera_legacy"]);
    },
  );

  it("dos arranques a la vez sobre una base nueva terminan bien", LIMITE, async () => {
    const bd = await baseNueva(false);
    const [a, b] = await Promise.all([
      migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
      migrarProcesoAsync(bd.url, { MIGRAR_REPLICA: "1" }),
    ]);
    expect(a.stderr).toBe("");
    expect(b.stderr).toBe("");
    expect([a.status, b.status]).toEqual([0, 0]);
    expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbcorreosenviados"]);
    expect(await registroCorreos(bd.db)).toEqual(["correos_legacy", "lanzadera_legacy"]);
  });

  it(
    "si la base ya tiene esa tabla de otra aplicación, no la toca ni la anota, y lo demás se crea",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      await sql.raw("CREATE SCHEMA correos_legacy").execute(bd.db);
      await sql
        .raw("CREATE TABLE correos_legacy.tbcorreosenviados (idcorreo integer, asunto text)")
        .execute(bd.db);
      await sql`INSERT INTO correos_legacy.tbcorreosenviados VALUES (1, 'De otra aplicación')`.execute(
        bd.db,
      );
      for (let i = 0; i < 2; i++) {
        const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
        expect(r.stderr).toBe("");
        expect(r.status).toBe(0);
      }
      expect((await columnasCola(bd.db)).map((c) => c.n)).toEqual(["idcorreo", "asunto"]);
      expect((await sql`SELECT * FROM ${sql.table(COLA)}`.execute(bd.db)).rows).toEqual([
        { idcorreo: 1, asunto: "De otra aplicación" },
      ]);
      expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbcorreosenviados"]);
      expect(await registroCorreos(bd.db)).toEqual(["lanzadera_legacy"]);
      expect(await tablas(bd.db, "lanzadera_legacy")).toHaveLength(3);
    },
  );

  it(
    "un esquema correos_legacy que la réplica no creó no se toca, aunque no tenga esa tabla",
    LIMITE,
    async () => {
      const bd = await baseNueva(false);
      await sql.raw("CREATE SCHEMA correos_legacy").execute(bd.db);
      await sql.raw("CREATE TABLE correos_legacy.tbotra (x integer)").execute(bd.db);
      const r = migrarProceso(bd.url, { MIGRAR_REPLICA: "1" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await tablas(bd.db, "correos_legacy")).toEqual(["tbotra"]);
      expect(await registroCorreos(bd.db)).toEqual(["lanzadera_legacy"]);
    },
  );
});
