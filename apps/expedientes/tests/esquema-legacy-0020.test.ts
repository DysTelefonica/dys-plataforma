import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0020: las 14 claves ajenas de otras aplicaciones hacia expedientes_legacy.tbexpedientes(idexpediente)
 * (odd/tasks/fk-idexpediente.md S1, L1 y L2; DDL literal de SANEAMIENTO en odd/ddl/ddl-fk-idexpediente.sql).
 * Esquemas, tablas, nombres y NOT VALID están copiados a propósito del DDL, no de la migración. Hay nombres
 * repetidos en tablas distintas (fk_tbproyectos_…, fk_tbsolicitudes_…): son válidos, el nombre es único por tabla.
 */

type Fk = { tabla: string; nombre: string; validada: boolean };

const fk = (tabla: string, validada = true): Fk => ({
  tabla,
  nombre: `fk_${tabla.split(".")[1]}_idexpediente_tbexpedientes`,
  validada,
});

const ESPERADAS: Fk[] = [
  fk("agedys_legacy.tbexpedientesanualidades", false),
  fk("agedys_legacy.tbexpedientescodigocompras"),
  fk("agedys_legacy.tbfacturascliente", false),
  fk("agedys_legacy.tbgtvcontratosexpedientes", false),
  fk("agedys_legacy.tbproyectos"),
  fk("condor_legacy.tbpeticionessub"),
  fk("condor_legacy.tbsolicitudes"),
  fk("gestion_riesgos_legacy.tbproyectos", false),
  fk("hpst_legacy.tbusuarios"),
  fk("hpst_legacy.tbusuariosentidades"),
  fk("hpst_legacy.tbusuarioshistoricos"),
  fk("hpst_legacy.tbusuariossubcontratas"),
  fk("noconformidades_legacy.tbnoconformidades", false),
  fk("solicitudes_hps_legacy.tbsolicitudes", false),
];

type Bd = Awaited<ReturnType<typeof crearBd>>;

const hacia = async (bd: Bd) =>
  (
    await sql<{ tabla: string; nombre: string; validada: boolean; def: string; borrado: string }>`
      SELECT c.conrelid::regclass::text AS tabla, c.conname AS nombre, c.convalidated AS validada,
        pg_get_constraintdef(c.oid) AS def, c.confdeltype::text AS borrado
      FROM pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = 'expedientes_legacy.tbexpedientes'::regclass
        AND c.conrelid::regclass::text !~ '^expedientes_legacy\\.'
      ORDER BY 1, 2`.execute(bd.db)
  ).rows;

describe("migración 0020: claves ajenas de otras aplicaciones hacia tbexpedientes", () => {
  it("crea las 14 claves con sus nombres, 6 sin validar y ON DELETE NO ACTION; sin clave en la E2E", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect(
        (await migrator.migrateTo("0019_replica_condor_tablas_expediente")).error,
      ).toBeUndefined();
      expect(await hacia(bd)).toEqual([]);
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual(["0020_replica_fk_idexpediente"]);

      const filas = await hacia(bd);
      expect(filas).toHaveLength(14);
      expect(filas.map(({ tabla, nombre, validada }) => ({ tabla, nombre, validada }))).toEqual(
        [...ESPERADAS].sort((a, b) =>
          a.tabla === b.tabla ? a.nombre.localeCompare(b.nombre) : a.tabla < b.tabla ? -1 : 1,
        ),
      );
      expect(filas.filter((f) => !f.validada)).toHaveLength(6);
      for (const f of filas) {
        expect(f.def).toContain(
          "FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
        );
        expect(f.def).not.toMatch(/ON DELETE|ON UPDATE/);
        expect(f.borrado).toBe("a"); // NO ACTION
        expect(f.def.endsWith("NOT VALID")).toBe(!f.validada);
      }

      const e2e = await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_constraint
        WHERE contype = 'f' AND conrelid::regclass::text IN
          ('expedientes_legacy.tbe2ecola', 'expedientes_legacy.tbe2eenlaces')
          AND confrelid = 'expedientes_legacy.tbexpedientes'::regclass`.execute(bd.db);
      expect(e2e.rows[0]?.n).toBe(0);
    } finally {
      await bd.cerrar();
    }
  }, 120_000);

  it("down quita solo esas 14 claves (por tabla y nombre) y up las vuelve a crear", async () => {
    const bd = await crearBd();
    try {
      // La cadena completa acaba en la 0021, que ya retiró tres de las 14: se baja hasta la 0020 para probar su `down`.
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0020_replica_fk_idexpediente")).error).toBeUndefined();
      expect(await hacia(bd)).toHaveLength(14);
      const todas = async () =>
        (
          await sql<{ c: string }>`SELECT conrelid::regclass::text || '.' || conname AS c
            FROM pg_constraint WHERE connamespace::regnamespace::text LIKE '%\\_legacy'
            ORDER BY 1`.execute(bd.db)
        ).rows.map((r) => r.c);
      const con = await todas();
      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.map((r) => r.migrationName)).toEqual(["0020_replica_fk_idexpediente"]);
      expect(await hacia(bd)).toEqual([]);
      const sin = await todas();
      expect(con.filter((c) => !sin.includes(c))).toEqual(
        ESPERADAS.map((f) => `${f.tabla}.${f.nombre}`).sort(),
      );
      expect(sin.filter((c) => !con.includes(c))).toEqual([]);

      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await todas()).toEqual(con);
      expect((await hacia(bd)).filter((f) => !f.validada)).toHaveLength(6);
    } finally {
      await bd.cerrar();
    }
  }, 120_000);
});
