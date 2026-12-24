import { join } from "node:path";
import { createLogger } from "@dys/registro";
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

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  logger.info("service.start", "Server listening", {
    outcome: "success",
    details: { port: config.port, host: "0.0.0.0" },
  });
} catch (err) {
  logger.fatal("service.start", "Failed to start server", err, {
    details: { port: config.port },
  });
  process.exit(1);
}
