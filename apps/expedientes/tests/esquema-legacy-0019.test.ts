import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica, crearMigratorWeb } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0019: réplica de las dos tablas de Condor que guardan el id de un expediente (odd/tasks/eliminar-condor.md
 * S2, DDL literal de SANEAMIENTO en odd/ddl/ddl-condor-2tablas.sql). Los nombres de columnas, restricciones e índices
 * están copiados a propósito del DDL, no de la migración.
 */

const SOLICITUDES = "condor_legacy.tbsolicitudes";
const PETICIONES = "condor_legacy.tbpeticionessub";

type Bd = Awaited<ReturnType<typeof crearBd>>;

const existe = async (bd: Bd, tabla: string) =>
  (await sql<{ n: string | null }>`SELECT to_regclass(${tabla}) AS n`.execute(bd.db)).rows[0]?.n;
const esquema = async (bd: Bd) =>
  (
    await sql<{ n: string }>`SELECT nspname AS n FROM pg_namespace
      WHERE nspname = 'condor_legacy'`.execute(bd.db)
  ).rows.map((r) => r.n);

const columnas = async (bd: Bd, tabla: string) =>
  (
    await sql<{ c: string; t: string; n: string; d: string | null }>`SELECT column_name AS c,
        data_type || coalesce('(' || character_maximum_length || ')', '') AS t, is_nullable AS n,
        column_default AS d
      FROM information_schema.columns
      WHERE table_schema = 'condor_legacy' AND table_name = ${tabla}
      ORDER BY ordinal_position`.execute(bd.db)
  ).rows;

const identidad = async (bd: Bd, tabla: string, columna: string) =>
  (
    await sql<{
      i: string;
      g: string;
      s: string;
    }>`SELECT is_identity AS i, identity_generation AS g,
        pg_get_serial_sequence(${`condor_legacy.${tabla}`}, ${columna}) AS s
      FROM information_schema.columns
      WHERE table_schema = 'condor_legacy' AND table_name = ${tabla} AND column_name = ${columna}`.execute(
      bd.db,
    )
  ).rows[0];

