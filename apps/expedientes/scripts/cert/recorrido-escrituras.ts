import { ejecutarRecorrido, exigirApplicationName } from "./recorrido.js";

/*
 * Recorrido de certificación de las escrituras (véase `recorrido.ts`). Uso:
 *   pnpm cert:recorrido
 * con, en el entorno y las dos con `?application_name=expedientes-web-cert`:
 *   DATABASE_URL          el rol de la web (la API del recorrido), con solo los GRANT de scripts/cert/grants-web.sql;
 *   CERT_PROPIETARIO_URL  el dueño del ensayo (migraciones, filas propias en otras aplicaciones, limpieza, garantías).
 * Código de salida: 0 si pasan todas las comprobaciones; 1 si alguna falla o se interrumpe; 2 si no se puede empezar
 * (falta una de las dos URL o alguna sin application_name; no hay caída a una sola conexión). No imprime nunca las URL
 * ni las claves.
 *
 * `CERT_BASE_DESECHABLE=1` solo lo pone la prueba de la base desechable: añade la matrícula automática T-AUT-NNN de
 * EXP-104, que contra el ensayo no se prueba (SANEAMIENTO, L3 de odd/tasks/recorrido-otras-aplicaciones.md).
 */
const url = process.env.DATABASE_URL;
const urlPropietario = process.env.CERT_PROPIETARIO_URL;
try {
  if (!url) throw new Error("DATABASE_URL no está definida.");
  exigirApplicationName(url);
  if (!urlPropietario) {
    throw new Error(
      "CERT_PROPIETARIO_URL no está definida: el recorrido necesita la credencial del dueño del ensayo además del rol de la web (DATABASE_URL); no se ejecuta con una sola conexión.",
    );
  }
  exigirApplicationName(urlPropietario, "CERT_PROPIETARIO_URL");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 2;
}

if (url && urlPropietario && process.exitCode !== 2) {
  const resultado = await ejecutarRecorrido(url, urlPropietario, (linea) => console.log(linea), {
    tAut: process.env.CERT_BASE_DESECHABLE === "1",
  });
  const ok = resultado.total > 0 && resultado.pasan === resultado.total && !resultado.interrumpido;
  process.exitCode = ok ? 0 : 1;
}
