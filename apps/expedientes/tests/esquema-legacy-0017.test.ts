import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0017: réplica de `lanzadera_legacy.tbusuariosaplicaciones` y `tbusuariosaplicacionespermisos`
 * (odd/tasks/exp-104.md L3, DDL literal de SANEAMIENTO en odd/ddl/ddl-lanzadera-usuarios.sql) más un
 * `tbaplicaciones` mínimo con la aplicación 19, para conservar la clave ajena de los permisos. Los nombres de
 * restricciones, índices y columnas están copiados a propósito del DDL, no de la migración.
 */

const U = "lanzadera_legacy.tbusuariosaplicaciones";
const P = "lanzadera_legacy.tbusuariosaplicacionespermisos";

const COLUMNAS_U = [
  "correousuario",
  "password",
  "usuariored",
  "nombre",
  "matricula",
  "fechaalta",
  "activado",
  "fechaproximocambiocontrasenia",
  "fechaultimaconexion",
  "tienequecambiarlacontrasenia",
  "telefono",
  "movil",
  "observaciones",
  "usuarioimborrable",
  "esadministrador",
  "permisosasignados",
  "fechabaja",
  "passwordnuncacaduca",
  "mantenerlanzaderaabierta",
  "passincialplana",
  "usuariossid",
  "id",
  "jefedelusuario",
  "permisopruebas",
  "paratareasprogramadas",
  "fechabloqueo",
];
const SMALLINT_U = [
  "activado",
  "mantenerlanzaderaabierta",
  "paratareasprogramadas",
  "passwordnuncacaduca",
  "permisosasignados",
  "tienequecambiarlacontrasenia",
  "usuarioimborrable",
];
const COLUMNAS_P = [
  "correousuario",
  "idaplicacion",
  "esusuarioadministrador",
  "esusuariocalidad",
  "esusuarioeconomia",
  "esusuariosecretaria",
  "esusuariotecnico",
  "esusuariosinacceso",
  "esusuariocalidadavisos",
];

async function hasta0016() {
  const bd = await crearBd(false);
  const migrator = crearMigratorReplica(bd.db);
  expect(
    (await migrator.migrateTo("0016_replica_tablas_expediente_otras_aplicaciones")).error,
  ).toBeUndefined();
  return { bd, migrator };
}

const existe = async (bd: Awaited<ReturnType<typeof crearBd>>, tabla: string) =>
  (await sql<{ n: string | null }>`SELECT to_regclass(${tabla}) AS n`.execute(bd.db)).rows[0]?.n;

