import { join } from "node:path";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";

const config = loadConfig();
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const db = createDb(config.databaseUrl);
const app = await buildApp({
  commit: config.commit,
  db,
  sessionSecret: config.sessionSecret,
  webRoot,
  trustProxy: config.trustProxy,
});
app.addHook("onClose", async () => {
  await db.destroy();
});
await app.listen({ port: config.port, host: "0.0.0.0" });
