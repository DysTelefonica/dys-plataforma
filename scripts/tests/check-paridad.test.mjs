import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Cada caso monta un repositorio temporal con una copia del script y ejecuta su línea de comandos.
const GUION = resolve(dirname(fileURLToPath(import.meta.url)), "../check-paridad.mjs");
const LEGACY = "Form_Prueba.cls:12 @ 1.0";
const FICHERO = "apps/demo/paridad.json";
const UNO = "ABC-001/uno";
const DOS = "ABC-001/dos";

const probado = (...pruebas) => ({ legacy: LEGACY, pruebas });
const pendiente = (n) => ({ legacy: LEGACY, pendiente: n });
/** `{ "ABC-001/uno": {...} }` → contenido de paridad.json. */
function paridad(comportamientos, extra = {}) {
  const funciones = {};
  for (const [clave, valor] of Object.entries(comportamientos)) {
    const [id, nombre] = clave.split("/");
    funciones[id] ??= { comportamientos: {} };
    funciones[id].comportamientos[nombre] = valor;
  }
  return { huella: "h1", funciones, ...extra };
}
const catalogo = (...ids) => ({ huella: "h1", funciones: ids.map((id) => ({ id })) });
const BASE = paridad({ [UNO]: probado("servidor", "navegador"), [DOS]: pendiente(371) });

/** Ficheros de prueba que llevan las etiquetas dadas: de Vitest (servidor) y de Playwright (navegador). */
const enVitest = (...claves) => `import { test } from "vitest";\n${claves.map((c) => `test("[${c}] x", f);\n`).join("")}`;
const enPlaywright = (...claves) => enVitest(...claves).replace("vitest", "@playwright/test");
const ETIQUETADOS = {
  "apps/demo/tests/base.test.ts": enVitest(UNO),
  "apps/demo/uat/base.spec.ts": enPlaywright(UNO),
};

function escribir(raiz, ficheros) {
  for (const [ruta, contenido] of Object.entries(ficheros)) {
    const destino = join(raiz, ruta);
    if (contenido === null) {
      rmSync(destino);
      continue;
    }
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, typeof contenido === "string" ? contenido : JSON.stringify(contenido, null, 2));
  }
}

/** Cambia el árbol de trabajo de un repositorio ya montado: crear uno por caso es lento en Windows. */
function con(raiz, ficheros) {
  escribir(raiz, ficheros);
  return raiz;
}

