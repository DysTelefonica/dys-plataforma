import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { compararMigraciones, migrar } from "./migrator.js";
import {
  aplicarPermisosPropios,
  PermisosRechazados,
  permisosAjenosDeMas,
} from "./permisos-rol-propio.js";
import { MigracionRechazada } from "./replica.js";

const db = createDb(loadDatabaseUrl());
// La réplica de lanzadera_legacy solo se crea con MIGRAR_REPLICA=1 (bases desechables); si no, no hay DDL sobre *_legacy.
const { error, results } = await migrar(db, { replica: process.env.MIGRAR_REPLICA === "1" });
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
let avisos: string[] = [];
let fallo: [evento: string, mensaje: string, error: unknown] | undefined;
if (error) {
  // Lo más común al volver a una versión anterior: la base va por delante, y el error de Kysely no llega al registro.
  const desconocidas = await compararMigraciones(db).then(
    (m) => m.desconocidas,
    () => [],
  );
  const mensaje =
    desconocidas.length > 0
      ? `The database has migrations that this version does not know, so it cannot migrate: ${desconocidas.join(", ")}`
      : "Database migration failed";
  fallo = ["db.migrate", error instanceof MigracionRechazada ? error.message : mensaje, error];
} else if (process.env.ROL_SERVICIO !== undefined) {
  // Con las migraciones ya aplicadas: los permisos del rol que atiende, también sobre las tablas nuevas.
  const rol = process.env.ROL_SERVICIO;
  await aplicarPermisosPropios(db, rol).catch((e: unknown) => {
    const mensaje =
      e instanceof PermisosRechazados
        ? e.message
        : "Could not set the permissions of ROL_SERVICIO: nothing changed";
    fallo = ["db.permisos_rol", mensaje, e];
  });
  if (!fallo) {
    // Solo informa: si no se puede mirar, los permisos ya están bien puestos y se dice aparte.
    avisos = await permisosAjenosDeMas(db, rol).then(
      (deMas) =>
        deMas.length > 0
          ? [
              `ROL_SERVICIO has permissions outside its schema that config/permisos-rol.sql does not list. Ask the database administrator to revoke: ${deMas.join(", ")}`,
            ]
          : [],
      () => [
        "The permissions of ROL_SERVICIO are set, but those outside its schema could not be checked",
      ],
    );
  }
}
await db.destroy();
if (fallo || avisos.length > 0) {
  const registro = createLogger({
    serviceName: process.env.SERVICE_NAME || "lanzadera-web",
    environment:
      process.env.SERVICE_ENV ??
      (process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev")),
    version: process.env.APP_COMMIT,
  });
  if (fallo) {
    registro.fatal(...fallo);
    process.exit(1);
  }
  // No impide actualizar: en esos esquemas solo cambia permisos quien administra la base.
  for (const aviso of avisos) registro.warn("db.permisos_rol_de_mas", aviso);
}
