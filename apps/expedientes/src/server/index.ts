import { join } from "node:path";
import { createLogger, prepararCierre } from "@dys/registro";
import { crearAlmacenAnexos } from "./almacen-anexos/index.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: config.serviceName,
  environment: config.serviceEnv,
  version: config.commit,
  level: config.logLevel,
});

/** La web compilada; con `pnpm dev` no existe y la sirve Vite. */
const webRoot = join(import.meta.dirname, "..", "web");

/**
 * Lo más que una transacción puede estar abierta sin hacer nada en la base. Lo único que espera dentro de una
 * transacción sin usar la base es escribir un fichero pequeño en una carpeta compartida (entrega a E2E o renombrar un anexo) y comprobar una
 * contraseña (decenas de milisegundos): un minuto sobra. Una consulta larga, como un informe, no cuenta: no está inactiva.
 * Solo aquí: migrate.ts, seed.ts y las órdenes de consola usan `createDb` sin plazo.
 */
const PLAZO_TRANSACCION_INACTIVA_MS = 60_000;

const db = createDb(config.databaseUrl, {
  logger,
  slowQueryThresholdMs: config.slowQueryThresholdMs,
  idleInTransactionTimeoutMs: PLAZO_TRANSACCION_INACTIVA_MS,
});
const app = await buildApp({
  commit: config.commit,
  despliegue: config.despliegue,
  db,
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
  lanzadera: config.lanzadera,
  carpetaEntradaE2E: config.carpetaEntradaE2E,
  almacenAnexos: crearAlmacenAnexos(config.anexos),
  logger,
});
app.addHook("onClose", async () => {
  logger.info("service.stop", "Closing database pool and stopping server");
  await db.destroy();
});

/** Menos que los 10 s que espera Docker antes de matar el proceso. */
const PLAZO_PARADA_MS = 8_000;
const cerrar = prepararCierre(app);
let parando = false;
/** Termina las peticiones en curso, cierra la base (`onClose`) y sale; una segunda señal no lo repite. */
const parar = async () => {
  if (parando) return;
  parando = true;
  setTimeout(() => {
    logger.fatal("service.stop_timeout", "Server did not stop in time");
    process.exit(1);
  }, PLAZO_PARADA_MS).unref();
  try {
    await cerrar();
    process.exit(0);
  } catch (err) {
    logger.fatal("service.stop", "Failed to stop server", err);
    process.exit(1);
  }
};
process.on("SIGTERM", parar);
process.on("SIGINT", parar);

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  logger.info("service.start", "Server listening", {
    outcome: "success",
    details: { port: config.port, host: "0.0.0.0", log_level: config.logLevel },
  });
} catch (err) {
  logger.fatal("service.start", "Failed to start server", err, {
    details: { port: config.port },
  });
  process.exit(1);
}
