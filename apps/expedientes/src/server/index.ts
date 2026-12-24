import { join } from "node:path";
import { createLogger } from "@dys/registro";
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

const db = createDb(config.databaseUrl, {
  logger,
  slowQueryThresholdMs: config.slowQueryThresholdMs,
});
const app = await buildApp({
  commit: config.commit,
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
let parando = false;
/** Termina las peticiones en curso, cierra la base (`onClose`) y sale; una segunda señal no lo repite. */
const parar = async () => {
  if (parando) return;
  parando = true;
  setTimeout(() => {
    logger.fatal("service.stop_timeout", "Server did not stop in time");
    process.exit(1);
  }, PLAZO_PARADA_MS).unref();
  // `close` cierra las conexiones ociosas, pero la de una petición en curso seguiría abierta después de responder
  // (72 s en Fastify): así se cierra en cuanto termina la respuesta.
  app.server.keepAliveTimeout = 1;
  try {
    await app.close();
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
