import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { migrar } from "./migrator.js";

const db = createDb(loadDatabaseUrl());
// La réplica de lanzadera_legacy solo se crea con MIGRAR_REPLICA=1 (bases desechables); si no, no hay DDL sobre *_legacy.
const { error, results } = await migrar(db, { replica: process.env.MIGRAR_REPLICA === "1" });
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  console.error("migration failed", error);
  process.exit(1);
}