describe("migración 0017: réplica de los usuarios y permisos de la Lanzadera", () => {
  it("crea las dos tablas con las columnas, los tipos, la identidad, las claves y los índices del DDL", async () => {
    const { bd, migrator } = await hasta0016();
    try {
      expect(await existe(bd, U)).toBeNull();
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0017_replica_lanzadera_usuarios",
      ]);

      const columnas = async (tabla: string) =>
        (
          await sql<{
            c: string;
            t: string;
            n: string;
            d: string | null;
          }>`SELECT column_name AS c,
            data_type || coalesce('(' || character_maximum_length || ')', '') AS t,
            is_nullable AS n, column_default AS d
          FROM information_schema.columns
          WHERE table_schema || '.' || table_name = ${tabla} ORDER BY ordinal_position`.execute(
            bd.db,
          )
        ).rows;
      const u = await columnas(U);
      expect(u.map((c) => c.c)).toEqual(COLUMNAS_U);
      for (const c of u) {
        if (SMALLINT_U.includes(c.c)) {
          expect(c, c.c).toMatchObject({ t: "smallint", n: "NO", d: "0" });
        }
      }
      expect(u.find((c) => c.c === "correousuario")).toMatchObject({
        t: "character varying(255)",
        n: "NO",
      });
      expect(u.find((c) => c.c === "esadministrador")?.t).toBe("character varying(2)");
      expect(u.find((c) => c.c === "fechaalta")?.t).toBe("timestamp without time zone");
      expect(u.find((c) => c.c === "observaciones")?.t).toBe("text");
      const p = await columnas(P);
      expect(p.map((c) => c.c)).toEqual(COLUMNAS_P);
      expect(p.find((c) => c.c === "idaplicacion")).toMatchObject({ t: "integer", n: "NO" });
      expect(p.find((c) => c.c === "esusuariotecnico")?.t).toBe("character varying(2)");

      const precision = await sql<{ c: string; p: number }>`SELECT attname AS c, atttypmod AS p
        FROM pg_attribute WHERE attrelid = ${U}::regclass AND attname IN ('fechaalta', 'fechabaja')
        ORDER BY 1`.execute(bd.db);
      expect(precision.rows).toEqual([
        { c: "fechaalta", p: 0 },
        { c: "fechabaja", p: 0 },
      ]);

      const identidad = await sql<{ i: string; g: string; s: string }>`SELECT is_identity AS i,
          identity_generation AS g, pg_get_serial_sequence(${U}, 'id') AS s
        FROM information_schema.columns
        WHERE table_schema = 'lanzadera_legacy' AND table_name = 'tbusuariosaplicaciones' AND column_name = 'id'`.execute(
        bd.db,
      );
      expect(identidad.rows[0]).toEqual({
        i: "YES",
        g: "BY DEFAULT",
        s: "lanzadera_legacy.tbusuariosaplicaciones_id_seq",
      });

      const claves = await sql<{
        t: string;
        n: string;
        d: string;
      }>`SELECT conrelid::regclass::text AS t,
          conname AS n, pg_get_constraintdef(oid) AS d
        FROM pg_constraint WHERE conrelid = ANY(ARRAY[${U}::regclass, ${P}::regclass]) AND contype IN ('p', 'u')
        ORDER BY 2`.execute(bd.db);
      expect(claves.rows).toEqual([
        { t: U, n: "tbusuariosaplicaciones_primarykey", d: "PRIMARY KEY (correousuario)" },
        {
          t: P,
          n: "tbusuariosaplicacionespermisos_primarykey",
          d: "PRIMARY KEY (correousuario, idaplicacion)",
        },
      ]);

      const indices = await sql<{ n: string }>`SELECT indexname AS n FROM pg_indexes
        WHERE schemaname = 'lanzadera_legacy' AND tablename IN ('tbusuariosaplicaciones', 'tbusuariosaplicacionespermisos')
          AND indexname NOT LIKE '%_primarykey' ORDER BY 1`.execute(bd.db);
      expect(indices.rows.map((r) => r.n)).toEqual([
        "tbusuariosaplicaciones_id",
        "tbusuariosaplicaciones_usuariossid",
        "tbusuariosaplicacionespermisos_correousuario",
        "tbusuariosaplicacionespermisos_idaplicacion",
      ]);
      const unico = await sql<{ u: boolean }>`SELECT indisunique AS u FROM pg_index
        WHERE indexrelid = 'lanzadera_legacy.tbusuariosaplicaciones_id'::regclass`.execute(bd.db);
      expect(unico.rows[0]?.u).toBe(true);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("los booleanos solo admiten 0 y -1, y las dos claves ajenas de los permisos son en cascada", async () => {
    const bd = await crearBd();
    try {
      await expect(
        sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, activado)
          VALUES ('prueba.ck@telefonica.com', 1)`.execute(bd.db),
      ).rejects.toMatchObject({ code: "23514" });

      const fks = await sql<{
        n: string;
        c: string;
        d: string;
        u: string;
        destino: string;
      }>`SELECT conname AS n,
          (SELECT attname FROM pg_attribute WHERE attrelid = conrelid AND attnum = conkey[1]) AS c,
          confdeltype::text AS d, confupdtype::text AS u, confrelid::regclass::text AS destino
        FROM pg_constraint WHERE conrelid = ${P}::regclass AND contype = 'f' ORDER BY 1`.execute(
        bd.db,
      );
      expect(fks.rows).toEqual([
        {
          n: "fk_{cc570485-919b-4483-817f-22cc7ed23d6e}",
          c: "idaplicacion",
          d: "c",
          u: "c",
          destino: "lanzadera_legacy.tbaplicaciones",
        },
        {
          n: "fk_{d37b534e-7186-4341-95de-c52bb833445f}",
          c: "correousuario",
          d: "c",
          u: "c",
          destino: "lanzadera_legacy.tbusuariosaplicaciones",
        },
      ]);

      // tbaplicaciones mínimo: solo la aplicación 19 (Expedientes); otra no existe.
      const apps = await sql<{ id: number }>`SELECT idaplicacion AS id
        FROM lanzadera_legacy.tbaplicaciones ORDER BY 1`.execute(bd.db);
      expect(apps.rows).toEqual([{ id: 19 }]);
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario)
        VALUES ('prueba.fk@telefonica.com')`.execute(bd.db);
      await expect(
        sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (correousuario, idaplicacion)
          VALUES ('prueba.fk@telefonica.com', 20)`.execute(bd.db),
      ).rejects.toMatchObject({ code: "23503" });
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (correousuario, idaplicacion, esusuariotecnico)
        VALUES ('prueba.fk@telefonica.com', 19, 'Sí')`.execute(bd.db);
      await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
        WHERE correousuario = 'prueba.fk@telefonica.com'`.execute(bd.db);
      const quedan = await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(bd.db);
      expect(quedan.rows[0]?.n).toBe(0);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la bajada deja las tablas fuera y la subida vuelve a dejarlas", async () => {
    const { bd, migrator } = await hasta0016();
    try {
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect((await migrator.migrateDown()).error).toBeUndefined();
      expect(await existe(bd, U)).toBeNull();
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await existe(bd, P)).toBe(P);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
