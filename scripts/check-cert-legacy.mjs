// Compuerta determinista de protección de la certificación legacy.
// Si una PR toca la estructura o los permisos legacy certificados, exige una entrada de
// autorización de SANEAMIENTO cuyo head_sha sea exactamente la cabeza de la PR.
// Primera entrega en modo de ensayo (CERT_LEGACY_MODO=ensayo): marca pero no falla.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Rutas cuya edición cambia estructura o permisos legacy certificados. */
export const RUTAS_PROTEGIDAS = [
  "apps/*/src/server/**/*legacy*.ts",
  "apps/*/src/server/migrations/**",
  "apps/*/tests/fixtures/esquema-legacy.json",
  "apps/*/config/permisos-rol.sql",
  "apps/*/scripts/cert/grants-web.sql",
  "docs/**/ddl-*.sql",
  "scripts/check-cert-legacy.mjs",
  "scripts/autorizaciones-saneamiento.json",
];

const TEXTO_PASE = "exige pase de SANEAMIENTO (coordinación, sesión 01a2c65e)";

/** Convierte un glob con `**` y `*` en expresión regular sobre rutas con `/`. */
function globARegex(glob) {
  const partes = glob
    .split("/")
    .map((segmento) => {
      if (segmento === "**") return "**";
      return segmento.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
    });
  let regex = "^";
  for (let i = 0; i < partes.length; i += 1) {
    const parte = partes[i];
    const ultimo = i === partes.length - 1;
    if (parte === "**") {
      regex += ultimo ? ".*" : "(?:[^/]+/)*";
    } else {
      regex += parte + (ultimo ? "" : "/");
    }
  }
  return new RegExp(regex + "$");
}

/** Devuelve true si la ruta coincide con el glob. */
export function coincideGlob(glob, ruta) {
  return typeof glob === "string" && globARegex(glob).test(ruta);
}

/** Rutas protegidas dentro de la lista de ficheros cambiados. */
export function rutasProtegidasTocadas(ficherosCambiados) {
  return ficherosCambiados.filter((f) => RUTAS_PROTEGIDAS.some((g) => coincideGlob(g, f)));
}

/** Entradas válidas del registro: glob que cubre la ruta, head_sha igual y autorizada_por saneamiento. */
function autorizacionValida(autorizaciones, ruta, headSha) {
  return autorizaciones.find(
    (a) =>
      a &&
      a.autorizada_por === "saneamiento" &&
      typeof a.motivo === "string" &&
      a.motivo.trim() !== "" &&
      a.head_sha === headSha &&
      coincideGlob(a.ruta_glob, ruta),
  );
}

/** Evalúa la compuerta sin tocar git ni el disco. Devuelve `{ exit, lineas }`. */
export function comprobarCertLegacy({ ficherosCambiados, headSha, autorizaciones, modo = "fail-closed" }) {
  const ensayo = modo === "ensayo";
  const prefijo = ensayo ? "[ENSAYO] " : "";
  const lineas = [];
  const resultado = (exit) => ({ exit: ensayo ? 0 : exit, lineas });

  if (
    !Array.isArray(ficherosCambiados) ||
    ficherosCambiados.length === 0 ||
    !headSha ||
    !Array.isArray(autorizaciones)
  ) {
    lineas.push(`${prefijo}Certificación legacy: no se puede medir el diff o el registro de autorizaciones.`);
    return resultado(1);
  }

  const tocadas = rutasProtegidasTocadas(ficherosCambiados);
  if (tocadas.length === 0) {
    lineas.push("Certificación legacy: sin cambios en rutas protegidas.");
    return resultado(0);
  }

  const sinAutorizar = [];
  const usadas = [];
  for (const ruta of tocadas) {
    const entrada = autorizacionValida(autorizaciones, ruta, headSha);
    if (entrada) usadas.push({ ruta, entrada });
    else sinAutorizar.push(ruta);
  }
  for (const { ruta, entrada } of usadas) {
    lineas.push(
      `Certificación legacy: ${ruta} autorizada por '${entrada.ruta_glob}' (${entrada.head_sha}): ${entrada.motivo}`,
    );
  }
  if (sinAutorizar.length === 0) return resultado(0);

  for (const ruta of sinAutorizar) lineas.push(`${prefijo}FICHERO PROTEGIDO: ${ruta}`);
  lineas.push(
    `${prefijo}El cambio de estructura o permisos legacy certificados ${TEXTO_PASE}.`,
  );
  return resultado(2);
}

function git(raiz, args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function medir(raiz, base, propuesta) {
  const candidatas = [base, propuesta].filter(Boolean);
  for (const candidata of candidatas) {
    try {
      git(raiz, ["rev-parse", "--verify", `${candidata}^{commit}`]);
      const salida = git(raiz, ["diff", "--name-only", `${candidata}...HEAD`]);
      const ficheros = salida ? salida.split(/\r?\n/).filter(Boolean) : [];
      return { ficheros, headSha: git(raiz, ["rev-parse", "HEAD"]) };
    } catch {
      // Prueba con la siguiente base; si ninguna sirve se informa como no medible.
    }
  }
  return { ficheros: null, headSha: "" };
}

function leerAutorizaciones(ruta) {
  if (!existsSync(ruta)) return null;
  try {
    const datos = JSON.parse(readFileSync(ruta, "utf8"));
    return Array.isArray(datos) ? datos : null;
  } catch {
    return null;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = process.env.CERT_LEGACY_RAIZ
    ? resolve(process.env.CERT_LEGACY_RAIZ)
    : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const modo = process.env.CERT_LEGACY_MODO === "ensayo" ? "ensayo" : "fail-closed";
  const base = process.env.CERT_LEGACY_BASE || process.env.GITHUB_BASE_REF || "";
  const antes = process.env.GITHUB_EVENT_BEFORE && !/^0+$/.test(process.env.GITHUB_EVENT_BEFORE)
    ? process.env.GITHUB_EVENT_BEFORE
    : "";
  const propuesta = base ? `origin/${base}` : antes;
  let medicion;
  try {
    medicion = medir(raiz, base, propuesta);
  } catch {
    medicion = { ficheros: null, headSha: "" };
  }
  const registro = process.env.CERT_LEGACY_AUTORIZACIONES || join(raiz, "scripts/autorizaciones-saneamiento.json");
  const { exit, lineas } = comprobarCertLegacy({
    ficherosCambiados: medicion.ficheros,
    headSha: medicion.headSha,
    autorizaciones: leerAutorizaciones(registro),
    modo,
  });
  for (const linea of lineas) console.error(linea);
  process.exit(exit);
}
