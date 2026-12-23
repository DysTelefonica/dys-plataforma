import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { sembrar } from "./seed-datos.js";

// La imagen de producción incluye este script: solo corre si se pide de forma explícita.
if (process.env.ALLOW_DEV_SEED !== "1") {
  console.error(
    "seed: rechazado. Siembra usuarios sintéticos con contraseña conocida; solo para local y pruebas. Define ALLOW_DEV_SEED=1 para ejecutarlo.",
  );
  process.exit(1);
}

const db = createDb(loadDatabaseUrl());
try {
  await sembrar(db);
  console.log("seed: usuarios y aplicaciones sintéticos listos");
} finally {
  await db.destroy();
}
