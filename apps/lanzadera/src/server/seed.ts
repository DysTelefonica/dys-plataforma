import { z } from "zod";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { correoDeCuenta, sembrar, USUARIOS } from "./seed-datos.js";

function rechazar(motivo: string): never {
  console.error(`seed: rechazado. ${motivo}`);
  process.exit(1);
}

// La imagen de producción incluye este script: solo corre si se pide de forma explícita.
if (process.env.ALLOW_DEV_SEED !== "1") {
  rechazar(
    "Siembra personas sintéticas; solo para local y pruebas. Define ALLOW_DEV_SEED=1 para ejecutarlo.",
  );
}

// El repositorio es público: ni correos ni contraseñas de acceso se escriben en él. Llegan siempre por
// variables de entorno y sin ellas no se siembra nada.
const LONGITUD_MINIMA = 12;

function contrasena(nombre: "SEED_PASSWORD" | "SEED_ADMIN_PASSWORD"): string {
  const valor = process.env[nombre] ?? "";
  if (valor.trim().length < LONGITUD_MINIMA) {
    rechazar(`Define ${nombre} con al menos ${LONGITUD_MINIMA} caracteres.`);
  }
  return valor;
}

const personas = contrasena("SEED_PASSWORD");
const administradores = contrasena("SEED_ADMIN_PASSWORD");
if (personas === administradores) {
  rechazar("SEED_PASSWORD y SEED_ADMIN_PASSWORD deben ser distintas.");
}
const correoBase = process.env.SEED_CORREO_BASE?.trim().toLowerCase() ?? "";
if (!z.email().safeParse(correoBase).success) {
  rechazar("Define SEED_CORREO_BASE con un correo válido: de él salen los de cada cuenta.");
}

const db = createDb(loadDatabaseUrl());
try {
  // Una base con personas reales nunca se siembra: solo valen las cuentas derivadas de SEED_CORREO_BASE.
  const propias = new Set(USUARIOS.map((u) => correoDeCuenta(correoBase, u.cuenta)));
  const cuentas = await db.selectFrom("usuarios").select("email").execute();
  if (cuentas.some((c) => !propias.has(c.email))) {
    console.error(
      "seed: rechazado. La base tiene cuentas que no son suyas (personas reales): no se siembra nada.",
    );
    process.exitCode = 1;
  } else {
    await sembrar(db, { correoBase, personas, administradores });
    console.log("seed: usuarios y aplicaciones sintéticos listos");
  }
} finally {
  await db.destroy();
}
