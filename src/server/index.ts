import { join } from "node:path";
import { crearAlmacenAnexos } from "./almacen-anexos/index.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { createLogger } from "./logging/index.js";

const config = loadConfig();
const logger = createLogger({
  serviceName: config.serviceName,
  environment: config.serviceEnv,
  version: config.commit,
  level: config.logLevel,
});

const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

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
  carpetaEntradaE2E: config.carpetaEntradaE2E,
  almacenAnexos: crearAlmacenAnexos(config.anexos),
  logger,
});
app.addHook("onClose", async () => {
  logger.info("service.stop", "Closing database pool and stopping server");
  await db.destroy();
});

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
