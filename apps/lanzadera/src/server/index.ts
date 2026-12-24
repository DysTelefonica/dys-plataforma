import { join } from "node:path";
import { createLogger } from "@dys/registro";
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
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const app = await buildApp({
  commit: config.commit,
  db: createDb(config.databaseUrl, { logger }),
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
  entorno: config.entorno,
  logger,
});
await app.listen({ port: config.port, host: "0.0.0.0" });
