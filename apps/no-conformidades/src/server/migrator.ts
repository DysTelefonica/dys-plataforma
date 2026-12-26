import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import { FileMigrationProvider, type MigrationResultSet, Migrator } from "kysely/migration";

/*
 * Dos cadenas de migraciones, cada una con su registro en el esquema propio `noconformidades`:
 *  - `migrations/web/`: el esquema propio. Es lo único que corre en el PostgreSQL común.
 *  - `migrations/replica/`: reproduce `noconformidades_legacy` y solo construye bases desechables.
 */
const REGISTROS = { web: "kysely_migration", replica: "kysely_migration_replica" };
type Cadena = keyof typeof REGISTROS;

/** Ajuste de base de datos con el que se marca el PostgreSQL común: `ALTER DATABASE … SET noconformidades.base_comun = 'on'`. */
const MARCA_BASE_COMUN = "noconformidades.base_comun";

/**
 * La aplicación se niega a migrar esa base. Su texto lo escribimos aquí y no lleva datos: es el único mensaje de
 * error que `migrate.ts` enseña.
 */
export class MigracionRechazada extends Error {}

export const proveedor = (cadena: Cadena) =>
  new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(import.meta.dirname, "migrations", cadena),
    // Ruta absoluta de Windows (C:\...) no es una URL válida para import() dinámico.
    import: (ruta) => import(pathToFileURL(ruta).href),
  });

const migrar = (db: Kysely<unknown>, cadena: Cadena): Promise<MigrationResultSet> =>
  new Migrator({
    db,
    provider: proveedor(cadena),
    migrationTableSchema: "noconformidades",
    migrationTableName: REGISTROS[cadena],
  }).migrateToLatest();

/** Falla cerrado y solo lee: lanza si la base es la común o si `noconformidades_legacy` tiene tablas ajenas. */
async function exigirBaseDesechable(db: Kysely<unknown>): Promise<void> {
  const marca = await sql<{ valor: string | null }>`
    SELECT current_setting(${MARCA_BASE_COMUN}, true) AS valor`.execute(db);
  if (marca.rows[0]?.valor === "on") {
    throw new MigracionRechazada(
      `La base lleva la marca de base común (${MARCA_BASE_COMUN}): la réplica de noconformidades_legacy solo construye bases desechables y no se ejecuta aquí.`,
    );
  }
  const estado = await sql<{ tablas: boolean; registro: boolean }>`
    SELECT to_regclass(${`noconformidades.${REGISTROS.replica}`}) IS NOT NULL AS registro,
           EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
                   WHERE s.nspname = 'noconformidades_legacy' AND c.relkind IN ('r', 'p')) AS tablas`.execute(
    db,
  );
  if (!estado.rows[0]?.tablas) return;
  if (estado.rows[0].registro) {
    const { rows } = await sql`
      SELECT 1 FROM ${sql.table(`noconformidades.${REGISTROS.replica}`)}
      WHERE name = '0001_noconformidades_legacy'`.execute(db);
    if (rows.length > 0) return;
  }
  throw new MigracionRechazada(
    "El esquema noconformidades_legacy ya contiene tablas que la réplica no ha creado: solo construye bases desechables y no se ejecuta aquí.",
  );
}

/** Solo el esquema propio; nunca toca `*_legacy`. */
export const migrarWeb = (db: Kysely<unknown>) => migrar(db, "web");

/** La réplica y después el esquema propio, para bases desechables. Como Kysely, no lanza: devuelve `{ error }`. */
export async function migrarReplica(db: Kysely<unknown>): Promise<MigrationResultSet> {
  try {
    await exigirBaseDesechable(db);
  } catch (error) {
    return { error };
  }
  const replica = await migrar(db, "replica");
  if (replica.error) return replica;
  const web = await migrarWeb(db);
  return { ...web, results: [...(replica.results ?? []), ...(web.results ?? [])] };
}
