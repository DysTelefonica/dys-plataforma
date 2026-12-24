import { type Kysely, sql } from "kysely";

/**
 * Retira de la réplica tres de las catorce claves ajenas de la 0020 hacia `expedientes_legacy.tbexpedientes`, con el
 * mismo DDL que SANEAMIENTO aplicó en el PostgreSQL común: las de las copias viejas
 * `agedys_legacy.tbexpedientesanualidades` y `agedys_legacy.tbexpedientescodigocompras` (son tablas de Expedientes) y
 * la de `hpst_legacy.tbusuariosentidades` (congelada). «Eliminar expediente» ya no las mira y, con la clave puesta, el
 * borrado seguiría fallando con 23503. Quedan las otras once.
 *
 * El `down` las repone como las creó la 0020 (la primera, NOT VALID).
 *
 * Solo construye bases desechables (como 0020): la web no ejecuta DDL sobre `*_legacy` en el PostgreSQL común.
 */
const RETIRAR = [
  "ALTER TABLE agedys_legacy.tbexpedientesanualidades DROP CONSTRAINT IF EXISTS fk_tbexpedientesanualidades_idexpediente_tbexpedientes",
  "ALTER TABLE agedys_legacy.tbexpedientescodigocompras DROP CONSTRAINT IF EXISTS fk_tbexpedientescodigocompras_idexpediente_tbexpedientes",
  "ALTER TABLE hpst_legacy.tbusuariosentidades DROP CONSTRAINT IF EXISTS fk_tbusuariosentidades_idexpediente_tbexpedientes",
];

const REPONER = [
  "ALTER TABLE agedys_legacy.tbexpedientesanualidades ADD CONSTRAINT fk_tbexpedientesanualidades_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) NOT VALID",
  "ALTER TABLE agedys_legacy.tbexpedientescodigocompras ADD CONSTRAINT fk_tbexpedientescodigocompras_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
  "ALTER TABLE hpst_legacy.tbusuariosentidades ADD CONSTRAINT fk_tbusuariosentidades_idexpediente_tbexpedientes FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente)",
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const ddl of RETIRAR) await sql.raw(ddl).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0020: solo para desarrollo y tests. Con filas huérfanas (permitidas desde la 0021) la clave validada falla.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de la retirada de claves hacia tbexpedientes rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const ddl of REPONER) await sql.raw(ddl).execute(db);
}
