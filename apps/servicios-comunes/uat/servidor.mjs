// El servidor compilado con un catálogo inventado: el de verdad lee siempre su carpeta `catalogo/`.
import { join } from "node:path";
import { buildApp } from "../dist/server/app.js";
import { loadConfig } from "../dist/server/config.js";

const config = loadConfig();
const app = await buildApp(config, {
  webRoot: join(import.meta.dirname, "..", "dist", "web"),
  carpetaCatalogos: process.env.UAT_CATALOGOS,
});
await app.listen({ port: config.port, host: "127.0.0.1" });
