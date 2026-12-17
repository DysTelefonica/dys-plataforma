import { type Kysely, sql } from "kysely";

/**
 * Segunda alineación de la réplica de `expedientes_legacy` con el ensayo certificado
 * (a2w_expedientes), ya con la decisión de SANEAMIENTO sobre las diferencias que no eran
 * evidentes: la fuente es el ensayo, porque la réplica debe comportarse como la base real en la
 * que la web escribirá si llega la convivencia.
 * Fuente: DDL de a2w_expedientes (ensayo certificado), pg_dump -s del 2026-12-15.
 *
 * - 30 índices únicos que faltaban, con sus nombres literales (también los raros
 *   `tbestados_juridica` y `tbracs_pecal`). Reflejan índices únicos de Access, que rechaza esos
 *   duplicados; los `_ci` reproducen que Jet compare sin distinguir mayúsculas.
 * - NOT NULL más estrictos (campos requeridos del backend) en las tablas de relación de
 *   comerciales, CPV, lugares de ejecución, PECAL y RAC.
 * - `tblugaresejecucion.lugarejecucion` pasa a admitir nulos.
 * - Sin identidad (ni secuencia) `tbestados.idestado`, `tbjuridicas.idjuridica`,
 *   `tbresponsablesporrol.idresponsableporrol` y `tbexpedientesjuridicas.idexpedientejuridica`
 *   (esta con DEFAULT 0): el id lo asigna quien da el alta, como en el legacy.
 * - DEFAULT 0 en `tbexpedientesjuridicas.idexpediente` e `idjuridica`.
 * - Columnas nuevas, nulas, `tbexpedientesconentidades.enlazadoe2e` y `ordinale2e` (caché del
 *   enlace E2E).
 *
 * No cambia el orden ordinal de las columnas ni crea las tablas que faltan.
 */
const INDICES_UNICOS = [
  "CREATE UNIQUE INDEX tbcomerciales_comercial ON expedientes_legacy.tbcomerciales USING btree (comercial)",
  "CREATE UNIQUE INDEX tbcomerciales_comercial_ci ON expedientes_legacy.tbcomerciales USING btree (lower((comercial)::text))",
  "CREATE UNIQUE INDEX tbcpv_cpv ON expedientes_legacy.tbcpv USING btree (cpv)",
  "CREATE UNIQUE INDEX tbcpv_cpv_ci ON expedientes_legacy.tbcpv USING btree (lower((cpv)::text))",
  "CREATE UNIQUE INDEX tbejercitos_ejercito ON expedientes_legacy.tbejercitos USING btree (ejercito)",
  "CREATE UNIQUE INDEX tbejercitos_ejercito_ci ON expedientes_legacy.tbejercitos USING btree (lower((ejercito)::text))",
  "CREATE UNIQUE INDEX tbestados_juridica ON expedientes_legacy.tbestados USING btree (estado)",
  "CREATE UNIQUE INDEX tbestados_juridica_ci ON expedientes_legacy.tbestados USING btree (lower((estado)::text))",
  'CREATE UNIQUE INDEX tbexpedientesanualidades_secundario ON expedientes_legacy.tbexpedientesanualidades USING btree (idexpediente, "año")',
  "CREATE UNIQUE INDEX tbexpedientescomerciales_sec ON expedientes_legacy.tbexpedientescomerciales USING btree (idcomercial, idexpediente)",
  "CREATE UNIQUE INDEX tbexpedientescpvs_sec ON expedientes_legacy.tbexpedientescpvs USING btree (idcpv, idexpediente)",
  "CREATE UNIQUE INDEX tbexpedientesjuridicas_sec ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente, idjuridica)",
  "CREATE UNIQUE INDEX tbexpedientespecal_sec ON expedientes_legacy.tbexpedientespecal USING btree (idexpediente, idpecal)",
  "CREATE UNIQUE INDEX tbexpedientesracs_sec ON expedientes_legacy.tbexpedientesracs USING btree (idexpediente, idrac)",
  "CREATE UNIQUE INDEX tbgradosclasificacion_gradoclasificacion ON expedientes_legacy.tbgradosclasificacion USING btree (gradoclasificacion)",
  "CREATE UNIQUE INDEX tbgradosclasificacion_gradoclasificacion_ci ON expedientes_legacy.tbgradosclasificacion USING btree (lower((gradoclasificacion)::text))",
  "CREATE UNIQUE INDEX tbjuridicas_juridica ON expedientes_legacy.tbjuridicas USING btree (juridica)",
  "CREATE UNIQUE INDEX tbjuridicas_juridica_ci ON expedientes_legacy.tbjuridicas USING btree (lower((juridica)::text))",
  "CREATE UNIQUE INDEX tblugaresejecucion_lugarejecucion ON expedientes_legacy.tblugaresejecucion USING btree (lugarejecucion)",
  "CREATE UNIQUE INDEX tblugaresejecucion_lugarejecucion_ci ON expedientes_legacy.tblugaresejecucion USING btree (lower(lugarejecucion))",
  "CREATE UNIQUE INDEX tboficinasprograma_oficinadeprograma ON expedientes_legacy.tboficinasprograma USING btree (oficinaprograma)",
  "CREATE UNIQUE INDEX tboficinasprograma_oficinadeprograma_ci ON expedientes_legacy.tboficinasprograma USING btree (lower((oficinaprograma)::text))",
  "CREATE UNIQUE INDEX tborganoscontratacion_organocontratacion ON expedientes_legacy.tborganoscontratacion USING btree (organocontratacion)",
  "CREATE UNIQUE INDEX tborganoscontratacion_organocontratacion_ci ON expedientes_legacy.tborganoscontratacion USING btree (lower((organocontratacion)::text))",
  "CREATE UNIQUE INDEX tbpecal_pecal ON expedientes_legacy.tbpecal USING btree (pecal)",
  "CREATE UNIQUE INDEX tbpecal_pecal_ci ON expedientes_legacy.tbpecal USING btree (lower((pecal)::text))",
  "CREATE UNIQUE INDEX tbracs_pecal ON expedientes_legacy.tbracs USING btree (rac)",
  "CREATE UNIQUE INDEX tbracs_pecal_ci ON expedientes_legacy.tbracs USING btree (lower((rac)::text))",
  "CREATE UNIQUE INDEX tbsuministradores_cif ON expedientes_legacy.tbsuministradores USING btree (cif)",
  "CREATE UNIQUE INDEX tbsuministradores_cif_ci ON expedientes_legacy.tbsuministradores USING btree (lower((cif)::text))",
];

