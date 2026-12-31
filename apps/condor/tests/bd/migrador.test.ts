import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd();
});
afterEach(async () => {
  await bd.cerrar();
});

const migrar = (...opciones: string[]) => ejecutar(bd, "migrate.ts", ...opciones);

/** Every schema, column and index outside PostgreSQL's own. */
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

it("en una base vacía crea solo el esquema propio, y repetirla no cambia nada", async () => {
  const antes = await contenido();
  expect(migrar()).toMatchObject({
    status: 0,
    stdout: "Success: 0001_esquema\nSuccess: 0002_auditoria\n",
  });
  const creado = await contenido();
  expect(creado).toContain("esquema condor");
  expect(creado.filter((x) => !antes.includes(x) && !x.includes("condor"))).toEqual([]);
  expect(migrar()).toMatchObject({ status: 0, stdout: "" });
  expect(await contenido()).toEqual(creado);
});

it("deja los esquemas legacy como estaban", async () => {
  await sql`CREATE SCHEMA condor_legacy`.execute(bd.db);
  await sql`CREATE TABLE condor_legacy.tbajena (id integer PRIMARY KEY)`.execute(bd.db);
  const legacy = async () => (await contenido()).filter((x) => x.includes("_legacy"));
  const antes = await legacy();
  expect(migrar().status).toBe(0);
  expect(await legacy()).toEqual(antes);
});

it("si una migración falla, sale con 1 y no escribe la dirección de la base", async () => {
  await sql`CREATE SCHEMA condor`.execute(bd.db);
  await sql`CREATE TABLE condor.auditoria (id integer)`.execute(bd.db);
  const { status, stdout, stderr } = migrar();
  expect(status).toBe(1);
  expect(stdout + stderr).toContain("Database migration failed");
  expect(stdout + stderr).not.toContain(bd.url);
});

it.each([
  ["una dirección mal formada", "postgres://prueba:clave-inventada@127.0.0.1:puerto/x"],
  ["un servidor que no responde", "postgres://prueba:clave-inventada@127.0.0.1:1/x"],
])("con %s sale con 1 y no escribe la clave", (_caso, url) => {
  const { status, stdout, stderr } = ejecutar({ ...bd, url }, "migrate.ts");
  expect(status).toBe(1);
  expect(stdout + stderr).toContain("Database migration failed");
  expect(stdout + stderr).not.toContain("clave-inventada");
});

it("condor.auditoria admite inserciones y rechaza UPDATE, DELETE y TRUNCATE", async () => {
  expect(migrar().status).toBe(0);
  await sql`
    INSERT INTO condor.auditoria (momento, actor_id, sujeto_id, modo, metodo, ruta, correlacion)
    VALUES (now(), 7, 42, 'ver', 'GET', '/api/me', 'corr-prueba-1')`.execute(bd.db);
  for (const orden of [
    "UPDATE condor.auditoria SET ruta = '/otra'",
    "DELETE FROM condor.auditoria",
    "TRUNCATE condor.auditoria",
  ]) {
    await expect(sql.raw(orden).execute(bd.db), orden).rejects.toThrow(
      "auditoria solo admite inserciones",
    );
  }
  const { rows } = await sql<{ ruta: string }>`SELECT ruta FROM condor.auditoria`.execute(bd.db);
  expect(rows).toEqual([{ ruta: "/api/me" }]);
});

describe("con --replica", () => {
  const tablaAjena = async (esquema: string) => {
    await sql`CREATE SCHEMA ${sql.id(esquema)}`.execute(bd.db);
    await sql`CREATE TABLE ${sql.id(esquema, "tbajena")} (id integer PRIMARY KEY)`.execute(bd.db);
  };
  const marcarComun = async (v = "on") => {
    const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
    await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET condor.base_comun = '${v}'`).execute(bd.db);
  };

  it("construye una base desechable, y repetirla no cambia nada", async () => {
    expect(migrar("--replica")).toMatchObject({
      status: 0,
      stdout:
        "Success: 0001_condor_legacy\nSuccess: 0002_expedientes_legacy\nSuccess: 0003_lanzadera_legacy\nSuccess: 0004_noconformidades_legacy\nSuccess: 0005_lanzadera_permisos_legacy\nSuccess: 0006_expedientes_racs_legacy\nSuccess: 0001_esquema\nSuccess: 0002_auditoria\n",
    });
    const antes = await contenido();
    expect(migrar("--replica")).toMatchObject({ status: 0, stdout: "" });
    expect(migrar()).toMatchObject({ status: 0, stdout: "" });
    expect(await contenido()).toEqual(antes);
  });

  it("crea las 29 tablas de condor_legacy y solo las 9 externas que lee la web", async () => {
    expect(migrar("--replica").status).toBe(0);
    const { rows } = await sql<{ tabla: string }>`
      SELECT schemaname || '.' || tablename AS tabla FROM pg_tables
      WHERE schemaname LIKE '%\\_legacy' ORDER BY 1`.execute(bd.db);
    const tablas = rows.map((r) => r.tabla);
    const propias = tablas.filter((t) => t.startsWith("condor_legacy."));
    expect(propias).toHaveLength(29);
    expect(propias.filter((t) => t.startsWith("condor_legacy.zzbaja_"))).toHaveLength(11);
    expect(tablas.filter((t) => !propias.includes(t))).toEqual([
      "expedientes_legacy.tbexpedientes",
      "expedientes_legacy.tbexpedientesracs",
      "expedientes_legacy.tbexpedientesresponsables",
      "expedientes_legacy.tbexpedientessuministradores",
      "expedientes_legacy.tbracs",
      "expedientes_legacy.tbsuministradores",
      "lanzadera_legacy.tbusuariosaplicaciones",
      "lanzadera_legacy.tbusuariosaplicacionespermisos",
      "noconformidades_legacy.tbnoconformidades",
    ]);
  });

  it.each<[string, () => Promise<void>, string]>([
    ["la marca de base común", () => marcarComun(), "marca de base común"],
    ["la marca escrita de otra forma", () => marcarComun("true"), "marca de base común"],
    ...["condor", "expedientes", "lanzadera", "noconformidades"].map(
      (nombre): [string, () => Promise<void>, string] => [
        `tablas ajenas en ${nombre}_legacy`,
        () => tablaAjena(`${nombre}_legacy`),
        `${nombre}_legacy ya contiene tablas que la réplica no ha creado`,
      ],
    ),
  ])("se niega en una base con %s, sin tocar nada", async (_caso, preparar, motivo) => {
    await preparar();
    const antes = await contenido();
    const { status, stdout, stderr } = migrar("--replica");
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toContain(motivo);
    expect(await contenido()).toEqual(antes);
  });

  it("la marca con valor off no impide crearla", async () => {
    await marcarComun("off");
    expect(migrar("--replica")).toMatchObject({
      status: 0,
      stdout: expect.stringContaining("Success: 0001_condor_legacy"),
    });
  });

  it("la marca también frena una réplica ya creada", async () => {
    expect(migrar("--replica").status).toBe(0);
    await marcarComun();
    const { status, stderr } = migrar("--replica");
    expect(status).toBe(1);
    expect(stderr).toContain("marca de base común");
  });
});
