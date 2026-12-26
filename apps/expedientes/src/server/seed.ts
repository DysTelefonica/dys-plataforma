import { z } from "zod";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import {
  BaseConDatosLegacy,
  BaseConUsuarios,
  CORREO_ADMIN_DEMO,
  CORREO_TRAMITADORA_DEMO,
  sembrarUsuarios,
  USUARIOS,
} from "./identidad/provisional/seed-usuarios.js";
import { sembrar } from "./seed-datos.js";

// La imagen de producción incluye este script: solo corre si se pide de forma explícita.
if (process.env.ALLOW_DEV_SEED !== "1") {
  console.error(
    "seed: rechazado. Siembra expedientes sintéticos en expedientes_legacy y usuarios con las contraseñas que se indiquen; solo para local y pruebas. Define ALLOW_DEV_SEED=1 para ejecutarlo.",
  );
  process.exit(1);
}

// No hay contraseña por defecto ni en local: SEED_PASSWORD es la de las tramitadoras y
// SEED_ADMIN_PASSWORD la de los administradores, y las dos son obligatorias.
const SEED_PASSWORD_MIN = 12;
function rechazar(motivo: string): never {
  console.error(`seed: rechazado. ${motivo}`);
  process.exit(1);
}

/** Lee una contraseña obligatoria del entorno; en los mensajes solo aparece su nombre, nunca su valor. */
function contrasenaObligatoria(nombre: "SEED_PASSWORD" | "SEED_ADMIN_PASSWORD"): string {
  const valor = process.env[nombre];
  if (!valor)
    rechazar(`Hay que definir ${nombre}; no se siembran usuarios sin contraseña indicada.`);
  if (valor.length < SEED_PASSWORD_MIN) {
    rechazar(`${nombre} debe tener al menos ${SEED_PASSWORD_MIN} caracteres.`);
  }
  return valor;
}

const seedPassword = contrasenaObligatoria("SEED_PASSWORD");
const seedAdminPassword = contrasenaObligatoria("SEED_ADMIN_PASSWORD");
if (seedPassword === seedAdminPassword) {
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
  // Solo se siembra una base sin usuarios: nunca se pisa a quien ya exista.
  await sembrarUsuarios(
    db,
    seedPassword,
    seedAdminPassword,
    { tramitadora: correoTramitadora, admin: correoAdmin },
    !!process.env.LANZADERA_JWKS?.trim(),
    true,
  );
  await sembrar(db);
  console.log("seed: expedientes y usuarios sintéticos listos");
} catch (error) {
  const motivo =
    error instanceof BaseConUsuarios
      ? "La base ya tiene usuarios"
      : error instanceof BaseConDatosLegacy
        ? "La base tiene datos copiados de Access"
        : undefined;
  if (motivo === undefined) throw error;
  console.error(
    `seed: rechazado. ${motivo}; la siembra solo sirve para una base vacía y no se cambia nada.`,
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
