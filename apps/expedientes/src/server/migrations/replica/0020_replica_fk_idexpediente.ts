import { type Kysely, sql } from "kysely";

/**
 * Claves ajenas de otras aplicaciones hacia `expedientes_legacy.tbexpedientes(idexpediente)` (odd/tasks/fk-idexpediente.md
 * S1, L1 y L2; EXP-130): 14 columnas `idexpediente`, ON DELETE NO ACTION (la base impide borrar un expediente que otra
 * aplicación todavía usa; el 23503 se traduce a 409 en `src/server/eliminar.ts`). Seis van NOT VALID (anualidades,
 * facturas y GTV de AGEDYS, `tbproyectos` de Gestión de Riesgos, `tbnoconformidades` y `tbsolicitudes` de Solicitudes
 * HPS) por huérfanos históricos: protegen las filas nuevas. No hay clave en `tbe2ecola` ni en `tbe2eenlaces`.
 *
 * Fuente: DDL literal de SANEAMIENTO (odd/ddl/ddl-fk-idexpediente.sql, generado con pg_get_constraintdef en el ensayo
 * a2w_expedientes), copiado tal cual. Hay nombres repetidos en tablas distintas (`fk_tbproyectos_…` en AGEDYS y en
 * Gestión de Riesgos, `fk_tbsolicitudes_…` en Solicitudes HPS y en Condor): es válido porque el nombre es único por
 * tabla; no se renombran.
 *
 * Solo construye bases desechables (como 0002, 0015, 0016 y 0019): en el PostgreSQL común estas claves las crea
 * SANEAMIENTO y la web no ejecuta DDL sobre `*_legacy`.
 */
const FK: { tabla: string; nombre: string; ddl: string }[] = [
  {
    tabla: "agedys_legacy.tbexpedientesanualidades",
    nombre: "fk_tbexpedientesanualidades_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE agedys_legacy.tbexpedientesanualidades ADD CONSTRAINT fk_tbexpedientesanualidades_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
  {
    tabla: "agedys_legacy.tbexpedientescodigocompras",
    nombre: "fk_tbexpedientescodigocompras_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE agedys_legacy.tbexpedientescodigocompras ADD CONSTRAINT fk_tbexpedientescodigocompras_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "agedys_legacy.tbfacturascliente",
    nombre: "fk_tbfacturascliente_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE agedys_legacy.tbfacturascliente ADD CONSTRAINT fk_tbfacturascliente_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
  {
    tabla: "agedys_legacy.tbgtvcontratosexpedientes",
    nombre: "fk_tbgtvcontratosexpedientes_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE agedys_legacy.tbgtvcontratosexpedientes ADD CONSTRAINT fk_tbgtvcontratosexpedientes_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
  {
    tabla: "agedys_legacy.tbproyectos",
    nombre: "fk_tbproyectos_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE agedys_legacy.tbproyectos ADD CONSTRAINT fk_tbproyectos_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "condor_legacy.tbpeticionessub",
    nombre: "fk_tbpeticionessub_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE condor_legacy.tbpeticionessub ADD CONSTRAINT fk_tbpeticionessub_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "condor_legacy.tbsolicitudes",
    nombre: "fk_tbsolicitudes_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE condor_legacy.tbsolicitudes ADD CONSTRAINT fk_tbsolicitudes_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "gestion_riesgos_legacy.tbproyectos",
    nombre: "fk_tbproyectos_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE gestion_riesgos_legacy.tbproyectos ADD CONSTRAINT fk_tbproyectos_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
  {
    tabla: "hpst_legacy.tbusuarios",
    nombre: "fk_tbusuarios_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE hpst_legacy.tbusuarios ADD CONSTRAINT fk_tbusuarios_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "hpst_legacy.tbusuariosentidades",
    nombre: "fk_tbusuariosentidades_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE hpst_legacy.tbusuariosentidades ADD CONSTRAINT fk_tbusuariosentidades_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "hpst_legacy.tbusuarioshistoricos",
    nombre: "fk_tbusuarioshistoricos_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE hpst_legacy.tbusuarioshistoricos ADD CONSTRAINT fk_tbusuarioshistoricos_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "hpst_legacy.tbusuariossubcontratas",
    nombre: "fk_tbusuariossubcontratas_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE hpst_legacy.tbusuariossubcontratas ADD CONSTRAINT fk_tbusuariossubcontratas_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  },
  {
    tabla: "noconformidades_legacy.tbnoconformidades",
    nombre: "fk_tbnoconformidades_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE noconformidades_legacy.tbnoconformidades ADD CONSTRAINT fk_tbnoconformidades_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
  {
    tabla: "solicitudes_hps_legacy.tbsolicitudes",
    nombre: "fk_tbsolicitudes_idexpediente_tbexpedientes",
    ddl: "ALTER TABLE solicitudes_hps_legacy.tbsolicitudes ADD CONSTRAINT fk_tbsolicitudes_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  },
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const { ddl } of FK) {
    await sql.raw(ddl).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007, 0015, 0016 y 0019: solo para desarrollo y tests; en el PostgreSQL común las claves son de SANEAMIENTO.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de las claves hacia tbexpedientes rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const { tabla, nombre } of FK) {
    await sql.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`).execute(db);
  }
}