function git(raiz, ...args) {
  return execFileSync(
    "git",
    ["-c", "user.name=Prueba", "-c", "user.email=prueba@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

/** Repositorio con `base` y `cambios` (ruta → contenido, o null para borrar) en un commit posterior. */
function repositorio(t, cambios = {}, base = { [FICHERO]: BASE }) {
  const raiz = mkdtempSync(join(tmpdir(), "paridad-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "scripts"));
  copyFileSync(GUION, join(raiz, "scripts/check-paridad.mjs"));
  git(raiz, "init", "-q", "-b", "main");
  escribir(raiz, { "apps/servicios-comunes/catalogo/demo.json": catalogo("ABC-001"), ...ETIQUETADOS, ...base });
  git(raiz, "add", "-A");
  git(raiz, "commit", "-qm", "base");
  escribir(raiz, cambios);
  git(raiz, "add", "-A");
  git(raiz, "commit", "-qm", "cambio", "--allow-empty");
  return raiz;
}

function ejecutar(raiz, { args = [], entorno = {} } = {}) {
  const env = { ...process.env };
  env.PARIDAD_MODO = "exigente";
  const r = spawnSync(process.execPath, ["scripts/check-paridad.mjs", ...args], {
    cwd: raiz,
    encoding: "utf8",
    env: { ...env, ...entorno },
  });
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

function pasa(raiz, opciones) {
  const r = ejecutar(raiz, opciones);
  assert.equal(r.codigo, 0, r.salida);
  assert.doesNotMatch(r.salida, /::error/);
  return r.salida;
}
function falla(raiz, patron, opciones) {
  const r = ejecutar(raiz, opciones);
  assert.equal(r.codigo, 1, r.salida);
  assert.match(r.salida, patron);
  return r.salida;
}
function errorInterno(raiz, patron, opciones) {
  for (const PARIDAD_MODO of ["exigente", ""]) {
    const r = ejecutar(raiz, { ...opciones, entorno: { ...opciones?.entorno, PARIDAD_MODO } });
    assert.equal(r.codigo, 2, r.salida);
    assert.match(r.salida, patron);
  }
}

test("pasa con el fichero correcto y calcula el estado de cada función", (t) => {
  const datos = paridad({
    "ABC-001/uno": probado("servidor", "navegador"),
    "ABC-002/uno": probado("servidor"),
    "ABC-003/uno": probado("navegador"),
    "ABC-003/dos": pendiente(5),
    "ABC-004/uno": pendiente(5),
  });
  const ficheros = {
    "apps/servicios-comunes/catalogo/demo.json": catalogo("ABC-001", "ABC-002", "ABC-003", "ABC-004"),
    [FICHERO]: datos,
    "apps/demo/tests/base.test.ts": enVitest("ABC-001/uno", "ABC-002/uno"),
    "apps/demo/uat/base.spec.ts": enPlaywright("ABC-001/uno", "ABC-003/uno"),
  };
  const salida = pasa(repositorio(t, {}, ficheros));
  assert.match(salida, /ABC-001: hecha/);
  assert.match(salida, /ABC-002: parcial/); // R7: sin prueba de navegador nunca está hecha
  assert.match(salida, /ABC-003: parcial/);
  assert.match(salida, /ABC-004: pendiente/);
});

test("sin ningún paridad.json pasa y lo dice", (t) => {
  assert.match(pasa(repositorio(t, {}, {})), /Ninguna aplicación tiene paridad\.json/);
});

test("el resultado no depende de CRLF ni del orden del fichero", (t) => {
  const alReves = paridad({ [DOS]: pendiente(371), [UNO]: probado("servidor", "navegador") });
  const normal = pasa(repositorio(t));
  const crlf = pasa(repositorio(t, { [FICHERO]: JSON.stringify(alReves, null, 2).replaceAll("\n", "\r\n") }));
  assert.equal(crlf, normal);
});

test("R1: las funciones son las del catálogo y la huella coincide", (t) => {
  const CATALOGO = "apps/servicios-comunes/catalogo/demo.json";
  const raiz = repositorio(t);
  falla(con(raiz, { [CATALOGO]: catalogo("ABC-001", "ABC-002") }), /\[R1\] ABC-002: .*falta/);
  falla(con(raiz, { [CATALOGO]: catalogo("ABC-002") }), /\[R1\] ABC-001: .*no está en el catálogo/);
  falla(con(raiz, { [CATALOGO]: { ...catalogo("ABC-001"), huella: "h2" } }), /\[R1\].*huella/);
  falla(con(raiz, { [CATALOGO]: catalogo("ABC-001", "ABC-001") }), /\[R1\].*repetid/);
  falla(con(raiz, { [CATALOGO]: catalogo() }), /\[R1\].*catálogo/);
  falla(con(raiz, { [CATALOGO]: null }), /\[R1\].*no se puede leer/);
});

test("R1: el catálogo se puede indicar en el fichero, siempre en la carpeta de catálogos", (t) => {
  const conCatalogo = (ruta) => paridad({ [UNO]: pendiente(1) }, { catalogo: ruta });
  const otro = { "apps/servicios-comunes/catalogo/otro.json": catalogo("ABC-001") };
  pasa(repositorio(t, {}, { ...otro, [FICHERO]: conCatalogo("apps/servicios-comunes/catalogo/otro.json") }));
  // Un catálogo recortado, con su huella, que está en el repositorio pero fuera de esa carpeta.
  const RECORTADO = "apps/demo/recortado.json";
  const raiz = repositorio(t, {}, { [RECORTADO]: catalogo("ABC-001") });
  const rodeo = `apps/servicios-comunes/catalogo/../../../${RECORTADO}`;
  for (const ruta of [RECORTADO, rodeo, "../fuera.json", "/tmp/fuera.json", 7]) {
    falla(con(raiz, { [FICHERO]: conCatalogo(ruta) }), /\[R1\].*catalogo/);
  }
});

test("R2: cada comportamiento lleva legacy y, o pruebas, o pendiente", (t) => {
  const casos = [
    [{ legacy: LEGACY }, /\[R2\] ABC-001\/uno/],
    [{ legacy: LEGACY, pruebas: ["servidor"], pendiente: 3 }, /\[R2\] ABC-001\/uno/],
    [{ pruebas: ["servidor"] }, /\[R2\] ABC-001\/uno: .*legacy/],
    [{ ...probado("servidor"), legacy: "Form_Prueba.cls" }, /legacy/],
    [{ ...probado("servidor"), legacy: "Form_Prueba.cls:12 @ " }, /legacy/],
    [{ ...probado("servidor"), legacy: "Form_Prueba.cls:0 @ 1.0" }, /legacy/],
    [probado(), /pruebas/],
    [probado("manual"), /pruebas/],
    [probado("servidor", "servidor"), /pruebas/],
    [pendiente("371"), /pendiente/],
    [pendiente(0), /pendiente/],
    [{ ...pendiente(3), estado: "hecha" }, /estado/],
    [null, /\[R2\] ABC-001\/uno/],
  ];
  const raiz = repositorio(t, {}, {});
  for (const [valor, patron] of casos) falla(con(raiz, { [FICHERO]: paridad({ [UNO]: valor }) }), patron);
});

test("R2: ni comportamientos vacíos, ni estado escrito a mano, ni campos desconocidos, ni claves repetidas", (t) => {
  const raiz = repositorio(t, {}, {});
  const escrito = (contenido) => con(raiz, { [FICHERO]: contenido });
  const comportamientos = { uno: pendiente(1) };
  falla(escrito({ huella: "h1", funciones: { "ABC-001": { comportamientos: {} } } }), /\[R2\] ABC-001: .*ningún/);
  falla(escrito({ huella: "h1", funciones: { "ABC-001": {} } }), /\[R2\] ABC-001/);
  falla(escrito({ huella: "h1", funciones: { "ABC-001": { estado: "hecha", comportamientos } } }), /\[R2\] ABC-001: .*estado/);
  falla(escrito({ huella: "h1", funciones: { "abc-001": { comportamientos } } }), /\[R2\] abc-001/);
  falla(escrito({ huella: "h1", funciones: { "ABC-001": { comportamientos: { Uno: pendiente(1) } } } }), /\[R2\] ABC-001\/Uno/);
  falla(escrito(paridad({ [UNO]: pendiente(1) }, { version: 1 })), /\[R2\].*version/);
  falla(escrito("{ roto"), /\[R2\].*no se puede leer/);
  falla(escrito("[]"), /\[R2\]/);
  const texto = JSON.stringify(paridad({ [UNO]: pendiente(1) }));
  falla(escrito(texto.replace('"uno":', '"uno":{"legacy":"x"},"\\u0075no":')), /\[R2\].*repetida.*uno/);
});

test("cada tipo de prueba declarado necesita su etiqueta en un fichero de pruebas de ese tipo", (t) => {
  const SERVIDOR = "apps/demo/tests/base.test.ts";
  const NAVEGADOR = "apps/demo/uat/base.spec.ts";
  const raiz = repositorio(t);
  pasa(raiz);
  const sinServidor = [
    enVitest(),
    enPlaywright(UNO), // no es de Vitest
    `${enPlaywright(UNO)}// from "vitest"`,
    `${enVitest()}// test("[${UNO}] x", f);`,
    `${enVitest()}/* l'x\n test("[${UNO}] x", f); */`,
    `${enVitest()}const url = "https://example.test"; // [${UNO}]`,
  ];
  for (const codigo of sinServidor) falla(con(raiz, { [SERVIDOR]: codigo }), /\[R3\] ABC-001\/uno: .*servidor/);
  // Los `//` y `/*` de dentro de una cadena no abren un comentario.
  const cadenas = `import { test } from "vitest";\nconst a = ["https://example.test", '**/x/*']; test(\`[${UNO}] x\`, f); // */`;
  pasa(con(raiz, { [SERVIDOR]: cadenas }));
  for (const codigo of [enPlaywright(), enVitest(UNO), `${enPlaywright()}// [${UNO}]`]) {
    falla(con(raiz, { [NAVEGADOR]: codigo }), /\[R3\] ABC-001\/uno: .*navegador/);
  }
  // Un fichero que no es de pruebas no cuenta.
  falla(con(raiz, { [NAVEGADOR]: null, "apps/demo/src/web/a.ts": enPlaywright(UNO) }), /\[R3\] ABC-001\/uno: .*navegador/);
});

test("R4: una etiqueta que no existe en el fichero falla, aunque solo cambien mayúsculas o espacios", (t) => {
  const SPEC = "apps/demo/tests/a.test.ts";
  const raiz = repositorio(t, { [SPEC]: 'test("[ABC-001/uno] x", f);' });
  pasa(raiz);
  for (const mala of ["[ABC-001/otro]", "[abc-001/uno]", "[ABC-001/Uno]", "[ABC-001 / uno]", "[ABC-009/uno]", "[ABC-001/${x}]"]) {
    const salida = falla(con(raiz, { [SPEC]: `test("${mala} x", f);` }), /\[R4\]/);
    assert.ok(salida.includes(SPEC) && salida.includes(mala), salida);
  }
});

test("R7: un fichero con etiqueta de navegador no puede interceptar peticiones", (t) => {
  const SPEC = "apps/demo/uat/a.spec.ts";
  const raiz = repositorio(t);
  const spec = (codigo, clave = UNO) => con(raiz, { [SPEC]: `test("[${clave}] x", async ({ page }) => { ${codigo} });` });
  pasa(spec('await page.goto("/");'));
  pasa(spec('await page.route("**/api/x", f);', DOS)); // pendiente: no cuenta como prueba
  const intercepta = ['page.route("**/api/x", f)', "p\n  .route(RUTA, f)", 'context.routeFromHAR("a.har")', 'page.routeWebSocket("/x", f)'];
  for (const codigo of intercepta) falla(spec(codigo), /file=apps\/demo\/uat\/a\.spec\.ts::\[R7\] ABC-001\/uno/);
  // En una prueba de Vitest, `.route(` es del servidor y no de Playwright.
  pasa(repositorio(t, { "apps/demo/tests/a.test.ts": `import { test } from "vitest";\ntest("[${UNO}] x", () => app.route({}));` }));
});

test("modo: en aviso informa y sale con 0; un modo o un argumento desconocido es un error", (t) => {
  const raiz = repositorio(t, { [FICHERO]: paridad({ [UNO]: probado("manual") }) });
  for (const PARIDAD_MODO of ["", "ensayo"]) {
    assert.match(pasa(raiz, { entorno: { PARIDAD_MODO } }), /::warning file=.*\[R2\] ABC-001\/uno/);
  }
  errorInterno(raiz, /inventada/, { args: ["--inventada"] });
  const { codigo, salida } = ejecutar(raiz, { entorno: { PARIDAD_MODO: "Exigente" } });
  assert.equal(codigo, 2);
  assert.match(salida, /PARIDAD_MODO/);
});
