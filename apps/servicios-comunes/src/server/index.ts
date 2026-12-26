import { join } from "node:path";
import { limpiarTemporales } from "@dys/almacen-ficheros";
import { createLogger, prepararCierre } from "@dys/registro";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: "servicios-comunes",
  environment: config.nodeEnv === "production" ? "pro" : config.nodeEnv,
  version: config.commit,
  level: "INFO",
});

const webRoot =
  config.nodeEnv === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const app = await buildApp(config, { webRoot, logger });

/** Menos que los 10 s que espera Docker antes de matar el proceso. */
const PLAZO_PARADA_MS = 8_000;
const cerrar = prepararCierre(app);
let parando = false;
/** Termina las peticiones en curso, cierra la base (`onClose` de la app) y sale; una segunda señal no lo repite. */
const parar = async () => {
  if (parando) return;
  parando = true;
  logger.info("service.stop", "Stopping server");
  setTimeout(() => {
    logger.fatal("service.stop_timeout", "Server did not stop in time");
    process.exit(1);
  }, PLAZO_PARADA_MS);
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
    details: { port: config.port, host: "0.0.0.0" },
  });
  // Lo que dejó a medias una caída anterior; no retrasa el arranque.
  if (config.almacenDir) {
    const temporales = await limpiarTemporales(config.almacenDir);
    if (temporales.borrados > 0 || temporales.fallidos > 0) {
      logger.info("almacen.temporales", "Stale temporary files cleaned", { details: temporales });
    }
  }
} catch (err) {
  logger.fatal("service.start", "Failed to start server", err, {
    details: { port: config.port },
  });
  process.exit(1);
}
