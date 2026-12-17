import { type Kysely, sql } from "kysely";

/**
 * Alinea la réplica de `expedientes_legacy` con el ensayo certificado (a2w_expedientes), con la
 * autorización de SANEAMIENTO, y solo en lo que es una ampliación o igualación evidente.
 * Fuente: DDL de a2w_expedientes (ensayo certificado), pg_dump -s del 2026-12-15.
 *
 * - `tbexpedientes.hashactual` y `hashultimaexportacion`: varchar(64) → varchar(255) (ampliación,
 *   sin pérdida de datos).
 * - Nombres de las claves primarias (`tb…_primarykey`) y de los dos índices únicos de
 *   `tbresponsablesporrol`: solo cambia el nombre, no las columnas.
 * - Índices que faltaban y no cambian el comportamiento: los no únicos y los únicos sobre las
 *   mismas columnas que la clave primaria (no pueden rechazar nada que la clave no rechace ya).
 *
 * Impacto en el legacy: ninguno; no cambia ninguna clave, columna ni restricción de datos.
 * Las diferencias que no son evidentes (únicos nuevos, nulabilidad, valores por defecto,
 * identidades, columnas ausentes) se consultan aparte con SANEAMIENTO y no se tocan aquí.
 */
const AMPLIAR_HASH = [
  "ALTER TABLE expedientes_legacy.tbexpedientes ALTER COLUMN hashactual TYPE character varying(255)",
  "ALTER TABLE expedientes_legacy.tbexpedientes ALTER COLUMN hashultimaexportacion TYPE character varying(255)",
];

/** Tabla, nombre en la réplica (0002) y nombre en el ensayo. */
const CLAVES_PRIMARIAS: [string, string, string][] = [
  ["tbcomerciales", "tbcomerciales_pkey", "tbcomerciales_primarykey"],
  ["tbcpv", "tbcpv_pkey", "tbcpv_primarykey"],
  ["tbejercitos", "tbejercitos_pkey", "tbejercitos_primarykey"],
  ["tbestados", "tbestados_pkey", "tbestados_primarykey"],
  ["tbexpedientes", "tbexpedientes_pkey", "tbexpedientes_primarykey"],
  [
    "tbexpedientesanualidades",
    "tbexpedientesanualidades_pkey",
    "tbexpedientesanualidades_primarykey",
  ],
  [
    "tbexpedientescomerciales",
    "tbexpedientescomerciales_pkey",
    "tbexpedientescomerciales_primarykey",
  ],
  [
    "tbexpedientesconentidades",
    "tbexpedientesconentidades_pkey",
    "tbexpedientesconentidades_primarykey",
  ],
  ["tbexpedientescpvs", "tbexpedientescpvs_pkey", "tbexpedientescpvs_primarykey"],
  ["tbexpedienteshitos", "tbexpedienteshitos_pkey", "tbexpedienteshitos_primarykey"],
  ["tbexpedientesjuridicas", "tbexpedientesjuridicas_pkey", "tbexpedientesjuridicas_primarykey"],
  [
    "tbexpedienteslugaresejecucion",
    "tbexpedienteslugaresejecucion_pkey",
    "tbexpedienteslugaresejecucion_primarykey",
  ],
  [
    "tbexpedientesmodificados",
    "tbexpedientesmodificados_pkey",
    "tbexpedientesmodificados_primarykey",
  ],
  ["tbexpedientespecal", "tbexpedientespecal_pkey", "tbexpedientespecal_primarykey"],
  ["tbexpedientesracs", "tbexpedientesracs_pkey", "tbexpedientesracs_primarykey"],
  [
    "tbexpedientesresponsables",
    "tbexpedientesresponsables_pkey",
    "tbexpedientesresponsables_primarykey",
  ],
  [
    "tbexpedientessuministradores",
    "tbexpedientessuministradores_pkey",
    "tbexpedientessuministradores_primarykey",
  ],
  ["tbgradosclasificacion", "tbgradosclasificacion_pkey", "tbgradosclasificacion_primarykey"],
  ["tbjuridicas", "tbjuridicas_pkey", "tbjuridicas_primarykey"],
  ["tblugaresejecucion", "tblugaresejecucion_pkey", "tblugaresejecucion_primarykey"],
  ["tboficinasprograma", "tboficinasprograma_pkey", "tboficinasprograma_primarykey"],
  ["tborganoscontratacion", "tborganoscontratacion_pkey", "tborganoscontratacion_primarykey"],
  ["tbpecal", "tbpecal_pkey", "tbpecal_primarykey"],
  ["tbracs", "tbracs_pkey", "tbracs_primarykey"],
  [
    "tbresponsablesporrol",
    "tbresponsablesporrol_pkey",
    "tbresponsablesporrol_pk_tbresponsablesporrol",
  ],
  ["tbsuministradores", "tbsuministradores_pkey", "tbsuministradores_primarykey"],
];

