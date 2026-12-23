import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica, crearMigratorWeb } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0016: réplica de las ocho tablas de otras aplicaciones que guardan el id o el código de un expediente
 * (odd/tasks/eliminar-dependencias.md S4, DDL literal de SANEAMIENTO del 2026-12-21, L2). Los nombres de columnas,
 * de índices y de restricciones están copiados a propósito del DDL de SANEAMIENTO, no de la migración.
 */

const ESQUEMAS_NUEVOS = ["agedys_legacy", "noconformidades_legacy"];
/** Columnas que importan para la comprobación (más el tipo de las que no son enteros). */
const TABLAS: Record<string, string[]> = {
  "agedys_legacy.tbexpedientesanualidades": ["idanualidad", "idexpediente", "año"],
  "agedys_legacy.tbexpedientescodigocompras": ["id", "idexpediente", "codcompras"],
  "agedys_legacy.tbfacturascliente": ["nfactura", "codexp", "idexpediente"],
  "agedys_legacy.tbgtvcontratosexpedientes": ["id", "idgtvcontrato", "idexpediente"],
  "agedys_legacy.tbproyectos": ["id_proyectos", "codproyectos", "expediente", "idexpediente"],
  "gestion_riesgos_legacy.tbproyectos": ["idproyecto", "idexpediente", "proyecto"],
  "hpst_legacy.tbusuariosentidades": ["id", "dni", "idexpediente", "codexp"],
  "noconformidades_legacy.tbnoconformidades": [
    "idnoconformidad",
    "codigonoconformidad",
    "expediente",
    "idexpediente",
    "codexp",
  ],
};
const INDICES: Record<string, string[]> = {
  "agedys_legacy.tbexpedientesanualidades": [
    "tbexpedientesanualidades_idanualidadprorroga",
    "tbexpedientesanualidades_idprorroga",
    "tbexpedientesanualidades_secundario",
  ],
  "agedys_legacy.tbexpedientescodigocompras": [
    "tbexpedientescodigocompras_id",
    "tbexpedientescodigocompras_idexpediente",
    "tbexpedientescodigocompras_sec",
  ],
  "agedys_legacy.tbfacturascliente": [
    "tbfacturascliente_idexpediente",
    "tbfacturascliente_nfactura",
    "tbfacturascliente_nfactura_ci",
  ],
  "agedys_legacy.tbgtvcontratosexpedientes": [
    "tbgtvcontratosexpedientes_id",
    "tbgtvcontratosexpedientes_idexpediente",
    "tbgtvcontratosexpedientes_idgtvcontrato",
    "tbgtvcontratosexpedientes_sec",
  ],
  "agedys_legacy.tbproyectos": [
    "tbproyectos_codproyectos",
    "tbproyectos_codproyectos_ci",
    "tbproyectos_idexpediente",
  ],
  "gestion_riesgos_legacy.tbproyectos": ["tbproyectos_iddocumento", "tbproyectos_idexpediente"],
  "hpst_legacy.tbusuariosentidades": [
    "tbusuariosentidades_dni",
    "tbusuariosentidades_dni_ci",
    "tbusuariosentidades_id",
    "tbusuariosentidades_idexpediente",
  ],
  "noconformidades_legacy.tbnoconformidades": [
    "tbnoconformidades_codigonoconformidad",
    "tbnoconformidades_codigonoconformidad_ci",
    "tbnoconformidades_idexpediente",
    "tbnoconformidades_idncasociada",
    "tbnoconformidades_idnoconformidad",
    "tbnoconformidades_idproyecto",
    "tbnoconformidades_idtipo",
  ],
};
/** Restricciones CHECK del DDL. */
const CHECKS = [
  "tbproyectos_eliminado_ck",
  "tbnoconformidades_borrado_ck",
  "tbnoconformidades_esnoconformidad_ck",
  "tbnoconformidades_requiereacr_ck",
];

const nombres = (tabla: string) => tabla.split(".") as [string, string];

async function hasta0015() {
  const bd = await crearBd(false);
  const migrator = crearMigratorReplica(bd.db);
  expect((await migrator.migrateTo("0015_replica_tablas_empresa")).error).toBeUndefined();
  return { bd, migrator };
}

const esquemas = async (bd: Awaited<ReturnType<typeof crearBd>>) =>
  (
    await sql<{ n: string }>`SELECT nspname AS n FROM pg_namespace
      WHERE nspname = ANY(${[...ESQUEMAS_NUEVOS, "hpst_legacy", "gestion_riesgos_legacy"]}::text[])
      ORDER BY 1`.execute(bd.db)
  ).rows.map((r) => r.n);

