import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { sembrarUsuarios } from "./identidad/provisional/seed-usuarios.js";
import { sembrar } from "./seed-datos.js";

// La imagen de producción incluye este script: solo corre si se pide de forma explícita.
if (process.env.ALLOW_DEV_SEED !== "1") {
  console.error(
    "seed: rechazado. Siembra expedientes sintéticos en expedientes_legacy y usuarios con contraseña conocida; solo para local y pruebas. Define ALLOW_DEV_SEED=1 para ejecutarlo.",
  );
  process.exit(1);
}

// En un host expuesto las contraseñas de los usuarios sembrados no pueden ser la constante pública.
// SEED_PASSWORD es la de las tramitadoras y SEED_ADMIN_PASSWORD la de los administradores.
const SEED_PASSWORD_MIN = 12;
const seedPassword = process.env.SEED_PASSWORD || undefined;
const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD || undefined;
const exigirContrasenas =
  process.env.NODE_ENV === "production" || process.env.SEED_REQUIRE_PASSWORD === "1";

function rechazar(motivo: string): never {
  console.error(`seed: rechazado. ${motivo}`);
  process.exit(1);
}

for (const [nombre, valor] of [
  ["SEED_PASSWORD", seedPassword],
  ["SEED_ADMIN_PASSWORD", seedAdminPassword],
] as const) {
  if (!valor && exigirContrasenas) {
    rechazar(
      `En producción (o con SEED_REQUIRE_PASSWORD=1) hay que definir ${nombre} para no usar la contraseña pública de desarrollo.`,
    );
  }
  if (valor !== undefined && valor.length < SEED_PASSWORD_MIN) {
    rechazar(`${nombre} debe tener al menos ${SEED_PASSWORD_MIN} caracteres.`);
  }
}
if (seedPassword !== undefined && seedPassword === seedAdminPassword) {
  rechazar("SEED_PASSWORD y SEED_ADMIN_PASSWORD deben ser distintas.");
}

const db = createDb(loadDatabaseUrl());
try {
  await sembrar(db);
  await sembrarUsuarios(db, seedPassword, seedAdminPassword);
  console.log("seed: expedientes y usuarios sintéticos listos");
} finally {
  await db.destroy();
}
