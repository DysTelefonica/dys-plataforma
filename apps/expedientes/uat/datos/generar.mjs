// Genera las dos webs de aceptación a partir de `casos-<parte>.json` y de la plantilla de la skill
// `feature-acceptance-uat` (repositorio access2web-blueprint, rama main):
//
//   git -C <ruta-del-blueprint> show origin/main:skills/feature-acceptance-uat/assets/uat-acceptance-web.template.html > plantilla.html
//   node uat/datos/generar.mjs plantilla.html [--parte <parte>] [--fecha AAAA-MM-DD]
//
// Las partes son las de `uat/partes.json` (registro único). Por defecto usa `--parte ficha` (escribe
// `uat-staging-<fecha>.html` y `uat-dev-<fecha>.html`); para otras partes escribe
// `uat-staging-<parte>-<fecha>.html` y `uat-dev-<parte>-<fecha>.html`. La fecha por defecto es la de hoy.
// No lee nada fuera del repositorio salvo la plantilla indicada.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = "Expedientes web";
// Sin destinatario real en el repositorio: quien envía el registro lo indica en su gestor de correo.
const DESTINATARIO = "";

const carpeta = dirname(fileURLToPath(import.meta.url));
// Las webs generadas se escriben en uat/.resultados (no versionado); los casos y el registro de partes viven en uat/ y uat/datos.
const carpetaSalida = join(carpeta, "..", ".resultados");
const PARTES = JSON.parse(readFileSync(join(carpeta, "..", "partes.json"), "utf8"));
const hoyEnMadrid = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
let rutaPlantilla;
let parteNombre = "ficha";
let FECHA = hoyEnMadrid();
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === "--parte") {
    parteNombre = process.argv[++i];
  } else if (arg === "--fecha") {
    FECHA = process.argv[++i];
  } else if (!arg.startsWith("--") && !rutaPlantilla) {
    rutaPlantilla = arg;
  } else {
    console.error(`Argumento no reconocido: ${arg}`);
    process.exit(1);
  }
}
const parte = PARTES.find((p) => p.nombre === parteNombre);
if (!rutaPlantilla || !parte || !/^\d{4}-\d{2}-\d{2}$/.test(FECHA ?? "")) {
  console.error(
    `Uso: node uat/datos/generar.mjs <plantilla.html> [--parte ${PARTES.map((p) => p.nombre).join("|")}] [--fecha AAAA-MM-DD]`,
  );
  process.exit(1);
}

const textoCasos = readFileSync(join(carpeta, parte.casos), "utf8");
const casos = JSON.parse(textoCasos);
const sha = createHash("sha256").update(textoCasos).digest("hex").slice(0, 12);
const version = `${FECHA} (${parte.casos} sha256:${sha})`;
const plantilla = readFileSync(rutaPlantilla, "utf8");

/** Cada caso en el formato de la plantilla; `ref` solo va al registro descargado, no a la tarjeta. */
const paraPlantilla = (c) => ({
  id: c.id,
  ref: c.ref,
  validador: c.audiencia,
  origen: c.origen,
  area: c.area,
  titulo: c.titulo,
  pasos: c.pasos,
  esperado: `${c.criterio} Resultado esperado: ${c.esperado}`,
});

/** Castellano de España en los textos fijos de la plantilla (que vienen en voseo). */
const PENINSULAR = [
  [
    "Validá cada prueba contra lo pactado para esta funcionalidad. Seguí los pasos, marcá si cumple o no, dejá tus observaciones y, al terminar, descargá el registro y envíanoslo por correo.",
    "Valida cada prueba contra lo pactado para esta funcionalidad. Sigue los pasos, marca si cumple o no, deja tus observaciones y, al terminar, descarga el registro y envíanoslo por correo.",
  ],
  [
    "Seguí los pasos propuestos, marcá si cumple o no, dejá la evidencia en observaciones y descargá el registro firmado.",
    "Sigue los pasos propuestos, marca si cumple o no, deja la evidencia en observaciones y descarga el registro firmado.",
  ],
  [
    "Respondé todas las pruebas y al menos un nombre para habilitar la descarga.",
    "Responde a todas las pruebas y escribe al menos un nombre para habilitar la descarga.",
  ],
  ["hasta que adjuntás el registro", "hasta que adjuntes el registro"],
  [
    'Ahora pulsá \\"Enviar por correo\\" y adjuntá el archivo descargado.',
    'Ahora pulsa \\"Enviar por correo\\" y adjunta el archivo descargado.',
  ],
  ["+ Agregar firmante", "+ Añadir firmante"],
];

/** El nombre de la aplicación en el título del documento y en el H1, como pide la plantilla. */
const TITULOS = [
  ['title: "Pruebas de aceptación (UAT)"', `title: "${APP} · Pruebas de aceptación (UAT)"`],
  [
    'title: "Validación técnica de desarrollo"',
    `title: "${APP} · Validación técnica de desarrollo"`,
  ],
];

function generar(audiencia, salida) {
  const datos = casos.filter((c) => c.audiencia === audiencia).map(paraPlantilla);
  // El comentario inicial de la plantilla (instrucciones de relleno) se conserva tal cual.
  const corte = plantilla.indexOf("<html");
  let html = plantilla.slice(corte);
  const reemplazos = [
    ["{{APP_NAME}}", APP],
    ["{{FEATURE_NAME}}", parte.funcionalidad],
    ["{{FEATURE_ID}}", parte.idFuncionalidad],
    ["{{CRITERIA_VERSION}}", version],
    ["{{STAGING_URL}}", parte.enlace],
    ["{{RECIPIENT_EMAIL}}", DESTINATARIO],
    ["{{AUDIENCE}}", audiencia],
    ["<title>Aceptación — ", `<title>${APP} · Aceptación — `],
    ...PENINSULAR,
    ...TITULOS,
  ];
  for (const [de, a] of reemplazos) html = html.split(de).join(a);

  const inicio = html.indexOf("const UAT_DATA = [");
  const fin = html.indexOf("// ====", inicio);
  if (inicio < 0 || fin < 0) throw new Error("La plantilla no tiene el bloque UAT_DATA esperado");
  const bloque = `const UAT_DATA = ${JSON.stringify(datos, null, 2)};\n`;
  html = html.slice(0, inicio) + bloque + html.slice(fin);
  if (/\{\{[A-Z_]+\}\}/.test(html)) throw new Error("Quedan marcadores sin rellenar");
  mkdirSync(carpetaSalida, { recursive: true });
  writeFileSync(join(carpetaSalida, salida), plantilla.slice(0, corte) + html);
  console.log(`${salida}: ${datos.length} casos (${audiencia})`);
}

generar("usuario", `uat-staging${parte.sufijo}-${FECHA}.html`);
generar("desarrollo", `uat-dev${parte.sufijo}-${FECHA}.html`);
