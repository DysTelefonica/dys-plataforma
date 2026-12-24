import {
  activarClaves,
  crearClaves,
  ErrorDeClaves,
  prepararClaves,
  retirarClaves,
} from "./pase-claves.js";

/*
 * Crea y rota las claves del pase en la carpeta PASE_CLAVES. Sin argumentos crea la primera; para rotar, en este
 * orden: --preparar, --activar y --retirar. Escribe solo el identificador de la clave, que es público.
 */
const PASOS: Record<string, (carpeta: string) => string | Promise<string>> = {
  "": crearClaves,
  "--preparar": prepararClaves,
  "--activar": activarClaves,
  "--retirar": retirarClaves,
};

const paso = PASOS[process.argv.slice(2).join(" ")];
const carpeta = process.env.PASE_CLAVES;
if (!paso || !carpeta) {
  console.error(
    "claves-pase: rechazado. Uso: claves-pase [--preparar | --activar | --retirar], con la carpeta en PASE_CLAVES.",
  );
  process.exit(1);
}
try {
  console.log(`claves-pase: hecho. Clave ${await paso(carpeta)}`);
} catch (error) {
  // De un fallo del disco solo sale su código.
  const motivo =
    error instanceof ErrorDeClaves
      ? error.message
      : `No se puede escribir en la carpeta de claves (${(error as NodeJS.ErrnoException).code}).`;
  console.error(`claves-pase: rechazado. ${motivo}`);
  process.exitCode = 1;
}