/** Nombre en la réplica (0002) y nombre en el ensayo. */
const INDICES_RENOMBRADOS: [string, string][] = [
  ["tbresponsablesporrol_idusuario_rol", "tbresponsablesporrol_ux_tbresponsablesporrol_usuariorol"],
  [
    "tbresponsablesporrol_idusuario_rol_ci",
    "tbresponsablesporrol_ux_tbresponsablesporrol_usuariorol_ci",
  ],
];

/** Índices que faltan, con la definición del ensayo (los únicos son redundantes con la clave primaria). */
const INDICES = [
  "CREATE INDEX tbcomerciales_idcomercial ON expedientes_legacy.tbcomerciales USING btree (idcomercial)",
  "CREATE INDEX tbcpv_idcpv ON expedientes_legacy.tbcpv USING btree (idcpv)",
  "CREATE INDEX tbejercitos_idejercito ON expedientes_legacy.tbejercitos USING btree (idejercito)",
  "CREATE INDEX tbestados_idjuridica ON expedientes_legacy.tbestados USING btree (idestado)",
  "CREATE INDEX tbexpedientes_idejercito ON expedientes_legacy.tbexpedientes USING btree (idejercito)",
  "CREATE INDEX tbexpedientes_idestado ON expedientes_legacy.tbexpedientes USING btree (idestado)",
  "CREATE INDEX tbexpedientes_idexpediente ON expedientes_legacy.tbexpedientes USING btree (idexpediente)",
  "CREATE INDEX tbexpedientes_idexpediente1 ON expedientes_legacy.tbexpedientes USING btree (idexpedientepadre)",
  "CREATE INDEX tbexpedientes_idgradoclasificacion ON expedientes_legacy.tbexpedientes USING btree (idgradoclasificacion)",
  "CREATE INDEX tbexpedientes_idoficinaprograma ON expedientes_legacy.tbexpedientes USING btree (idoficinaprograma)",
  "CREATE INDEX tbexpedientes_idorganocontratacion ON expedientes_legacy.tbexpedientes USING btree (idorganocontratacion)",
  "CREATE INDEX tbexpedientes_idresponsablecalidad ON expedientes_legacy.tbexpedientes USING btree (idresponsableseguridad)",
  "CREATE INDEX tbexpedientes_idusuario ON expedientes_legacy.tbexpedientes USING btree (idresponsablecalidad)",
  "CREATE INDEX tbexpedientesanualidades_idanualidadprorroga ON expedientes_legacy.tbexpedientesanualidades USING btree (idanualidad)",
  "CREATE INDEX tbexpedientesanualidades_idprorroga ON expedientes_legacy.tbexpedientesanualidades USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesanualidades_tbexpedientestbexpedientesanualidades ON expedientes_legacy.tbexpedientesanualidades USING btree (idexpediente)",
  "CREATE INDEX tbexpedientescomerciales_idcomercial ON expedientes_legacy.tbexpedientescomerciales USING btree (idcomercial)",
  "CREATE INDEX tbexpedientescomerciales_idcomercialexpediente ON expedientes_legacy.tbexpedientescomerciales USING btree (idcomercialexpediente)",
  "CREATE INDEX tbexpedientescomerciales_idexpediente ON expedientes_legacy.tbexpedientescomerciales USING btree (idexpediente)",
  "CREATE INDEX tbexpedientescomerciales_tbexpedientestbexpedientescomerciales ON expedientes_legacy.tbexpedientescomerciales USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesconentidades_idejercito ON expedientes_legacy.tbexpedientesconentidades USING btree (ejercito)",
  "CREATE INDEX tbexpedientesconentidades_idestado ON expedientes_legacy.tbexpedientesconentidades USING btree (estado)",
  "CREATE INDEX tbexpedientesconentidades_idexpediente ON expedientes_legacy.tbexpedientesconentidades USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesconentidades_idgradoclasificacion ON expedientes_legacy.tbexpedientesconentidades USING btree (clasificacion)",
  "CREATE INDEX tbexpedientesconentidades_idoficinaprograma ON expedientes_legacy.tbexpedientesconentidades USING btree (oficinaprograma)",
  "CREATE INDEX tbexpedientesconentidades_idorganocontratacion ON expedientes_legacy.tbexpedientesconentidades USING btree (organocontratacion)",
  "CREATE INDEX tbexpedientesconentidades_idusuario ON expedientes_legacy.tbexpedientesconentidades USING btree (responsablecalidad)",
  "CREATE INDEX tbexpedientesconentidades_responsablecalidad ON expedientes_legacy.tbexpedientesconentidades USING btree (responsableseguridad)",
  "CREATE UNIQUE INDEX tbexpedientesconentidades_tbexpedientestbexpedientesco_7480c7e4 ON expedientes_legacy.tbexpedientesconentidades USING btree (idexpediente)",
  "CREATE INDEX tbexpedientescpvs_idcpv ON expedientes_legacy.tbexpedientescpvs USING btree (idcpv)",
  "CREATE INDEX tbexpedientescpvs_idcpvexpediente ON expedientes_legacy.tbexpedientescpvs USING btree (idcpvexpediente)",
  "CREATE INDEX tbexpedientescpvs_idexpediente ON expedientes_legacy.tbexpedientescpvs USING btree (idexpediente)",
  "CREATE INDEX tbexpedientescpvs_tbexpedientestbexpedientescpvs ON expedientes_legacy.tbexpedientescpvs USING btree (idexpediente)",
  "CREATE INDEX tbexpedienteshitos_id ON expedientes_legacy.tbexpedienteshitos USING btree (idhitoexpediente)",
  "CREATE INDEX tbexpedienteshitos_idexpediente ON expedientes_legacy.tbexpedienteshitos USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesjuridicas_idexpediente ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesjuridicas_idexpedientejuridica ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpedientejuridica)",
  "CREATE INDEX tbexpedientesjuridicas_idjuridica ON expedientes_legacy.tbexpedientesjuridicas USING btree (idjuridica)",
  "CREATE INDEX tbexpedientesjuridicas_idsuministrador ON expedientes_legacy.tbexpedientesjuridicas USING btree (idsuministrador)",
  "CREATE INDEX tbexpedientesjuridicas_tbexpedientestbexpedientesjuridicas ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente)",
  "CREATE INDEX tbexpedienteslugaresejecucion_idexpediente ON expedientes_legacy.tbexpedienteslugaresejecucion USING btree (idexpediente)",
  "CREATE INDEX tbexpedienteslugaresejecucion_idexpedientelugarejecucion ON expedientes_legacy.tbexpedienteslugaresejecucion USING btree (idexpedientelugarejecucion)",
  "CREATE INDEX tbexpedienteslugaresejecucion_idlugarejecucion ON expedientes_legacy.tbexpedienteslugaresejecucion USING btree (idlugarejecucion)",
  "CREATE INDEX tbexpedienteslugaresejecucion_tbexpedientestbexpedient_4beb8d63 ON expedientes_legacy.tbexpedienteslugaresejecucion USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesmodificados_idexpediente ON expedientes_legacy.tbexpedientesmodificados USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesmodificados_idexpedientemodificado ON expedientes_legacy.tbexpedientesmodificados USING btree (idexpedientemodificado)",
  "CREATE INDEX tbexpedientespecal_idexpediente ON expedientes_legacy.tbexpedientespecal USING btree (idexpediente)",
  "CREATE INDEX tbexpedientespecal_idpecal ON expedientes_legacy.tbexpedientespecal USING btree (idpecal)",
  "CREATE INDEX tbexpedientespecal_idpecalexpediente ON expedientes_legacy.tbexpedientespecal USING btree (idpecalexpediente)",
  "CREATE INDEX tbexpedientespecal_tbexpedientestbexpedientespecal ON expedientes_legacy.tbexpedientespecal USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesracs_idexpediente ON expedientes_legacy.tbexpedientesracs USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesracs_idrac ON expedientes_legacy.tbexpedientesracs USING btree (idrac)",
  "CREATE INDEX tbexpedientesracs_idracexpediente ON expedientes_legacy.tbexpedientesracs USING btree (idracexpediente)",
  "CREATE INDEX tbexpedientesracs_tbexpedientestbexpedientesracs ON expedientes_legacy.tbexpedientesracs USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesresponsables_idexpediente ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesresponsables_idexpedienteresponasble ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpedienteresponsable)",
  "CREATE INDEX tbexpedientesresponsables_idusuario ON expedientes_legacy.tbexpedientesresponsables USING btree (idusuario)",
  "CREATE INDEX tbexpedientesresponsables_sec ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente, idusuario)",
  "CREATE INDEX tbexpedientesresponsables_tbexpedientestbexpedientesre_1b7ae1d5 ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente)",
  "CREATE INDEX tbexpedientessuministradores_idexpediente ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpediente)",
  "CREATE UNIQUE INDEX tbexpedientessuministradores_idexpedientejuridica ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpedientesuministrador)",
  "CREATE INDEX tbexpedientessuministradores_idpadre ON expedientes_legacy.tbexpedientessuministradores USING btree (idpadre)",
  "CREATE INDEX tbexpedientessuministradores_idsuministrador ON expedientes_legacy.tbexpedientessuministradores USING btree (idsuministrador)",
  "CREATE INDEX tbexpedientessuministradores_tbexpedientestbexpediente_0532c76c ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpediente)",
  "CREATE INDEX tbexpedientessuministradores_tbsuministradorestbexpedi_f716a1f4 ON expedientes_legacy.tbexpedientessuministradores USING btree (idsuministrador)",
  "CREATE INDEX tbgradosclasificacion_idgradoclasificacion ON expedientes_legacy.tbgradosclasificacion USING btree (idgradoclasificacion)",
  "CREATE INDEX tbjuridicas_idjuridica ON expedientes_legacy.tbjuridicas USING btree (idjuridica)",
  "CREATE INDEX tbjuridicas_idsuministrador ON expedientes_legacy.tbjuridicas USING btree (idsuministrador)",
  "CREATE INDEX tblugaresejecucion_idlugarejecucion ON expedientes_legacy.tblugaresejecucion USING btree (idlugarejecucion)",
  "CREATE INDEX tboficinasprograma_idoficinaprograma ON expedientes_legacy.tboficinasprograma USING btree (idoficinaprograma)",
  "CREATE INDEX tborganoscontratacion_idorganocontratacion ON expedientes_legacy.tborganoscontratacion USING btree (idorganocontratacion)",
  "CREATE INDEX tbpecal_idpcal ON expedientes_legacy.tbpecal USING btree (idpecal)",
  "CREATE INDEX tbracs_idpcal ON expedientes_legacy.tbracs USING btree (idrac)",
  "CREATE INDEX tbsuministradores_idsuministrador ON expedientes_legacy.tbsuministradores USING btree (idsuministrador)",
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const sentencia of AMPLIAR_HASH) await sql.raw(sentencia).execute(db);
  for (const [tabla, antiguo, nuevo] of CLAVES_PRIMARIAS) {
    await sql
      .raw(`ALTER TABLE expedientes_legacy.${tabla} RENAME CONSTRAINT ${antiguo} TO ${nuevo}`)
      .execute(db);
  }
  for (const [antiguo, nuevo] of INDICES_RENOMBRADOS) {
    await sql.raw(`ALTER INDEX expedientes_legacy.${antiguo} RENAME TO ${nuevo}`).execute(db);
  }
  for (const sentencia of INDICES) await sql.raw(sentencia).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007 y 0010: solo para desarrollo y tests; el legacy escribe en estas tablas.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const sentencia of INDICES) {
    const nombre = /^CREATE (?:UNIQUE )?INDEX (\S+) ON /.exec(sentencia)?.[1];
    await sql.raw(`DROP INDEX expedientes_legacy.${nombre}`).execute(db);
  }
  for (const [antiguo, nuevo] of INDICES_RENOMBRADOS) {
    await sql.raw(`ALTER INDEX expedientes_legacy.${nuevo} RENAME TO ${antiguo}`).execute(db);
  }
  for (const [tabla, antiguo, nuevo] of CLAVES_PRIMARIAS) {
    await sql
      .raw(`ALTER TABLE expedientes_legacy.${tabla} RENAME CONSTRAINT ${nuevo} TO ${antiguo}`)
      .execute(db);
  }
  // Volver a varchar(64) fallaría si ya hay valores más largos; se hace solo en desarrollo y tests.
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientes ALTER COLUMN hashactual TYPE character varying(64)",
    )
    .execute(db);
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientes ALTER COLUMN hashultimaexportacion TYPE character varying(64)",
    )
    .execute(db);
}
