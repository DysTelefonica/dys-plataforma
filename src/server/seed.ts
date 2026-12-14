import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { sembrar } from "./seed-datos.js";

const db = createDb(loadDatabaseUrl());
try {
  await sembrar(db);
  console.log("seed: usuarios y aplicaciones sintéticos listos");
} finally {
  await db.destroy();
}
