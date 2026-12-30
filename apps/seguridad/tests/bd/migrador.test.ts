import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd(false);
});
afterEach(async () => {
  await bd.cerrar();
});

const migrar = (...opciones: string[]) => ejecutar(bd, "migrate.ts", ...opciones);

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
const legacy = async () => (await contenido()).filter((x) => x.includes("_legacy"));

async function tablaAjena(esquema = "seguridad_legacy") {
  await sql`CREATE SCHEMA ${sql.id(esquema)}`.execute(bd.db);
  await sql`CREATE TABLE ${sql.id(esquema, "tbajena")} (id integer PRIMARY KEY)`.execute(bd.db);
}

describe("sin opción", () => {
  it("en una base vacía solo crea el esquema propio, no los esquemas legacy", async () => {
    expect(migrar()).toMatchObject({
      status: 0,
      stdout: "Success: 0001_esquema\nSuccess: 0002_auditoria\n",
    });
    expect(await legacy()).toEqual([]);
    expect(await contenido()).toContain("esquema seguridad");
  });

  it("en el PostgreSQL común deja los esquemas legacy como estaban", async () => {
    await tablaAjena();
    await marcarComun(bd);
    const antes = await legacy();
    expect(migrar().status).toBe(0);
    expect(await legacy()).toEqual(antes);
  });

  it("seguridad.auditoria admite inserciones pero bloquea UPDATE, DELETE y TRUNCATE", async () => {
    expect(migrar().status).toBe(0);
    await sql`
      INSERT INTO seguridad.auditoria (momento, actor_id, sujeto_id, modo, metodo, ruta, correlacion)
      VALUES (now(), 7, 42, 'ver', 'GET', '/api/me', 'corr-prueba-1')`.execute(bd.db);

    await expect(sql`UPDATE seguridad.auditoria SET ruta = '/otra'`.execute(bd.db)).rejects.toThrow(
      "auditoria solo admite inserciones",
    );
    await expect(sql`DELETE FROM seguridad.auditoria`.execute(bd.db)).rejects.toThrow(
      "auditoria solo admite inserciones",
    );
    await expect(sql`TRUNCATE seguridad.auditoria`.execute(bd.db)).rejects.toThrow(
      "auditoria solo admite inserciones",
    );
  });
});

describe("con --replica", () => {
  it("construye una base desechable, y repetirla no cambia nada", async () => {
    expect(migrar("--replica")).toMatchObject({
      status: 0,
      stdout:
        "Success: 0001_seguridad_legacy\nSuccess: 0002_lanzadera_legacy\nSuccess: 0003_correos_legacy\nSuccess: 0001_esquema\nSuccess: 0002_auditoria\n",
    });
    const antes = await contenido();
    expect(migrar("--replica")).toMatchObject({ status: 0, stdout: "" });
    expect(migrar()).toMatchObject({ status: 0, stdout: "" });
    expect(await contenido()).toEqual(antes);
  });

  it.each<[string, () => Promise<void>, string]>([
    ["la marca de base común", () => marcarComun(bd), "marca de base común"],
    ["tablas ajenas en seguridad_legacy", tablaAjena, "tablas que la réplica no ha creado"],
    ...["lanzadera_legacy", "correos_legacy"].map(
      (esquema): [string, () => Promise<void>, string] => [
        `tablas ajenas en ${esquema}`,
        () => tablaAjena(esquema),
        `${esquema} ya contiene tablas que la réplica no ha creado`,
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

  it("la marca también frena una réplica ya creada", async () => {
    expect(migrar("--replica").status).toBe(0);
    await marcarComun(bd);
    const { status, stderr } = migrar("--replica");
    expect(status).toBe(1);
    expect(stderr).toContain("marca de base común");
  });
});
