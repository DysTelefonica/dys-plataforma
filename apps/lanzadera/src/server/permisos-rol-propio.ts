import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { SCHEMA } from "./db.js";

const leer = (fichero: string) =>
  readFileSync(join(import.meta.dirname, "..", "..", "config", fichero), "utf8");

/** Motivo por el que no se aplican los permisos. Su mensaje va al registro: no lleva el valor de la variable. */
export class PermisosRechazados extends Error {}

const lista = async <T>(db: Kysely<T>, consulta: RawBuilder<unknown>): Promise<string[]> =>
  (
    await sql<{ que: string }>`SELECT que FROM (${consulta}) x ORDER BY que COLLATE "C"`.execute(db)
  ).rows.map((f) => f.que);

/** Lo concedido directamente a un rol (0 es PUBLIC) sobre el esquema, sus tablas, secuencias y columnas. */
const concedidos = <T>(db: Kysely<T>, aQuien: RawBuilder<unknown>): Promise<string[]> =>
  lista(
    db,
    sql`SELECT privilege_type || ' on ' || objeto AS que FROM (
        SELECT 'schema ' || nspname AS objeto, nspacl AS acl FROM pg_namespace
        WHERE nspname = ${SCHEMA}
        UNION ALL SELECT relname, relacl FROM pg_class
        WHERE relnamespace = ${SCHEMA}::regnamespace
        UNION ALL SELECT relname || '.' || attname, attacl FROM pg_attribute
        JOIN pg_class c ON c.oid = attrelid WHERE relnamespace = ${SCHEMA}::regnamespace
      ) o, aclexplode(acl) WHERE grantee = ${aQuien}`,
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
  const concesiones = leer("permisos-rol-propio.sql").replaceAll("<rol>", nombre);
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
    // Sobre lo que es de otro dueño, GRANT y REVOKE pueden quedarse en un aviso sin cambiar nada; y si el dueño es el rol que
    // atiende, podría devolverse cualquier permiso, aunque quien migra sea superusuario.
    const ajenos = await lista(
      trx,
      sql`SELECT relname AS que FROM pg_class
        WHERE relnamespace = ${SCHEMA}::regnamespace
          AND (NOT pg_has_role(relowner, 'USAGE') OR relowner = ${rol}::regrole)
        UNION ALL SELECT 'function ' || proname FROM pg_proc
        WHERE pronamespace = ${SCHEMA}::regnamespace
          AND (NOT pg_has_role(proowner, 'USAGE') OR proowner = ${rol}::regrole)
        UNION ALL SELECT 'schema ' || nspname FROM pg_namespace
        WHERE nspname = ${SCHEMA}
          AND (NOT pg_has_role(nspowner, 'USAGE') OR nspowner = ${rol}::regrole)`,
    );
    if (ajenos.length > 0) {
      throw new PermisosRechazados(
        `The role that migrates does not own its schema and everything in it. Owned by another role: ${ajenos.join(", ")}`,
      );
    }
    // Lo concedido a PUBLIC lo tendría también el rol que atiende. Solo se dice: en una base común lo retira quien la
    // administra, porque puede usarlo otra aplicación.
    const dePublic = await concedidos(trx, sql`0`);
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
    // REVOKE solo quita lo que concedió el dueño: lo que diera otro rol con permiso para ello seguiría ahí.
    const quedan = await concedidos(trx, sql`${rol}::regrole`);
    if (quedan.length > 0) {
      throw new PermisosRechazados(
        `ROL_SERVICIO keeps permissions granted by a role that is not the owner. Ask the database administrator to revoke: ${quedan.join(", ")}`,
      );
    }
    await sql.raw(concesiones).execute(trx);
  });
}

/** Lo que autoriza `config/permisos-rol.sql`, con la misma forma que lo que se lee de la base. */
function autorizados(): Set<string> {
  const permisos = new Set<string>();
  for (const [, que = "", objeto] of leer("permisos-rol.sql").matchAll(
    /^GRANT (.+) ON (\S+|SCHEMA \S+) TO <rol>;$/gm,
  )) {
    for (const [, permiso, columnas] of que.matchAll(/([A-Z]+)(?: \(([^)]+)\))?/g)) {
      for (const columna of columnas?.split(/,\s*/) ?? [""]) {
        permisos.add(
          `${permiso} on ${objeto?.replace("SCHEMA", "schema")}${columna && `.${columna}`}`,
        );
      }
    }
  }
  return permisos;
}

/**
 * Lo que el rol que atiende tiene de más fuera del esquema de la web: concedido a él, suyo por ser el dueño o, en los
 * esquemas que usa, concedido a PUBLIC. Ahí la aplicación no concede ni retira nada: solo lo dice.
 */
export async function permisosAjenosDeMas<T>(db: Kysely<T>, rol: string): Promise<string[]> {
  const autorizado = autorizados();
  const esquemas = [...autorizado].flatMap((p) => p.match(/ on schema (\S+)$/)?.[1] ?? []);
  const tiene = await lista(
    db,
    sql`WITH objetos AS (
        SELECT nspname, 'schema ' || nspname AS objeto, nspacl AS acl, nspowner AS dueno FROM pg_namespace
        UNION ALL SELECT nspname, nspname || '.' || relname, relacl, relowner FROM pg_class
        JOIN pg_namespace n ON n.oid = relnamespace WHERE relkind NOT IN ('i', 'I')
        UNION ALL SELECT nspname, nspname || '.' || relname || '.' || attname, attacl, NULL FROM pg_attribute
        JOIN pg_class c ON c.oid = attrelid JOIN pg_namespace n ON n.oid = relnamespace
      )
      SELECT CASE grantee WHEN 0 THEN 'PUBLIC: ' ELSE '' END || privilege_type || ' on ' || objeto AS que
      FROM objetos, aclexplode(acl)
      WHERE nspname NOT IN (${SCHEMA}, 'information_schema') AND nspname !~ '^pg_'
        AND (grantee = ${rol}::regrole OR grantee = 0 AND nspname = ANY(${esquemas}))
      UNION SELECT 'ownership of ' || objeto FROM objetos
      WHERE nspname <> ${SCHEMA} AND dueno = ${rol}::regrole`,
  );
  return tiene.filter((p) => !autorizado.has(p));
}
