import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { crearMigratorReplica, crearMigratorWeb } from "./migrator.js";

/*
 * Por defecto aplica solo las migraciones del esquema propio `expedientes` (lo que corre en el
 * PostgreSQL común). Con `--replica` (o `MIGRAR_REPLICA=1`, para la entrada del contenedor) aplica
 * además la réplica de `expedientes_legacy`: solo para bases desechables; se niega en una base común.
 */
const replica = process.argv.includes("--replica") || process.env.MIGRAR_REPLICA === "1";

const db = createDb(loadDatabaseUrl());

const migrator = replica ? crearMigratorReplica(db) : crearMigratorWeb(db);
const { error, results } = await migrator.migrateToLatest();
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  console.error("migration failed", error);
  process.exit(1);
}
