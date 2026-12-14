import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { sembrar } from "./seed-datos.js";

// La imagen de producción incluye este script: solo corre si se pide de forma explícita.
if (process.env.ALLOW_DEV_SEED !== "1") {
  console.error(
    "seed: rechazado. Siembra expedientes sintéticos en expedientes_legacy; solo para local y pruebas. Define ALLOW_DEV_SEED=1 para ejecutarlo.",
  );
  process.exit(1);
}

const db = createDb(loadConfig().databaseUrl);
try {
  await sembrar(db);
  console.log("seed: expedientes sintéticos listos");
} finally {
  await db.destroy();
}