/** Tabla y columna que pasan a NOT NULL. */
const NOT_NULL: [string, string][] = [
  ["tbexpedientescomerciales", "idcomercial"],
  ["tbexpedientescpvs", "idcpv"],
  ["tbexpedientescpvs", "idexpediente"],
  ["tbexpedienteslugaresejecucion", "idexpediente"],
  ["tbexpedienteslugaresejecucion", "idlugarejecucion"],
  ["tbexpedientespecal", "idexpediente"],
  ["tbexpedientespecal", "idpecal"],
  ["tbexpedientesracs", "idexpediente"],
  ["tbexpedientesracs", "idrac"],
];

/** Tabla y columna que dejan de ser identidad. */
const SIN_IDENTIDAD: [string, string][] = [
  ["tbestados", "idestado"],
  ["tbjuridicas", "idjuridica"],
  ["tbresponsablesporrol", "idresponsableporrol"],
  ["tbexpedientesjuridicas", "idexpedientejuridica"],
];

const E = "expedientes_legacy";

async function ejecutar(db: Kysely<unknown>, sentencias: string[]): Promise<void> {
  for (const sentencia of sentencias) await sql.raw(sentencia).execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await ejecutar(db, [
    ...NOT_NULL.map(([t, c]) => `ALTER TABLE ${E}.${t} ALTER COLUMN ${c} SET NOT NULL`),
    `ALTER TABLE ${E}.tblugaresejecucion ALTER COLUMN lugarejecucion DROP NOT NULL`,
    // DROP IDENTITY elimina también la secuencia asociada y conserva el NOT NULL.
    ...SIN_IDENTIDAD.map(([t, c]) => `ALTER TABLE ${E}.${t} ALTER COLUMN ${c} DROP IDENTITY`),
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idexpedientejuridica SET DEFAULT 0`,
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idexpediente SET DEFAULT 0`,
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idjuridica SET DEFAULT 0`,
    `ALTER TABLE ${E}.tbexpedientesconentidades ADD COLUMN enlazadoe2e character varying(2)`,
    `ALTER TABLE ${E}.tbexpedientesconentidades ADD COLUMN ordinale2e character varying(255)`,
    ...INDICES_UNICOS,
  ]);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007, 0010 y 0011: solo para desarrollo y tests; el legacy escribe en estas tablas.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const sentencia of INDICES_UNICOS) {
    const nombre = /^CREATE UNIQUE INDEX (\S+) ON /.exec(sentencia)?.[1];
    await sql.raw(`DROP INDEX ${E}.${nombre}`).execute(db);
  }
  await ejecutar(db, [
    `ALTER TABLE ${E}.tbexpedientesconentidades DROP COLUMN ordinale2e`,
    `ALTER TABLE ${E}.tbexpedientesconentidades DROP COLUMN enlazadoe2e`,
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idjuridica DROP DEFAULT`,
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idexpediente DROP DEFAULT`,
    `ALTER TABLE ${E}.tbexpedientesjuridicas ALTER COLUMN idexpedientejuridica DROP DEFAULT`,
  ]);
  for (const [t, c] of SIN_IDENTIDAD) {
    await sql
      .raw(`ALTER TABLE ${E}.${t} ALTER COLUMN ${c} ADD GENERATED BY DEFAULT AS IDENTITY`)
      .execute(db);
    // La secuencia nueva parte de 1: se lleva al máximo de la columna, como ajustarIdentidades.
    await sql
      .raw(
        `SELECT setval(pg_get_serial_sequence('${E}.${t}', '${c}'), COALESCE(max(${c}), 1), max(${c}) IS NOT NULL) FROM ${E}.${t}`,
      )
      .execute(db);
  }
  await ejecutar(db, [
    `ALTER TABLE ${E}.tblugaresejecucion ALTER COLUMN lugarejecucion SET NOT NULL`,
    ...NOT_NULL.map(([t, c]) => `ALTER TABLE ${E}.${t} ALTER COLUMN ${c} DROP NOT NULL`),
  ]);
}
