import { join } from "node:path";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";

const config = loadConfig();
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const app = await buildApp({
  commit: config.commit,
  db: createDb(config.databaseUrl),
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
  entorno: config.entorno,
});
await app.listen({ port: config.port, host: "0.0.0.0" });
