import { join } from "node:path";
import { limpiarTemporales } from "@dys/almacen-ficheros";
import { createLogger, prepararCierre } from "@dys/registro";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb, type Database } from "./db.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: "no-conformidades-web",
  environment: config.nodeEnv === "production" ? "pro" : config.nodeEnv,
  version: config.commit,
});

/** La web compilada; con `pnpm dev` no existe y la sirve Vite. */
const webRoot = join(import.meta.dirname, "..", "web");
const db = config.databaseUrl ? createDb<Database>(config.databaseUrl, logger) : undefined;
const app = await buildApp(config, { logger, webRoot, db });

/** Menos que los 10 s que espera Docker antes de matar el proceso. */
const PLAZO_PARADA_MS = 8_000;
const cerrar = prepararCierre(app);
let parando = false;
/** Termina las peticiones en curso, cierra la base y sale; una segunda señal no lo repite. */
const parar = async () => {
  if (parando) return;
  parando = true;
  logger.info("service.stop", "Stopping server");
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
    details: { port: config.port },
  });
  // Lo que dejó a medias una caída anterior; no retrasa el arranque.
  for (const raiz of [config.raizAnexos, config.raizAnexosAuditorias]) {
    if (!raiz) continue;
    const temporales = await limpiarTemporales(raiz);
    if (temporales.borrados > 0 || temporales.fallidos > 0) {
      logger.info("almacen.temporales", "Stale temporary files cleaned", { details: temporales });
    }
  }
} catch (err) {
  logger.fatal("service.start", "Failed to start server", err, { details: { port: config.port } });
  process.exit(1);
}
