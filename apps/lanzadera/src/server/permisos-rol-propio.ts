import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { SCHEMA } from "./db.js";

const FICHERO = join(import.meta.dirname, "..", "..", "config", "permisos-rol-propio.sql");

/** Motivo por el que no se aplican los permisos. Su mensaje va al registro: no lleva el valor de la variable. */
export class PermisosRechazados extends Error {}

const lista = async <T>(db: Kysely<T>, consulta: RawBuilder<unknown>): Promise<string[]> =>
  (await sql<{ que: string }>`SELECT que FROM (${consulta}) x ORDER BY 1`.execute(db)).rows.map(
    (f) => f.que,
  );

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
    const { rows } = await sql<{ migra: boolean; roles: string[] }>`
      SELECT pg_has_role(oid, current_user, 'MEMBER') AS migra,
        ARRAY(SELECT roleid::regrole::text FROM pg_auth_members WHERE member = r.oid ORDER BY 1) AS roles
      FROM pg_roles r WHERE rolname = ${rol}`.execute(trx);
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
    if (rows[0].roles.length > 0) {
      throw new PermisosRechazados(
        `ROL_SERVICIO must not be a member of any other role, because it would inherit its permissions. Member of: ${rows[0].roles.join(", ")}`,
      );
    }
    // Sobre lo que es de otro dueño, GRANT y REVOKE pueden quedarse en un aviso sin cambiar nada.
    const ajenos = await lista(
      trx,
      sql`SELECT relname AS que FROM pg_class
        WHERE relnamespace = ${SCHEMA}::regnamespace AND NOT pg_has_role(relowner, 'USAGE')
        UNION ALL SELECT 'schema ' || nspname FROM pg_namespace
        WHERE nspname = ${SCHEMA} AND NOT pg_has_role(nspowner, 'USAGE')`,
    );
    if (ajenos.length > 0) {
      throw new PermisosRechazados(
        `The role that migrates does not own its schema and everything in it. Owned by another role: ${ajenos.join(", ")}`,
      );
    }
    // Lo concedido a PUBLIC lo tendría también el rol que atiende. Solo se dice: en una base común lo retira quien la
    // administra, porque puede usarlo otra aplicación.
    const dePublic = await lista(
      trx,
      sql`SELECT privilege_type || ' on ' || objeto AS que FROM (
          SELECT 'schema ' || nspname AS objeto, nspacl AS acl FROM pg_namespace
          WHERE nspname = ${SCHEMA}
          UNION ALL SELECT relname, relacl FROM pg_class
          WHERE relnamespace = ${SCHEMA}::regnamespace
          UNION ALL SELECT relname || '.' || attname, attacl FROM pg_attribute
          JOIN pg_class c ON c.oid = attrelid WHERE relnamespace = ${SCHEMA}::regnamespace
        ) o, aclexplode(acl) WHERE grantee = 0`,
    );
    if (dePublic.length > 0) {
      throw new PermisosRechazados(
        `PUBLIC has permissions on the schema, and every role gets them. Ask the database administrator to revoke: ${dePublic.join(", ")}`,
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
