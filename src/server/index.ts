import { join } from "node:path";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const webRoot =
  process.env.NODE_ENV === "production" ? join(import.meta.dirname, "..", "web") : undefined;

const app = await buildApp({ commit: config.commit, webRoot });
await app.listen({ port: config.port, host: "0.0.0.0" });
