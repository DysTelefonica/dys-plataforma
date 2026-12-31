// El repositorio es público: ni backends ni copias de bases de datos, ni claves de conexión escritas,
// ni usuarios, contraseñas de desarrollo o direcciones de los entornos, ni en los documentos ni en el código.
// Revisa los ficheros versionados y nunca muestra el valor encontrado.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const BASE_DE_DATOS = /\.(?:accdb|accde|accdr|laccdb|mdb|mde|ldb|bak|dump|backup|sqlite3?|db)$/i;
// Por su nombre: ficheros de entorno (la plantilla es `entorno.ejemplo`), de claves y comprimidos, que no se pueden revisar.
const FICHERO_RESERVADO = /(?:^|\/)\.env(?:\.[^/]*)?$|\.(?:pem|key|p12|pfx|zip|tar|t?gz)$/i;
// Clave literal en una cadena de conexión. Se admiten variables y marcadores.
const CLAVE_CONEXION = /(?:^|[;"'\s])(?:PWD|DATABASE PASSWORD)\s*=\s*([^;"'\s`)]+)/gi;
const MARCADOR = /^(?:$|\*+|\.{3}|…|["'&+]|<|\$[a-z_{(]|%\w+%|\{+\w*\}|\[\w+\]|x{3,}$|process\.|env[.:])/i;

// En las pruebas hay contraseñas e IP inventadas: estas tres reglas no se aplican allí. Las demás, sí.
const DE_PRUEBAS = /(?:^|\/)(?:tests|__tests__|uat)\//;
const CLAVE_EN_DIRECCION = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/"'`@:]*:([^\s/"'`@]+)@/gi;
const IP_PRIVADA =
  /(?<![\d.])(?:10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2})(?![\d.])/;
const SECRETO_ESCRITO = /(?:PASSWORD|CONTRASE[NÑ]A|SECRETO?|TOKEN)["']?\s*[:=]\s*(["'`])([^"'`\s]{4,})\1/gi;
// Sin comillas solo donde el valor se escribe así: en el código sería una expresión.
// `${X:?aviso}` pide la variable; `${X:-valor}` sí escribe el valor.
const CONFIGURACION = /\.(?:ya?ml|sh|ejemplo)$|(?:^|\/)Dockerfile$/;
const SECRETO_SIN_COMILLAS = /(?:PASSWORD|CONTRASE[NÑ]A|SECRETO?|TOKEN)\s*(?::-|[:=])\s*(?!\?)(?=([^\s"'`#]{4,}))/gi;
// El nombre de una variable, una ruta y los valores de `autocomplete` no son secretos.
const NO_ES_SECRETO = /^(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|\/.*|(?:current|new)-password)$/;
const CLAVE_PRIVADA = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;
const VOLCADO = /^-- PostgreSQL database dump\b/;

// Huellas (longitud y SHA-256 de la cadena entera) de claves que no deben aparecer:
// se comparan por huella para no escribir el valor en el repositorio.
const HUELLAS_CLAVES = [
  // Vacía: las huellas se pasan por opción y no se escriben aquí.
];
const PALABRA = /[^\s"'`<>(){}[\],;:=|\\]+/g;

// Ni usuarios, ni claves de desarrollo, ni direcciones de los entornos: van en docs-local/.
// Los patrones se componen por fragmentos para que este fichero no contenga los literales que busca.
const unir = (...partes) => partes.join("");
const CLAVE_DESARROLLO = new RegExp(unir("\\bclave", "-", "ejemplo", "-\\d+\\b"), "i");
const CORREO_EJEMPLO_TEST = new RegExp(unir("@", "ejemplo", "\\.", "test", "\\b"), "i");
const CORPORATIVO = unir("tele", "fonica");
const CORREO_CORPORATIVO = new RegExp(unir("([\\w.%+-]+)@(?:[\\w-]+\\.)*", CORPORATIVO, "\\.com\\b"), "gi");
// Parte local de una persona de prueba: `prueba…`, `uat…` o `cert-…`.
const LOCAL_DE_PRUEBA = /^(?:prueba|uat|cert)(?:[.\-_%\w]*)$/i;
const DOMINIO_CORPORATIVO = new RegExp(unir("(?:^|\\.)", CORPORATIVO, "\\.com(?:\\.[a-z]{2})?$"), "i");
const URL = /\b[a-z][a-z0-9+.-]*:\/\/(?:[^/\s"'`@]*@)?([^/\s:?#"'`<>)\]@,;]+)/gi;
const DOMINIO_DE_CORREO = /[\w.%+-]@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?![\w/-])/gi;
// Hosts admitidos: locales, reservados para pruebas y documentación (RFC 2606) y los de herramientas públicas.
const HOSTS_ADMITIDOS = [
  /^(?:localhost|127\.0\.0\.1|\[?::1\]?|0\.0\.0\.0)$/,
  /(?:^|\.)(?:invalid|test|example|localhost)$/,
  /(?:^|\.)example\.(?:com|org|net)$/,
  /(?:^|\.)(?:github\.com|githubusercontent\.com|ghcr\.io|npmjs\.org|npmjs\.com|nodejs\.org|pnpm\.io|postgresql\.org|docker\.com|docker\.io|biomejs\.dev|playwright\.dev|vitest\.dev|w3\.org|schema\.org|mozilla\.org|microsoft\.com|openxmlformats\.org|python\.org|pypi\.org|json-schema\.org|gstatic\.com|googleapis\.com|worldtimeapi\.org)$/,
];
// Excepciones NOMBRADAS (fichero exacto → reglas que no se le aplican). Cada una lleva su motivo.
const EXCEPCIONES = {
  // Contiene solo el patrón del dominio de ejemplo para decidir `usuario_red`, ningún usuario (SANEAMIENTO, 2026-12-23).
  "apps/expedientes/src/server/migrations/web/0009_mapeo_lanzadera.ts": ["correo-ejemplo-prueba"],
  // Contraseña fija del PostgreSQL desechable que levantan las pruebas, solo en 127.0.0.1 y con puerto aleatorio.
  "paquetes/pruebas-pg/src/global-setup.ts": ["clave-en-direccion"],
  // Metadatos de paquetes de terceros (correo de su autor en el aviso de un paquete obsoleto).
  "pnpm-lock.yaml": ["direccion-entorno"],
};

const SOLO_LOCAL = /(?:^|\/)docs-local\/|(?:^|\/)docs\/uat\/(?:evidencias\/|ejecucion-|uat-(?:dev|staging)-)/;

// Aquí solo va código: la documentación vive en el repositorio privado (skill `documentacion-privada`).
const CARPETA_DE_DOCUMENTACION = /^(?:(?:apps|paquetes)\/[^/]+\/)?(?:docs|design|deploy|infra|odd)\//;
const DOCUMENTO = /\.(?:mdx?|docx?|xlsx?|pptx?|pdf|png|jpe?g|gif|webp)$/i;
const DOCUMENTO_ADMITIDO =
  /^(?:README|AGENTS|CLAUDE)\.md$|^\.github\/PULL_REQUEST_TEMPLATE\.md$|^(?:apps|paquetes)\/[^/]+\/README\.md$|^\.agents\/(?:skills|skills-puente)\/documentacion-privada\/|^\.agents\/skills\/contexto-proyecto\/SKILL\.md$/;
const esDocumentacion = (f) =>
  CARPETA_DE_DOCUMENTACION.test(f) || (DOCUMENTO.test(f) && !DOCUMENTO_ADMITIDO.test(f));

const huellaDe = (texto) => createHash("sha256").update(texto).digest("hex");
const hostAdmitido = (host) => {
  const h = host.toLowerCase().replace(/\.$/, "");
  // Plantillas y marcadores (`${host}`, `cdn...`) y nombres de un solo término (servicios de compose, `localhost`).
  if (/[${}%*<…]|\.\./.test(h) || !h.includes(".")) return true;
  return HOSTS_ADMITIDOS.some((p) => p.test(h));
};

/** Los motivos por los que una línea no debe subirse (sin el valor encontrado). */
function motivosDeLinea(linea, huellas, fichero) {
  const motivos = [];
  const dePruebas = DE_PRUEBAS.test(fichero);
  if (CLAVE_PRIVADA.test(linea)) motivos.push(["clave-privada", "clave privada"]);
  if (VOLCADO.test(linea)) motivos.push(["volcado", "volcado de una base de datos"]);
  if (!dePruebas) {
    if ([...linea.matchAll(CLAVE_EN_DIRECCION)].some((m) => !MARCADOR.test(m[1]))) {
      motivos.push(["clave-en-direccion", "contraseña escrita en una dirección"]);
    }
    const valores = [...linea.matchAll(SECRETO_ESCRITO)].map((m) => m[2]);
    if (CONFIGURACION.test(fichero)) valores.push(...[...linea.matchAll(SECRETO_SIN_COMILLAS)].map((m) => m[1]));
    if (valores.some((v) => !MARCADOR.test(v) && !NO_ES_SECRETO.test(v))) {
      motivos.push(["secreto-escrito", "contraseña, secreto o token escrito"]);
    }
  }
  if (CLAVE_DESARROLLO.test(linea)) motivos.push(["clave-desarrollo", "clave de desarrollo"]);
  for (const [palabra] of linea.matchAll(PALABRA)) {
    if (huellas.some((h) => h.longitud === palabra.length && h.sha256 === huellaDe(palabra))) {
      motivos.push(["clave-desarrollo", "clave de desarrollo"]);
      break;
    }
  }
  if (CORREO_EJEMPLO_TEST.test(linea)) motivos.push(["correo-ejemplo-prueba", "correo de dominio de ejemplo anterior"]);
  for (const m of linea.matchAll(CORREO_CORPORATIVO)) {
    if (!LOCAL_DE_PRUEBA.test(m[1])) {
      motivos.push(["correo-corporativo", "correo corporativo sin parte local de prueba"]);
      break;
    }
  }
  const hosts = [...linea.matchAll(URL)].map((m) => m[1]);
  for (const m of linea.matchAll(DOMINIO_DE_CORREO)) {
    if (!DOMINIO_CORPORATIVO.test(m[1])) hosts.push(m[1]);
  }
  if (hosts.some((h) => !hostAdmitido(h)) || (!dePruebas && IP_PRIVADA.test(linea))) {
    motivos.push(["direccion-entorno", "dirección de un entorno"]);
  }
  return motivos;
}

/** El texto de un fichero, también en UTF-16 o comprimido en base64; `null` si no se puede descomprimir. */
function textoDe(ruta) {
  let contenido = readFileSync(ruta);
  if (/\.gz\.b64$/i.test(ruta)) {
    try {
      contenido = gunzipSync(Buffer.from(contenido.toString("latin1"), "base64"));
    } catch {
      return null;
    }
  }
  // Sin los ceros, el texto en UTF-16 se lee igual que el demás.
  return contenido.toString("utf8").replaceAll("\0", "");
}

export function comprobarPublico(raiz, ficheros, { huellas = HUELLAS_CLAVES } = {}) {
  const infracciones = [];
  for (const fichero of ficheros) {
    if (BASE_DE_DATOS.test(fichero)) {
      infracciones.push({ fichero, motivo: "backend o copia de base de datos" });
      continue;
    }
    if (FICHERO_RESERVADO.test(fichero)) {
      infracciones.push({ fichero, motivo: "fichero de entorno, de claves o comprimido" });
      continue;
    }
    if (SOLO_LOCAL.test(fichero)) {
      infracciones.push({ fichero, motivo: "documentación que no se sube (docs-local, informes y capturas de pruebas)" });
      continue;
    }
    if (esDocumentacion(fichero)) {
      infracciones.push({ fichero, motivo: "documentación: va en el repositorio privado dys-plataforma-docs" });
      continue;
    }
    const ruta = join(raiz, fichero);
    if (!existsSync(ruta) || !statSync(ruta).isFile()) continue;
    const texto = textoDe(ruta);
    if (texto === null) {
      infracciones.push({ fichero, motivo: "comprimido que no se puede leer" });
      continue;
    }
    const exentas = EXCEPCIONES[fichero] ?? [];
    texto.split(/\r?\n/).forEach((linea, i) => {
      if ([...linea.matchAll(CLAVE_CONEXION)].some((m) => !MARCADOR.test(m[1]))) {
        infracciones.push({ fichero: `${fichero}:${i + 1}`, motivo: "clave escrita en una cadena de conexión" });
      }
      for (const [regla, motivo] of motivosDeLinea(linea, huellas, fichero)) {
        if (!exentas.includes(regla)) infracciones.push({ fichero: `${fichero}:${i + 1}`, motivo });
      }
    });
  }
  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const ficheros = execFileSync("git", ["ls-files", "-z"], { cwd: raiz, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter(Boolean);
  const infracciones = comprobarPublico(raiz, ficheros);
  for (const i of infracciones) console.error(`PÚBLICO ${i.fichero}: ${i.motivo}`);
  if (infracciones.length) process.exit(1);
  console.log(`Repositorio público: ${ficheros.length} ficheros revisados, correctos.`);
}