describe("migración 0016: réplica de las ocho tablas que usan un expediente", () => {
  it("crea los dos esquemas nuevos y las ocho tablas con sus columnas, claves primarias, índices, CHECK e identidades del DDL; ninguna tiene claves ajenas", async () => {
    const { bd, migrator } = await hasta0015();
    try {
      expect(await esquemas(bd)).toEqual(["gestion_riesgos_legacy", "hpst_legacy"]);
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0016_replica_tablas_expediente_otras_aplicaciones",
      ]);
      expect(await esquemas(bd)).toEqual([
        "agedys_legacy",
        "gestion_riesgos_legacy",
        "hpst_legacy",
        "noconformidades_legacy",
      ]);

      for (const [tabla, columnas] of Object.entries(TABLAS)) {
        const [esquema, nombre] = nombres(tabla);
        const cols = await sql<{ c: string }>`SELECT column_name AS c
          FROM information_schema.columns WHERE table_schema = ${esquema} AND table_name = ${nombre}`.execute(
          bd.db,
        );
        expect(
          cols.rows.map((r) => r.c),
          tabla,
        ).toEqual(expect.arrayContaining(columnas));
        const claves = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint
          WHERE conrelid = ${tabla}::regclass AND contype = 'p'`.execute(bd.db);
        expect(claves.rows.map((r) => r.n)).toEqual([`${nombre}_primarykey`]);
        const indices = await sql<{ n: string }>`SELECT indexname AS n FROM pg_indexes
          WHERE schemaname = ${esquema} AND tablename = ${nombre} AND indexname <> ${`${nombre}_primarykey`}
          ORDER BY 1`.execute(bd.db);
        expect(
          indices.rows.map((r) => r.n),
          tabla,
        ).toEqual([...(INDICES[tabla] ?? [])].sort());
      }

      // Ninguna de las ocho tiene claves ajenas (L2): la base no protege de borrar un expediente en uso.
      const fks = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint
        WHERE contype = 'f' AND conrelid::regclass::text = ANY(${Object.keys(TABLAS)}::text[])`.execute(
        bd.db,
      );
      expect(fks.rows).toEqual([]);
      const checks = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint
        WHERE contype = 'c' AND conrelid::regclass::text = ANY(${Object.keys(TABLAS)}::text[])
        ORDER BY 1`.execute(bd.db);
      expect(checks.rows.map((r) => r.n)).toEqual([...CHECKS].sort());

      // Tipos que importan para la comprobación: ids enteros, códigos de texto y el `año` con eñe.
      const tipos = await sql<{
        c: string;
        t: string;
      }>`SELECT table_schema || '.' || table_name || '.' || column_name AS c,
        data_type || coalesce('(' || character_maximum_length || ')', '') AS t
        FROM information_schema.columns
        WHERE (table_schema, table_name, column_name) IN
          (('agedys_legacy', 'tbproyectos', 'idexpediente'),
           ('agedys_legacy', 'tbproyectos', 'codproyectos'),
           ('gestion_riesgos_legacy', 'tbproyectos', 'proyecto'),
           ('noconformidades_legacy', 'tbnoconformidades', 'expediente'),
           ('agedys_legacy', 'tbexpedientesanualidades', 'año'))
        ORDER BY 1`.execute(bd.db);
      expect(tipos.rows).toEqual([
        { c: "agedys_legacy.tbexpedientesanualidades.año", t: "smallint" },
        { c: "agedys_legacy.tbproyectos.codproyectos", t: "character varying(50)" },
        { c: "agedys_legacy.tbproyectos.idexpediente", t: "integer" },
        { c: "gestion_riesgos_legacy.tbproyectos.proyecto", t: "character varying(255)" },
        { c: "noconformidades_legacy.tbnoconformidades.expediente", t: "character varying(255)" },
      ]);

      const identidad = await sql<{
        i: string;
      }>`SELECT is_identity AS i FROM information_schema.columns
        WHERE table_schema = 'gestion_riesgos_legacy' AND table_name = 'tbproyectos'
          AND column_name = 'idproyecto'`.execute(bd.db);
      expect(identidad.rows[0]?.i).toBe("YES");
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("no tocan lo anterior: las tablas de 0015 y las de expedientes_legacy siguen igual", async () => {
    const bd = await crearBd();
    try {
      const { rows } = await sql<{ t: string }>`SELECT table_schema || '.' || table_name AS t
        FROM information_schema.tables
        WHERE table_schema IN ('hpst_legacy', 'gestion_riesgos_legacy') ORDER BY 1`.execute(bd.db);
      expect(rows.map((r) => r.t)).toEqual([
        "gestion_riesgos_legacy.tbproyectos",
        "gestion_riesgos_legacy.tbproyectosedicionessuministradores",
        "hpst_legacy.tbusuarios",
        "hpst_legacy.tbusuariosentidades",
        "hpst_legacy.tbusuarioshistoricos",
        "hpst_legacy.tbusuariossica",
        "hpst_legacy.tbusuariossubcontratas",
      ]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("down() retira las ocho tablas y solo los dos esquemas nuevos (los de 0015 se quedan), y up() vuelve a crearlas", async () => {
    const { bd, migrator } = await hasta0015();
    try {
      expect((await migrator.migrateUp()).error).toBeUndefined();
      await sql`INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos) VALUES (1, 'X')`.execute(
        bd.db,
      );

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0016_replica_tablas_expediente_otras_aplicaciones",
        status: "Success",
      });
      expect(await esquemas(bd)).toEqual(["gestion_riesgos_legacy", "hpst_legacy"]);
      // Las tablas de 0015 siguen ahí.
      expect((await sql`SELECT 1 FROM hpst_legacy.tbusuarios LIMIT 1`.execute(bd.db)).rows).toEqual(
        [],
      );

      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await esquemas(bd)).toHaveLength(4);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la cadena web (la del PostgreSQL común) no crea esos esquemas ni esas tablas", async () => {
    const bd = await crearBd(false);
    try {
      expect((await crearMigratorWeb(bd.db).migrateToLatest()).error).toBeUndefined();
      expect(await esquemas(bd)).toEqual([]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
