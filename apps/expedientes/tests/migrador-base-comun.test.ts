import { spawnSync } from "node:child_process";
import { sql } from "kysely";
import { NO_MIGRATIONS } from "kysely/migration";
import { describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { crearMigratorReplica, crearMigratorWeb } from "../src/server/migrator.js";
import { type BdTemporal, crearBd } from "./pg.js";

const MIGRACIONES_WEB = [
  "0003_acceso_provisional",
  "0004_suplantaciones",
  "0005_suplantacion_revocada",
  "0006_catalogo_funciones",
  "0009_mapeo_lanzadera",
  "0022_catalogo_respuestas_anteriores",
];

/** Todo lo que cuelga de `expedientes_legacy`: relaciones, restricciones e índices. */
async function huella(bd: BdTemporal): Promise<string[]> {
  const r = await sql<{ x: string }>`
    SELECT 'rel ' || c.relname || ' ' || c.relkind::text AS x FROM pg_class c
      JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'expedientes_legacy'
    UNION ALL
    SELECT 'con ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint
      WHERE connamespace = 'expedientes_legacy'::regnamespace
    UNION ALL
    SELECT 'idx ' || indexdef FROM pg_indexes WHERE schemaname = 'expedientes_legacy'
    ORDER BY 1`.execute(bd.db);
  return r.rows.map((f) => f.x);
}

/** Simula el PostgreSQL común: `expedientes_legacy` con una tabla que no ha creado la web. */
async function baseComun(): Promise<BdTemporal> {
  const bd = await crearBd(false);
  await sql`CREATE SCHEMA expedientes_legacy`.execute(bd.db);
  await sql`CREATE TABLE expedientes_legacy.tbexpedientes (idexpediente integer PRIMARY KEY, expediente varchar(50))`.execute(
    bd.db,
  );
  await sql`CREATE INDEX ix_ajeno ON expedientes_legacy.tbexpedientes (expediente)`.execute(bd.db);
  return bd;
}

/** Simula una base migrada con la cadena única: el registro está en `public`, no en `expedientes`. */
async function baseCadenaUnica(): Promise<BdTemporal> {
  const bd = await crearBd();
  await sql`CREATE TABLE public.kysely_migration AS TABLE expedientes.kysely_migration`.execute(
    bd.db,
  );
  await sql`DROP TABLE expedientes.kysely_migration, expedientes.kysely_migration_lock`.execute(
    bd.db,
  );
  return bd;
}

const existe = async (bd: BdTemporal, nombre: string) =>
  (await sql<{ e: boolean }>`SELECT to_regclass(${nombre}) IS NOT NULL AS e`.execute(bd.db)).rows[0]
    ?.e;

describe("migraciones en el PostgreSQL común: la web nunca ejecuta DDL sobre *_legacy", () => {
  it("la cadena web solo crea objetos de `expedientes` y deja `expedientes_legacy` intacto", async () => {
    const bd = await baseComun();
    try {
      const antes = await huella(bd);
      const r = await crearMigratorWeb(bd.db).migrateToLatest();
      expect(r.error).toBeUndefined();
      expect(r.results?.map((m) => m.migrationName)).toEqual(MIGRACIONES_WEB);
      expect(await huella(bd)).toEqual(antes);
      expect(await existe(bd, "expedientes.usuarios")).toBe(true);
      // Repetirla no hace nada.
      expect((await crearMigratorWeb(bd.db).migrateToLatest()).results).toEqual([]);
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("la cadena de la réplica se niega si `expedientes_legacy` tiene tablas que no creó y no cambia nada", async () => {
    const bd = await baseComun();
    try {
      const antes = await huella(bd);
      const r = await crearMigratorReplica(bd.db).migrateToLatest();
      expect(String(r.error)).toContain(
        "El esquema expedientes_legacy ya contiene tablas que la réplica no ha creado",
      );
      expect(r.results).toBeUndefined();
      expect(await huella(bd)).toEqual(antes);
      expect(await existe(bd, "expedientes.kysely_migration")).toBe(false);
      expect(await existe(bd, "public.kysely_migration")).toBe(false);
      expect(await existe(bd, "expedientes.usuarios")).toBe(false);
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("la cadena de la réplica se niega en una base con la marca de base común", async () => {
    const bd = await crearBd(false);
    try {
      const { nombre } = (
        await sql<{ nombre: string }>`SELECT current_database() AS nombre`.execute(bd.db)
      ).rows[0] as { nombre: string };
      await sql.raw(`ALTER DATABASE ${nombre} SET expedientes.base_comun = 'on'`).execute(bd.db);
      const db = createDb(bd.url); // la marca solo la ven las sesiones nuevas
      try {
        const r = await crearMigratorReplica(db).migrateToLatest();
        expect(String(r.error)).toContain("marca de base común");
        expect(r.results).toBeUndefined();
        expect(await existe(bd, "expedientes_legacy.tbexpedientes")).toBe(false);
        expect(await existe(bd, "expedientes.kysely_migration")).toBe(false);
      } finally {
        await db.destroy();
      }
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("la cadena web no crea nada en `public` ni ejecuta DDL sobre `*_legacy`", async () => {
    const bd = await baseComun();
    try {
      await sql`CREATE SCHEMA auditoria_ddl`.execute(bd.db);
      await sql`CREATE TABLE auditoria_ddl.ddl (objeto text, orden text)`.execute(bd.db);
      await sql`CREATE FUNCTION auditoria_ddl.anotar() RETURNS event_trigger LANGUAGE plpgsql AS $$
        BEGIN
          INSERT INTO auditoria_ddl.ddl SELECT object_identity, command_tag FROM pg_event_trigger_ddl_commands();
        END $$`.execute(bd.db);
      await sql`CREATE EVENT TRIGGER anotar_ddl ON ddl_command_end EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
        bd.db,
      );
      const r = await crearMigratorWeb(bd.db).migrateToLatest();
      expect(r.error).toBeUndefined();
      const filas = (
        await sql<{ objeto: string }>`SELECT objeto FROM auditoria_ddl.ddl`.execute(bd.db)
      ).rows;
      expect(filas.length).toBeGreaterThan(0);
      const ajenas = filas.filter((f) => /_legacy/.test(f.objeto) || /^public\./.test(f.objeto));
      expect(ajenas).toEqual([]);
      expect(await existe(bd, "expedientes.kysely_migration")).toBe(true);
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("una base con el registro antiguo en `public` se reconoce con ambas cadenas y se adopta con sus marcas", async () => {
    const bd = await baseCadenaUnica();
    try {
      const antes = await huella(bd);
      const leer = (tabla: string) =>
        sql<{
          name: string;
          timestamp: string;
        }>`SELECT name, timestamp FROM ${sql.table(tabla)} ORDER BY name`
          .execute(bd.db)
          .then((r) => r.rows);
      const antiguo = await leer("public.kysely_migration");
      expect(antiguo).toHaveLength(22);

      for (const crear of [crearMigratorWeb, crearMigratorReplica]) {
        const r = await crear(bd.db).migrateToLatest();
        expect(r.error).toBeUndefined();
        expect(r.results).toEqual([]);
        expect(await leer("expedientes.kysely_migration")).toEqual(antiguo);
        expect(await leer("public.kysely_migration")).toEqual(antiguo);
      }
      expect(await huella(bd)).toEqual(antes);
      // La web no deshace migraciones de la réplica: volver a la 0009 pasa por ellas, falla y no cambia nada.
      expect((await crearMigratorWeb(bd.db).migrateTo("0009_mapeo_lanzadera")).error).toBeDefined();
      expect(await huella(bd)).toEqual(antes);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it.each([
    ["la réplica", crearMigratorReplica],
    ["la web", crearMigratorWeb],
  ])(
    "tres procesos a la vez sobre una base con el registro antiguo (%s): ninguno deshace ni rechaza",
    async (_n, crear) => {
      const bd = await baseCadenaUnica();
      const extra = [createDb(bd.url), createDb(bd.url), createDb(bd.url)];
      try {
        await sql`CREATE SCHEMA auditoria_ddl`.execute(bd.db);
        await sql`CREATE TABLE auditoria_ddl.drops (objeto text)`.execute(bd.db);
        await sql`CREATE FUNCTION auditoria_ddl.anotar() RETURNS event_trigger LANGUAGE plpgsql AS $$
        BEGIN
          INSERT INTO auditoria_ddl.drops SELECT object_identity FROM pg_event_trigger_dropped_objects();
        END $$`.execute(bd.db);
        await sql`CREATE EVENT TRIGGER anotar_drop ON sql_drop EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
          bd.db,
        );
        const antes = await huella(bd);
        const antiguo = (
          await sql<{
            name: string;
            timestamp: string;
          }>`SELECT name, timestamp FROM public.kysely_migration ORDER BY name`.execute(bd.db)
        ).rows;

        const r = await Promise.allSettled(extra.map((d) => crear(d).migrateToLatest()));
        expect(r.map((x) => x.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
        for (const x of r) {
          if (x.status !== "fulfilled") continue;
          expect(x.value.error).toBeUndefined();
          expect(x.value.results?.filter((m) => m.direction === "Down") ?? []).toEqual([]);
        }
        expect((await sql`SELECT objeto FROM auditoria_ddl.drops`.execute(bd.db)).rows).toEqual([]);
        expect(
          (
            await sql<{
              name: string;
              timestamp: string;
            }>`SELECT name, timestamp FROM expedientes.kysely_migration ORDER BY name`.execute(
              bd.db,
            )
          ).rows,
        ).toEqual(antiguo);
        expect(antiguo).toHaveLength(22);
        expect(await huella(bd)).toEqual(antes);
      } finally {
        for (const d of extra) await d.destroy();
        await bd.cerrar();
      }
    },
    60_000,
  );

  it("adopta el registro antiguo aunque el nuevo exista vacío", async () => {
    for (const crear of [crearMigratorReplica, crearMigratorWeb]) {
      const bd = await baseCadenaUnica();
      try {
        await sql`CREATE TABLE expedientes.kysely_migration (name varchar(255) NOT NULL PRIMARY KEY, timestamp varchar(255) NOT NULL)`.execute(
          bd.db,
        );
        const r = await crear(bd.db).migrateToLatest();
        expect(r.error).toBeUndefined();
        expect(r.results).toEqual([]);
        const n = (
          await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes.kysely_migration k
            JOIN public.kysely_migration p USING (name, timestamp)`.execute(bd.db)
        ).rows[0]?.n;
        expect(n).toBe(22);
      } finally {
        await bd.cerrar();
      }
    }
  }, 60_000);

  it("toda operación de la réplica está protegida en una base común", async () => {
    const bd = await baseComun();
    try {
      const antes = await huella(bd);
      const m = crearMigratorReplica(bd.db);
      for (const r of [
        await m.migrateTo("0002_expedientes_legacy"),
        await m.migrateUp(),
        await m.migrateDown(),
        await m.migrateTo(NO_MIGRATIONS),
      ]) {
        expect(String(r.error)).toContain("ya contiene tablas que la réplica no ha creado");
        expect(r.results).toBeUndefined();
      }
      expect(await huella(bd)).toEqual(antes);
      expect(await existe(bd, "expedientes.kysely_migration")).toBe(false);
      expect(await existe(bd, "public.kysely_migration")).toBe(false);
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("la marca prevalece sobre el registro de la 0002", async () => {
    const bd = await baseCadenaUnica();
    try {
      const nombre = (await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db))
        .rows[0]?.n;
      await sql.raw(`ALTER DATABASE ${nombre} SET expedientes.base_comun = 'on'`).execute(bd.db);
      const db = createDb(bd.url);
      try {
        const antes = await huella(bd);
        const r = await crearMigratorReplica(db).migrateDown();
        expect(String(r.error)).toContain("marca de base común");
        expect(r.results).toBeUndefined();
        expect(await huella(bd)).toEqual(antes);
        expect(await existe(bd, "expedientes.kysely_migration")).toBe(false);
        expect(
          (
            await sql<{
              n: number;
            }>`SELECT count(*)::int AS n FROM public.kysely_migration`.execute(bd.db)
          ).rows[0]?.n,
        ).toBe(22);
      } finally {
        await db.destroy();
      }
    } finally {
      await bd.cerrar();
    }
  }, 30_000);

  it("la réplica explica que no puede añadirse a una base migrada solo con la cadena web", async () => {
    const bd = await crearBd(false);
    try {
      expect((await crearMigratorWeb(bd.db).migrateToLatest()).error).toBeUndefined();
      const r = await crearMigratorReplica(bd.db).migrateToLatest();
      expect(String(r.error)).toContain("se migró solo con la cadena web");
      expect(r.results).toBeUndefined();
    } finally {
      await bd.cerrar();
    }
  }, 30_000);
});

describe("migrate.ts (línea de órdenes)", () => {
  const tsx = new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url).pathname.replace(
    /^\/(\w:)/,
    "$1",
  );
  const ejecutar = (url: string, args: string[], entorno: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [tsx, "src/server/migrate.ts", ...args], {
      encoding: "utf8",
      env: { ...process.env, MIGRAR_REPLICA: "", DATABASE_URL: url, ...entorno },
    });
    const nombres = [...r.stdout.matchAll(/^Success: (\S+)$/gm)].map((m) => m[1]);
    return { codigo: r.status, nombres, stderr: r.stderr };
  };

  it("sin opción aplica 6 migraciones web; con MIGRAR_REPLICA=1 aplica las 22", async () => {
    const web = await crearBd(false);
    const replica = await crearBd(false);
    try {
      const a = ejecutar(web.url, []);
      expect(a.codigo).toBe(0);
      expect(a.nombres).toEqual(MIGRACIONES_WEB);
      const b = ejecutar(replica.url, [], { MIGRAR_REPLICA: "1" });
      expect(b.codigo).toBe(0);
      expect(b.nombres).toHaveLength(22);
    } finally {
      await web.cerrar();
      await replica.cerrar();
    }
  }, 120_000);

  it("`--replica` en una base común sale con código 1, explica el motivo y no crea registro", async () => {
    const bd = await baseComun();
    try {
      const r = ejecutar(bd.url, ["--replica"]);
      expect(r.codigo).toBe(1);
      expect(r.stderr).toContain("ya contiene tablas que la réplica no ha creado");
      expect(r.nombres).toEqual([]);
      expect(await existe(bd, "expedientes.kysely_migration")).toBe(false);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
