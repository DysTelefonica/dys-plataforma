import { existsSync } from "node:fs";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import {
  contenidoFichero,
  escribirSinSobrescribir,
  leerIdentificadores,
} from "./identificadores.js";

/*
 * Escribe un fichero con el identificador y el correo de cada persona con cuenta en la Lanzadera, para comprobar
 * identidades cuando las respuestas del catálogo pasan de una aplicación a otra. El identificador es el que lleva
 * el pase en `sub` (el de `tbusuariosaplicaciones`), no el de la cuenta. Solo lee, en una transacción de solo
 * lectura, y nunca sobrescribe un fichero. La salida son solo recuentos: ni correos ni nombres.
 * Uso: node dist/server/identificadores-cli.js <fichero.json>
 */
const [ruta, ...sobran] = process.argv.slice(2);
if (!ruta || sobran.length > 0) {
  console.error("identificadores: uso incorrecto. Uso: identificadores-cli.js <fichero.json>");
  process.exit(2);
}
if (existsSync(ruta)) {
  console.error("identificadores: rechazado. El fichero ya existe y no se sobrescribe.");
  process.exit(1);
}

/** Solo la clase y el código (SQLSTATE o del sistema): el mensaje podría llevar datos. */
const describir = (error: unknown): string => {
  const clase = error instanceof Error ? error.constructor.name : typeof error;
  const codigo = (error as { code?: unknown } | null)?.code;
  return typeof codigo === "string" ? `${clase}, código ${codigo}` : clase;
};

const db = createDb(loadDatabaseUrl());
try {
  const { personas, sinRegistro, inactivas, repetidas } = await leerIdentificadores(db);
  if (repetidas > 0) {
    console.error(
      `identificadores: rechazado. ${repetidas} persona(s) con cuenta tienen el correo repetido en el legacy; no se escribe ningún fichero. Tampoco reciben pase.`,
    );
    process.exitCode = 1;
  } else {
    await escribirSinSobrescribir(ruta, contenidoFichero(personas));
    console.log(
      `identificadores: ${personas.length} persona(s) en el fichero, de ellas ${inactivas} inactiva(s) en el legacy; ${sinRegistro} con cuenta y sin registro en el legacy, que no constan.`,
    );
  }
} catch (error) {
  console.error(`identificadores: error (${describir(error)}).`);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
