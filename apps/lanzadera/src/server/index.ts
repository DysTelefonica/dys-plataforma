import { join } from "node:path";
import { createLogger } from "@dys/registro";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { buildApp } from "./app.js";
import { soloElCodigo } from "./codigo-postgres.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { compararMigraciones } from "./migrator.js";
import { pararConSenales } from "./parada.js";
import { cargarClaves } from "./pase-claves.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: config.serviceName,
  environment: config.serviceEnv,
  version: config.commit,
  level: config.logLevel,
});
if (config.dominioCorreo === undefined) {
  logger.warn(
    "dominio_correo.sin_definir",
    "DOMINIO_CORREO is not set: the e-mail domain of new people is not checked",
  );
}
const plazo = config.contrasenaCaducaDias;
logger.info(
  "contrasena.plazo",
  `Web password lifetime: ${plazo === undefined ? "no limit" : `${plazo} days`}`,
);
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const db = createDb(config.databaseUrl, { logger });

// Antes de escuchar y sin aplicar nada: el rol que atiende puede no tener permiso para migrar.
const migraciones = await compararMigraciones(db).catch((error) => {
  logger.fatal(
    "migraciones.sin_comprobar",
    "Could not check the database migrations: the server does not start",
    undefined,
    soloElCodigo(error),
  );
  process.exit(1);
});
if (migraciones.faltan.length > 0) {
  logger.fatal(
    "migraciones.pendientes",
    `The database is not up to date: run the migration (migrate.js) before starting the server. Missing: ${migraciones.faltan.join(", ")}`,
  );
  process.exit(1);
}
if (migraciones.desconocidas.length > 0) {
  logger.warn(
    "migraciones.desconocidas",
    `The database has migrations that this version does not know: ${migraciones.desconocidas.join(", ")}`,
  );
}

const app = await buildApp({
  clavesPase: config.carpetaClavesPase ? await cargarClaves(config.carpetaClavesPase) : undefined,
  commit: config.commit,
  despliegue: config.despliegue,
  tokensPersonas: config.tokensPersonas,
  tokensAmbitosApagados: config.tokensAmbitosApagados,
  tokensVersionMinima: config.tokensVersionMinima,
  db,
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
  cookieSegura: config.cookieSegura,
  entorno: config.entorno,
  plazosSesion: config.plazosSesion,
  contrasenaCaducaDias: config.contrasenaCaducaDias,
  correo: config.correo,
  enlaceCorreo: config.enlaceCorreo,
  correoErrores: config.correoErrores,
  dominioCorreo: config.dominioCorreo,
  logger,
});
pararConSenales(app);
await app.listen({ port: config.port, host: "0.0.0.0" });

// Solo avisa: con el servidor ya atendiendo y sin esperar a la consulta, que puede fallar o tardar.
aplicacionesSinFila(db).then(
  (faltan) => {
    if (faltan.length === 0) return;
    logger.warn(
      "aplicaciones.sin_fila",
      `Applications without a row in tbaplicaciones, not offered: ${faltan.map((a) => a.idaplicacion).join(", ")}`,
    );
  },
  (error) =>
    logger.warn(
      "aplicaciones.sin_comprobar",
      "Could not check which applications have a row in tbaplicaciones",
      soloElCodigo(error),
    ),
);
