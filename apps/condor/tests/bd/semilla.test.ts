import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { migrarReplica } from "../../src/server/migrator.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd();
});
afterEach(async () => {
  await bd.cerrar();
});

const replica = async () => {
  const { error } = await migrarReplica(bd.db);
  if (error) throw error;
};
const sembrar = () => ejecutar(bd, "seed.ts");

/** Rows per `*_legacy` table, leaving out the empty ones. */
async function filas(): Promise<Record<string, number>> {
  const { rows } = await sql<{ tabla: string }>`
    SELECT schemaname || '.' || tablename AS tabla FROM pg_tables
    WHERE schemaname LIKE '%\\_legacy' ORDER BY 1`.execute(bd.db);
  const cuenta: Record<string, number> = {};
  for (const { tabla } of rows) {
    const r = await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)}`.execute(
      bd.db,
    );
    if (r.rows[0]?.n) cuenta[tabla] = r.rows[0].n;
  }
  return cuenta;
}

it("siembra todas las tablas de prueba, y repetirla no cambia nada", async () => {
  await replica();
  expect(sembrar()).toMatchObject({ status: 0, stdout: "Semilla inventada lista.\n" });
  const sembradas = await filas();
  expect(sembradas).toEqual({
    "condor_legacy.tbadjuntos": 6,
    "condor_legacy.tbcancelaciones": 1,
    "condor_legacy.tbdatoscdca": 2,
    "condor_legacy.tbdatoscdcasub": 1,
    "condor_legacy.tbdatospc": 2,
    "condor_legacy.tbdatospcsub": 1,
    "condor_legacy.tbestados": 9,
    "condor_legacy.tblogcambios": 4,
    "condor_legacy.tblogerrores": 3,
    "condor_legacy.tblogestados": 24,
    "condor_legacy.tbpeticionessub": 3,
    "condor_legacy.tbpeticionessubadjuntos": 1,
    "condor_legacy.tbrechazos": 1,
    "condor_legacy.tbsolicitudes": 6,
    "condor_legacy.tbtransiciones": 16,
    "condor_legacy.tbvalidacionrevision": 2,
    "expedientes_legacy.tbexpedientes": 4,
    "expedientes_legacy.tbexpedientesracs": 3,
    "expedientes_legacy.tbexpedientesresponsables": 4,
    "expedientes_legacy.tbexpedientessuministradores": 5,
    "expedientes_legacy.tbracs": 2,
    "expedientes_legacy.tbsuministradores": 4,
    "lanzadera_legacy.tbusuariosaplicaciones": 5,
    "lanzadera_legacy.tbusuariosaplicacionespermisos": 6,
    "noconformidades_legacy.tbnoconformidades": 1,
  });
  expect(sembrar().status).toBe(0);
  expect(await filas()).toEqual(sembradas);
});

it("cada solicitud tiene sus datos en la tabla de su tipo y un expediente que existe", async () => {
  await replica();
  expect(sembrar().status).toBe(0);
  const { rows } = await sql<{ tipo: string; codigo: string }>`
    SELECT s.tiposolicitud AS tipo, s.codigosolicitud AS codigo
    FROM condor_legacy.tbsolicitudes s
    JOIN expedientes_legacy.tbexpedientes e USING (idexpediente)
    JOIN condor_legacy.tbestados est ON est.idestado = s.idestadointerno
    JOIN (
      SELECT 'PC' AS tipo, idsolicitud FROM condor_legacy.tbdatospc
      UNION ALL SELECT 'PC_SUB', idsolicitud FROM condor_legacy.tbdatospcsub
      UNION ALL SELECT 'CD_CA', idsolicitud FROM condor_legacy.tbdatoscdca
      UNION ALL SELECT 'CD_CA_SUB', idsolicitud FROM condor_legacy.tbdatoscdcasub
    ) d ON d.idsolicitud = s.idsolicitud AND d.tipo = s.tiposolicitud
    ORDER BY s.idsolicitud`.execute(bd.db);
  expect(rows).toEqual([
    { tipo: "PC", codigo: "PC-2026-0142" },
    { tipo: "CD_CA", codigo: "CDCA-2026-0089" },
    { tipo: "PC_SUB", codigo: "PCSUB-2026-0031" },
    { tipo: "CD_CA_SUB", codigo: "CDCASUB-2026-0019" },
    { tipo: "PC", codigo: "PC-2026-0118" },
    { tipo: "CD_CA", codigo: "CDCA-2026-0074" },
  ]);
});

it("los PC y PC_SUB sembrados están como los guarda el Access, y el aprobado está completo", async () => {
  await replica();
  expect(sembrar().status).toBe(0);
  const { rows } = await sql<Record<string, string | number | null>>`
    SELECT s.codigosolicitud, d.refsuministrador AS referencia, d.suministradornombredir AS nombredir,
      d.motivootros, d.motivootrosdetalle, d.incidenciacoste, d.incidenciaplazo,
      d.impactoclasificacion, d.cambioafectaamaterial
    FROM condor_legacy.tbdatospc d JOIN condor_legacy.tbsolicitudes s USING (idsolicitud)
    UNION ALL SELECT s.codigosolicitud, d.refsubsuministrador, d.subsuministradornombredir,
      d.motivootros, d.motivootrosdetalle, d.incidenciacoste, d.incidenciaplazo,
      d.impactoclasificacion, d.cambioafectaamaterial
    FROM condor_legacy.tbdatospcsub d JOIN condor_legacy.tbsolicitudes s USING (idsolicitud)
    ORDER BY 1`.execute(bd.db);
  expect(rows.map((r) => r.codigosolicitud)).toEqual([
    "PC-2026-0118",
    "PC-2026-0142",
    "PCSUB-2026-0031",
  ]);
  const incidencias = ["Aumentará", "Disminuirá", "No Variará"];
  for (const r of rows) {
    expect(r.referencia).toBe(r.codigosolicitud);
    expect(r.nombredir).toBeTruthy();
    expect(Boolean(r.motivootros)).toBe(Boolean(r.motivootrosdetalle));
    // 1001 is still in Registro: its technical part is not filled in yet.
    if (r.codigosolicitud === "PC-2026-0142") continue;
    expect(incidencias).toContain(r.incidenciacoste);
    expect(incidencias).toContain(r.incidenciaplazo);
    expect(["MAYOR", "MENOR"]).toContain(r.impactoclasificacion);
    expect(["Material ya entregado", "Material por entregar"]).toContain(r.cambioafectaamaterial);
  }
  const aprobado = await sql<Record<string, string | null>>`
    SELECT firmaoficinatecnicanombre, firmarepsuministradornombre, raccodigo, racnombre,
      decisionfinal, nombrefirmantefinal
    FROM condor_legacy.tbdatospc WHERE idsolicitud = 1005`.execute(bd.db);
  expect(Object.values(aprobado.rows[0] ?? {})).toEqual(Array(6).fill(expect.stringMatching(/./)));
});

it("el historial de cada solicitud es continuo, sin huecos, y acaba en su estado actual", async () => {
  await replica();
  expect(sembrar().status).toBe(0);
  const { rows } = await sql<{ id: number; actual: number; desde: number[]; hasta: number[] }>`
    SELECT s.idsolicitud AS id, s.idestadointerno::int AS actual,
      array_agg(l.idestadoanterior::int ORDER BY l.fechatransicion) AS desde,
      array_agg(l.idestadonuevo::int ORDER BY l.fechatransicion) AS hasta
    FROM condor_legacy.tbsolicitudes s
    LEFT JOIN condor_legacy.tblogestados l
      ON l.idsolicitud = s.idsolicitud AND l.fechatransicion > s.fechacreacion
    GROUP BY s.idsolicitud`.execute(bd.db);
  expect(rows).toHaveLength(6);
  for (const { id, actual, desde, hasta } of rows) {
    expect(desde, String(id)).toEqual([1, ...hasta.slice(0, -1)]);
    expect(hasta.at(-1), String(id)).toBe(actual);
  }
});

it("deja las identidades por delante de las filas sembradas", async () => {
  await replica();
  expect(sembrar().status).toBe(0);
  const { rows } = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbexpedientes (codexp) VALUES ('EXP-PRUEBA')
    RETURNING idexpediente AS id`.execute(bd.db);
  expect(rows).toEqual([{ id: 413 }]);
});

