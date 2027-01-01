import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Kysely, sql } from "kysely";
import { SCHEMA } from "./db.js";

const FICHERO = join(import.meta.dirname, "..", "..", "config", "permisos-rol-propio.sql");

/** Motivo por el que no se aplican los permisos. Su mensaje va al registro: no lleva el valor de la variable. */
export class PermisosRechazados extends Error {}

/**
 * Deja al rol que atiende exactamente con los permisos de `config/permisos-rol-propio.sql` sobre el esquema de la web: en
 * una sola transacción retira todos los que tenga y concede los del fichero. Si algo falla, se queda con los de antes.
 */
export async function aplicarPermisosPropios<T>(db: Kysely<T>, rol: string): Promise<void> {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(rol)) {
    throw new PermisosRechazados(
      "ROL_SERVICIO is not a valid role name: it must start with a lowercase letter and have only lowercase letters, digits and underscores, 63 at most",
    );
  }
  const nombre = `"${rol}"`;
  const concesiones = readFileSync(FICHERO, "utf8").replaceAll("<rol>", nombre);
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ migra: boolean }>`
      SELECT pg_has_role(oid, current_user, 'MEMBER') AS migra
      FROM pg_roles WHERE rolname = ${rol}`.execute(trx);
    if (!rows[0]) {
      throw new PermisosRechazados(
        "ROL_SERVICIO does not exist in the database: create the role first",
      );
    }
    if (rows[0].migra) {
      throw new PermisosRechazados(
        "ROL_SERVICIO must be a different role from the one that migrates, and not a member of it",
      );
    }
    // Sobre lo que es de otro dueño, GRANT y REVOKE pueden quedarse en un aviso sin cambiar nada.
    const ajenas = await sql`SELECT 1 FROM pg_class
      WHERE relnamespace = ${SCHEMA}::regnamespace AND NOT pg_has_role(relowner, 'USAGE')
      LIMIT 1`.execute(trx);
    if (ajenas.rows.length > 0) {
      throw new PermisosRechazados(
        "The role that migrates does not own every table of its schema: the permissions of ROL_SERVICIO cannot be set",
      );
    }
    await sql
      .raw(
        `REVOKE ALL ON SCHEMA ${SCHEMA} FROM ${nombre};
        REVOKE ALL ON ALL TABLES IN SCHEMA ${SCHEMA} FROM ${nombre};
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${SCHEMA} FROM ${nombre};
        REVOKE ALL ON ALL ROUTINES IN SCHEMA ${SCHEMA} FROM ${nombre}`,
      )
      .execute(trx);
    await sql.raw(concesiones).execute(trx);
  });
}
