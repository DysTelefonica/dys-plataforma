import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd();
});
afterEach(async () => {
  await bd.cerrar();
});

const migrar = () => ejecutar(bd, "migrate.ts");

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