it("se niega en una base marcada como común, sin escribir nada", async () => {
  await replica();
  const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
  await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET condor.base_comun = 'on'`).execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("marca de base común");
  expect(await filas()).toEqual({});
});

it("se niega si las tablas legacy no las ha creado la réplica, sin escribir nada", async () => {
  await sql`CREATE SCHEMA condor_legacy`.execute(bd.db);
  await sql`CREATE TABLE condor_legacy.tbestados (idestado integer PRIMARY KEY)`.execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("no consta que la réplica haya creado las tablas legacy");
  expect(await filas()).toEqual({});
});

it.each(["0001_condor_legacy", "0004_noconformidades_legacy"])(
  "se niega si no consta %s, sin escribir nada",
  async (migracion) => {
    await replica();
    await sql`DELETE FROM condor.kysely_migration_replica WHERE name = ${migracion}`.execute(bd.db);
    const { status, stderr } = sembrar();
    expect(status).toBe(1);
    expect(stderr).toContain("no consta que la réplica haya creado las tablas legacy");
    expect(await filas()).toEqual({});
  },
);

it("si falla la última tabla, no queda nada escrito", async () => {
  await replica();
  await sql`ALTER TABLE condor_legacy.tbpeticionessubadjuntos
    ADD CONSTRAINT falla CHECK (idpeticionsub < 0)`.execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("Database seed failed");
  expect(await filas()).toEqual({});
});
