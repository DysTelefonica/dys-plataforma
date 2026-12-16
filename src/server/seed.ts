import { z } from "zod";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import {
  CORREO_ADMIN_DEMO,
  CORREO_TRAMITADORA_DEMO,
  sembrarUsuarios,
  USUARIOS,
} from "./identidad/provisional/seed-usuarios.js";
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

// Correos de acceso de las dos cuentas de demostración (la tramitadora y la administradora);
// sin ellos se usan los de ejemplo. No son secretos, pero tampoco van al repositorio.
const correoTramitadora = process.env.SEED_TRAMITADORA_EMAIL?.trim().toLowerCase() || undefined;
const correoAdmin = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() || undefined;
for (const [nombre, valor, propio] of [
  ["SEED_TRAMITADORA_EMAIL", correoTramitadora, CORREO_TRAMITADORA_DEMO],
  ["SEED_ADMIN_EMAIL", correoAdmin, CORREO_ADMIN_DEMO],
] as const) {
  if (valor === undefined) continue;
  if (!z.email().safeParse(valor).success) rechazar(`${nombre} no es un correo válido.`);
  if (USUARIOS.some((u) => u.email === valor && u.email !== propio)) {
    rechazar(`${nombre} coincide con el correo de otro usuario sembrado.`);
  }
}
if (correoTramitadora !== undefined && correoTramitadora === correoAdmin) {
  rechazar("SEED_TRAMITADORA_EMAIL y SEED_ADMIN_EMAIL deben ser distintos.");
}

const db = createDb(loadDatabaseUrl());
try {
  // Los usuarios primero: la caché de entidades resuelve por ellos los nombres de los responsables.
  await sembrarUsuarios(db, seedPassword, seedAdminPassword, {
    tramitadora: correoTramitadora,
    admin: correoAdmin,
  });
  await sembrar(db);
  console.log("seed: expedientes y usuarios sintéticos listos");
} finally {
  await db.destroy();
}
