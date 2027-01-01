import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { migrar } from "./migrator.js";
import { aplicarPermisosPropios, PermisosRechazados } from "./permisos-rol-propio.js";
import { MigracionRechazada } from "./replica.js";

const db = createDb(loadDatabaseUrl());
// La réplica de lanzadera_legacy solo se crea con MIGRAR_REPLICA=1 (bases desechables); si no, no hay DDL sobre *_legacy.
const { error, results } = await migrar(db, { replica: process.env.MIGRAR_REPLICA === "1" });
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
let fallo: [evento: string, mensaje: string, error: unknown] | undefined;
if (error) {
  fallo = [
    "db.migrate",
    error instanceof MigracionRechazada ? error.message : "Database migration failed",
    error,
  ];
} else if (process.env.ROL_SERVICIO !== undefined) {
  // Con las migraciones ya aplicadas: los permisos del rol que atiende, también sobre las tablas nuevas.
  await aplicarPermisosPropios(db, process.env.ROL_SERVICIO).catch((e: unknown) => {
    const mensaje =
      e instanceof PermisosRechazados
        ? e.message
        : "Could not set the permissions of ROL_SERVICIO: nothing changed";
    fallo = ["db.permisos_rol", mensaje, e];
  });
}
await db.destroy();
if (fallo) {
  createLogger({
    serviceName: process.env.SERVICE_NAME || "lanzadera-web",
    environment:
      process.env.SERVICE_ENV ??
      (process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev")),
    version: process.env.APP_COMMIT,
  }).fatal(...fallo);
  process.exit(1);
}
