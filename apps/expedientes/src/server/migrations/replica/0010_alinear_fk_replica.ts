import { type Kysely, sql } from "kysely";

/**
 * Alinea las claves foráneas de la réplica con las del ensayo certificado a2w_expedientes
 * (autorizado por SANEAMIENTO): nombres `fk_tb…`, ON UPDATE CASCADE y ON DELETE CASCADE, y sin
 * FK en tbexpedienteshitos ni tbexpedientesmodificados. Las tablas anexos, codigocompras y
 * jefaturas no están en la réplica y no se crean. Impacto en el legacy: ninguno.
 */
const HIJAS_DE_EXPEDIENTE = [
  "tbexpedientesconentidades",
  "tbexpedientesanualidades",
  "tbexpedientessuministradores",
  "tbexpedientesjuridicas",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientesresponsables",
];

/** Las 13 FK de 0002, que down() restaura. */
const HIJAS_0002 = [...HIJAS_DE_EXPEDIENTE, "tbexpedienteshitos", "tbexpedientesmodificados"];

const CASCADA = "ON UPDATE CASCADE ON DELETE CASCADE";

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const hija of HIJAS_0002) {
    await sql
      .raw(`ALTER TABLE expedientes_legacy.${hija} DROP CONSTRAINT ${hija}_idexpediente_fk`)
      .execute(db);
  }
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientessuministradores " +
        "DROP CONSTRAINT tbexpedientessuministradores_idsuministrador_fk",
    )
    .execute(db);

  for (const hija of HIJAS_DE_EXPEDIENTE) {
    await sql
      .raw(
        `ALTER TABLE expedientes_legacy.${hija} ADD CONSTRAINT fk_tbexpedientes${hija} ` +
          "FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) " +
          CASCADA,
      )
      .execute(db);
  }
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientessuministradores " +
        "ADD CONSTRAINT fk_tbsuministradorestbexpedientessuministradores " +
        "FOREIGN KEY (idsuministrador) REFERENCES expedientes_legacy.tbsuministradores(idsuministrador) " +
        CASCADA,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002: solo para desarrollo y tests; el legacy escribe en estas tablas.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const hija of HIJAS_DE_EXPEDIENTE) {
    await sql
      .raw(`ALTER TABLE expedientes_legacy.${hija} DROP CONSTRAINT fk_tbexpedientes${hija}`)
      .execute(db);
  }
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientessuministradores " +
        "DROP CONSTRAINT fk_tbsuministradorestbexpedientessuministradores",
    )
    .execute(db);

  for (const hija of HIJAS_0002) {
    await sql
      .raw(
        `ALTER TABLE expedientes_legacy.${hija} ADD CONSTRAINT ${hija}_idexpediente_fk ` +
          "FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes (idexpediente)",
      )
      .execute(db);
  }
  await sql
    .raw(
      "ALTER TABLE expedientes_legacy.tbexpedientessuministradores " +
        "ADD CONSTRAINT tbexpedientessuministradores_idsuministrador_fk " +
        "FOREIGN KEY (idsuministrador) REFERENCES expedientes_legacy.tbsuministradores (idsuministrador)",
    )
    .execute(db);
}