describe("migración 0019: réplica de las dos tablas de Condor", () => {
  it("crea el esquema y tbsolicitudes con sus columnas, identidad, clave, índices y sin claves ajenas", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0018_replica_tbexpedientesanexos")).error).toBeUndefined();
      expect(await esquema(bd)).toEqual([]);
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0019_replica_condor_tablas_expediente",
      ]);
      expect(await esquema(bd)).toEqual(["condor_legacy"]);

      expect(await columnas(bd, "tbsolicitudes")).toEqual([
        { c: "idsolicitud", t: "integer", n: "NO", d: null },
        { c: "idexpediente", t: "integer", n: "NO", d: null },
        { c: "tiposolicitud", t: "character varying(20)", n: "NO", d: null },
        { c: "codigosolicitud", t: "character varying(50)", n: "NO", d: null },
        { c: "idncasociada", t: "integer", n: "YES", d: null },
        { c: "idestadointerno", t: "integer", n: "NO", d: "0" },
        { c: "fechacreacion", t: "timestamp without time zone", n: "NO", d: null },
        { c: "usuariocreacion", t: "character varying(100)", n: "NO", d: null },
        { c: "fechamodificacion", t: "timestamp without time zone", n: "YES", d: null },
        { c: "usuariomodificacion", t: "character varying(100)", n: "YES", d: null },
        {
          c: "revisioncalidadestado",
          t: "character varying(20)",
          n: "NO",
          d: "'PENDIENTE'::character varying",
        },
        { c: "revisioncalidadcomentarios", t: "text", n: "YES", d: null },
      ]);
      expect(await identidad(bd, "tbsolicitudes", "idsolicitud")).toEqual({
        i: "YES",
        g: "BY DEFAULT",
        s: "condor_legacy.tbsolicitudes_idsolicitud_seq",
      });
      const pk = await sql<{
        n: string;
        d: string;
      }>`SELECT conname AS n, pg_get_constraintdef(oid) AS d
        FROM pg_constraint WHERE conrelid = ${SOLICITUDES}::regclass AND contype = 'p'`.execute(
        bd.db,
      );
      expect(pk.rows).toEqual([
        { n: "tbsolicitudes_index_2162a35a_c69f_4d29", d: "PRIMARY KEY (idsolicitud)" },
      ]);
      const indices = await sql<{ n: string; d: string }>`SELECT indexname AS n, indexdef AS d
        FROM pg_indexes WHERE schemaname = 'condor_legacy' AND tablename = 'tbsolicitudes'
          AND indexname <> 'tbsolicitudes_index_2162a35a_c69f_4d29' ORDER BY 1`.execute(bd.db);
      expect(indices.rows.map((r) => r.n)).toEqual([
        "tbsolicitudes_idncasociada",
        "uxcodigosolicitud",
      ]);
      expect(indices.rows[1]?.d).toContain("UNIQUE");
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("tbpeticionessub: columnas, identidad, clave e índice por expediente; sus únicas claves ajenas son las de la 0020 hacia tbexpedientes", async () => {
    const bd = await crearBd();
    try {
      expect(await columnas(bd, "tbpeticionessub")).toEqual([
        { c: "idpeticionsub", t: "integer", n: "NO", d: null },
        { c: "idexpediente", t: "integer", n: "NO", d: null },
        { c: "idsuministrador", t: "integer", n: "NO", d: null },
        { c: "tipopeticion", t: "character varying(20)", n: "NO", d: null },
        { c: "estado", t: "character varying(20)", n: "NO", d: null },
        { c: "motivorechazo", t: "text", n: "YES", d: null },
        { c: "fecharechazo", t: "timestamp without time zone", n: "YES", d: null },
        { c: "fechaanulacion", t: "timestamp without time zone", n: "YES", d: null },
        { c: "usuarioanulacion", t: "character varying(100)", n: "YES", d: null },
        { c: "fechacreacion", t: "timestamp without time zone", n: "NO", d: null },
        { c: "usuariocreacion", t: "character varying(100)", n: "NO", d: null },
        { c: "fechamodificacion", t: "timestamp without time zone", n: "YES", d: null },
        { c: "usuariomodificacion", t: "character varying(100)", n: "YES", d: null },
      ]);
      expect(await identidad(bd, "tbpeticionessub", "idpeticionsub")).toEqual({
        i: "YES",
        g: "BY DEFAULT",
        s: "condor_legacy.tbpeticionessub_idpeticionsub_seq",
      });
      const pk = await sql<{
        n: string;
        d: string;
      }>`SELECT conname AS n, pg_get_constraintdef(oid) AS d
        FROM pg_constraint WHERE conrelid = ${PETICIONES}::regclass AND contype = 'p'`.execute(
        bd.db,
      );
      expect(pk.rows).toEqual([
        { n: "tbpeticionessub_primarykey", d: "PRIMARY KEY (idpeticionsub)" },
      ]);
      const indices = await sql<{ n: string }>`SELECT indexname AS n FROM pg_indexes
        WHERE schemaname = 'condor_legacy' AND tablename = 'tbpeticionessub'
          AND indexname <> 'tbpeticionessub_primarykey' ORDER BY 1`.execute(bd.db);
      expect(indices.rows.map((r) => r.n)).toEqual(["tbpeticionessub_idxpeticionessubexpediente"]);
      const fks = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint
        WHERE contype = 'f' AND conrelid IN (${SOLICITUDES}::regclass, ${PETICIONES}::regclass)
        ORDER BY 1`.execute(bd.db);
      // 0019 no crea ninguna (véase el primer caso, que para en 0018 + 0019); con la cadena completa solo están las de 0020.
      expect(fks.rows.map((r) => r.n)).toEqual([
        "fk_tbpeticionessub_idexpediente_tbexpedientes",
        "fk_tbsolicitudes_idexpediente_tbexpedientes",
      ]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("los INSERT sin id los numera la base, el código de solicitud es único y, desde la 0020, el idexpediente debe existir", async () => {
    const bd = await crearBd();
    try {
      await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo)
        VALUES (987654321, 'UAT 0019 sintético')`.execute(bd.db);
      const sol = (codigo: string, expediente = 987654321) =>
        sql<{ id: number }>`INSERT INTO condor_legacy.tbsolicitudes
          (idexpediente, tiposolicitud, codigosolicitud, fechacreacion, usuariocreacion)
          VALUES (${expediente}, 'T', ${codigo}, now(), 'sintetico') RETURNING idsolicitud AS id`.execute(
          bd.db,
        );
      // Un expediente que no existe lo rechaza la clave ajena de la 0020 (antes la base lo aceptaba).
      await expect(sol("COD-0", 987654322)).rejects.toMatchObject({ code: "23503" });
      const a = (await sol("COD-1")).rows[0]?.id as number;
      const b = (await sol("COD-2")).rows[0]?.id as number;
      expect(b).toBeGreaterThan(a);
      await expect(sol("COD-1")).rejects.toMatchObject({ code: "23505" });
      const pet = await sql<{ id: number }>`INSERT INTO condor_legacy.tbpeticionessub
        (idexpediente, idsuministrador, tipopeticion, estado, fechacreacion, usuariocreacion)
        VALUES (987654321, 1, 'T', 'E', now(), 'sintetico') RETURNING idpeticionsub AS id`.execute(
        bd.db,
      );
      expect(pet.rows[0]?.id).toBeGreaterThan(0);
      const estado = await sql<{ e: string; i: number }>`SELECT revisioncalidadestado AS e,
          idestadointerno AS i FROM condor_legacy.tbsolicitudes WHERE idsolicitud = ${a}`.execute(
        bd.db,
      );
      expect(estado.rows).toEqual([{ e: "PENDIENTE", i: 0 }]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la bajada retira las dos tablas y el esquema, y la subida vuelve a crearlos", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0018_replica_tbexpedientesanexos")).error).toBeUndefined();
      expect((await migrator.migrateUp()).error).toBeUndefined();
      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0019_replica_condor_tablas_expediente",
        status: "Success",
      });
      expect(await esquema(bd)).toEqual([]);
      expect(await existe(bd, SOLICITUDES)).toBeNull();
      expect(await existe(bd, PETICIONES)).toBeNull();
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await existe(bd, SOLICITUDES)).toBe(SOLICITUDES);
      expect(await existe(bd, PETICIONES)).toBe(PETICIONES);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la bajada no usa CASCADE: si el esquema tiene algo más, falla y deja ese objeto", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0018_replica_tbexpedientesanexos")).error).toBeUndefined();
      await sql`CREATE SCHEMA condor_legacy`.execute(bd.db);
      await sql`CREATE TABLE condor_legacy.otra (id integer)`.execute(bd.db);
      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect((await migrator.migrateDown()).error).toBeDefined();
      expect(await existe(bd, "condor_legacy.otra")).toBe("condor_legacy.otra");
      expect(await esquema(bd)).toEqual(["condor_legacy"]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la cadena web (la del PostgreSQL común) no crea el esquema", async () => {
    const bd = await crearBd(false);
    try {
      expect((await crearMigratorWeb(bd.db).migrateToLatest()).error).toBeUndefined();
      expect(await esquema(bd)).toEqual([]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
