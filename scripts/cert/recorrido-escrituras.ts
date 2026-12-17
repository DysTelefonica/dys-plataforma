import { ejecutarRecorrido, exigirApplicationName } from "./recorrido.js";

/*
 * Recorrido de certificación de las escrituras (véase `recorrido.ts`). Uso:
 *   pnpm cert:recorrido        (con DATABASE_URL en el entorno, con `?application_name=expedientes-web-cert`)
 * Código de salida: 0 si pasan todas las comprobaciones; 1 si alguna falla o se interrumpe; 2 si no se
 * puede empezar (sin DATABASE_URL o sin application_name). No imprime nunca la URL ni la clave.
 */
const url = process.env.DATABASE_URL;
try {
  if (!url) throw new Error("DATABASE_URL no está definida.");
  exigirApplicationName(url);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 2;
}

if (url && process.exitCode !== 2) {
  const resultado = await ejecutarRecorrido(url, (linea) => console.log(linea));
  const ok = resultado.total > 0 && resultado.pasan === resultado.total && !resultado.interrumpido;
  process.exitCode = ok ? 0 : 1;
}
