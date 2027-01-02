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
const CAMBIOS = "apps/demo/paridad-cambios.json";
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
const cambio = (clave, motivo = "motivo de prueba") => {
  const [funcion, comportamiento] = clave.split("/");
  return { funcion, comportamiento, motivo };
};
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

/** Repositorio con `base` en origin/main y `cambios` (ruta → contenido, o null para borrar) en un commit posterior. */
function repositorio(t, cambios = {}, base = { [FICHERO]: BASE }) {
  const raiz = mkdtempSync(join(tmpdir(), "paridad-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "scripts"));
  copyFileSync(GUION, join(raiz, "scripts/check-paridad.mjs"));
  git(raiz, "init", "-q", "-b", "main");
  escribir(raiz, { "apps/servicios-comunes/catalogo/demo.json": catalogo("ABC-001"), ...ETIQUETADOS, ...base });
  git(raiz, "add", "-A");
  git(raiz, "commit", "-qm", "base");
  git(raiz, "update-ref", "refs/remotes/origin/main", "HEAD");
  escribir(raiz, cambios);
  git(raiz, "add", "-A");
  git(raiz, "commit", "-qm", "cambio", "--allow-empty");
  return raiz;
}

function ejecutar(raiz, { args = [], entorno = {}, cuerpo, titulo = "Avanza" } = {}) {
  const env = { ...process.env };
  for (const nombre of Object.keys(env)) if (/^(?:GITHUB_|PARIDAD_)/.test(nombre)) delete env[nombre];
  Object.assign(env, { GITHUB_BASE_REF: "main", PARIDAD_MODO: "exigente" });
  if (cuerpo !== undefined) {
    const evento = join(raiz, "evento.json");
    writeFileSync(evento, JSON.stringify({ pull_request: { title: titulo, body: cuerpo } }));
    Object.assign(env, { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: evento, GITHUB_REPOSITORY: "Org/repo" });
  }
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
/** Lo que impide comprobar: en exigente falla con 2; en aviso solo avisa, porque no puede bloquear una PR. */
function errorInterno(raiz, patron, opciones) {
  for (const [PARIDAD_MODO, codigo, nivel] of [["exigente", 2, "error"], ["ensayo", 0, "warning"], ["", 0, "warning"]]) {
    const r = ejecutar(raiz, { ...opciones, entorno: { ...opciones?.entorno, PARIDAD_MODO } });
    assert.equal(r.codigo, codigo, `${PARIDAD_MODO}: ${r.salida}`);
    assert.match(r.salida, patron);
    assert.match(r.salida, new RegExp(`^::${nivel}::.*no se ha podido comprobar`, "m"));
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

test("R3 estático: cada tipo de prueba declarado necesita su etiqueta en un fichero de pruebas de ese tipo", (t) => {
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

test("R5: perder una prueba o cambiar el desglose sin declararlo falla", (t) => {
  const raiz = repositorio(t);
  const ahora = (comportamientos) => con(raiz, { [FICHERO]: paridad(comportamientos) });
  const uno = probado("servidor", "navegador");
  const dos = pendiente(371);
  falla(ahora({ [UNO]: pendiente(9), [DOS]: dos }), /\[R5\] ABC-001\/uno: .*servidor/);
  falla(ahora({ [UNO]: probado("servidor"), [DOS]: dos }), /\[R5\] ABC-001\/uno: .*navegador/);
  falla(ahora({ [DOS]: dos }), /\[R5\] ABC-001\/uno: .*desaparece/);
  falla(ahora({ [UNO]: uno }), /\[R5\] ABC-001\/dos: .*desaparece/);
  falla(ahora({ [UNO]: uno, [DOS]: dos, "ABC-001/tres": pendiente(1) }), /\[R5\] ABC-001\/tres: .*nuevo/);
  falla(ahora({ [UNO]: uno, [DOS]: pendiente(400) }), /\[R5\] ABC-001\/dos: .*371.*400/);
  falla(ahora({ [UNO]: { ...uno, legacy: "Otro.cls:1 @ 1.0" }, [DOS]: dos }), /\[R5\] ABC-001\/uno: .*legacy/);
  escribir(raiz, { "apps/demo/tests/dos.test.ts": enVitest(DOS) });
  pasa(ahora({ [UNO]: uno, [DOS]: probado("servidor") })); // avanzar no se declara
  falla(con(raiz, { [FICHERO]: null }), /\[R5\] ABC-001\/uno: .*desaparece/);
});

test("R5: quitar una función del catálogo y del fichero a la vez también se detecta", (t) => {
  const dos = { "apps/servicios-comunes/catalogo/demo.json": catalogo("ABC-001", "ABC-002") };
  const antes = paridad({ [UNO]: pendiente(1), "ABC-002/uno": probado("servidor") });
  const raiz = repositorio(
    t,
    { "apps/servicios-comunes/catalogo/demo.json": catalogo("ABC-001"), [FICHERO]: paridad({ [UNO]: pendiente(1) }) },
    { ...dos, [FICHERO]: antes },
  );
  falla(raiz, /\[R5\] ABC-002\/uno: .*desaparece/);
});

test("R5: declarado con motivo pasa con un aviso destacado; sin motivo, sobrante o repetido falla", (t) => {
  const sinUno = paridad({ [UNO]: pendiente(9), [DOS]: pendiente(371) });
  const raiz = repositorio(t);
  const declara = (cambios, datos = sinUno) => con(raiz, { [FICHERO]: datos, [CAMBIOS]: { cambios } });
  assert.match(pasa(declara([cambio(UNO)])), /::warning file=apps\/demo\/paridad-cambios\.json::.*ABC-001\/uno.*motivo de prueba/);
  falla(declara([cambio(UNO), cambio(DOS)]), /\[R5\] ABC-001\/dos: .*no corresponde/);
  falla(declara([cambio(UNO)], BASE), /\[R5\] ABC-001\/uno: .*no corresponde/);
  falla(declara([cambio(DOS)]), /\[R5\] ABC-001\/uno: .*sin declarar/);
  falla(declara([cambio(UNO, "a"), cambio(UNO, "b")]), /\[R5\].*repetida/);
  falla(declara([cambio(UNO, " ")]), /\[R5\].*motivo/);
  falla(declara([{ ...cambio(UNO), aprobado: true }]), /\[R5\].*aprobado/);
  falla(con(raiz, { [FICHERO]: sinUno, [CAMBIOS]: "{" }), /\[R5\].*no se puede leer/);
  // El motivo no puede inyectar otra orden de GitHub.
  assert.doesNotMatch(pasa(declara([cambio(UNO, "a\n::stop-commands::b")])), /^::stop/m);
});

test("R5: una declaración que ya estaba en la base ni sobra ni autoriza un cambio nuevo", (t) => {
  const base = { [FICHERO]: BASE, [CAMBIOS]: { cambios: [cambio(UNO)] } };
  const sinUno = paridad({ [UNO]: pendiente(9), [DOS]: pendiente(371) });
  pasa(repositorio(t, {}, base));
  falla(repositorio(t, { [FICHERO]: sinUno }, base), /\[R5\] ABC-001\/uno: .*sin declarar/);
  const nueva = { cambios: [cambio(UNO), cambio(UNO, "segunda vez")] };
  pasa(repositorio(t, { [FICHERO]: sinUno, [CAMBIOS]: nueva }, base));
});

test("R5: primera adopción correcta; sin base de Git es un error, no «sin cambios»", (t) => {
  pasa(repositorio(t, { [FICHERO]: BASE }, {}));
  const raiz = repositorio(t);
  errorInterno(raiz, /base/, { entorno: { GITHUB_BASE_REF: "no-existe" } });
  errorInterno(raiz, /base/, { entorno: { GITHUB_BASE_REF: "" } });
  git(raiz, "checkout", "-q", "--orphan", "sin-historia");
  git(raiz, "commit", "-qm", "otra historia");
  errorInterno(raiz, /base/);
});

test("R5: compara con el punto de partida de la PR, no con la punta de la base", (t) => {
  const raiz = repositorio(t, { [FICHERO]: paridad({ [UNO]: pendiente(371) }) }, { [FICHERO]: paridad({ [UNO]: pendiente(371) }) });
  const pr = git(raiz, "rev-parse", "HEAD");
  git(raiz, "checkout", "-q", "-b", "avanza", "origin/main");
  escribir(raiz, { [FICHERO]: paridad({ [UNO]: probado("servidor") }) });
  git(raiz, "commit", "-qam", "la base avanza");
  git(raiz, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(raiz, "checkout", "-q", pr);
  pasa(raiz);
});

test("en un push compara con el commit anterior del evento", (t) => {
  const raiz = repositorio(t, { [FICHERO]: paridad({ [DOS]: pendiente(371) }) });
  const evento = join(raiz, "evento.json");
  const push = { entorno: { GITHUB_BASE_REF: "", GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: evento } };
  writeFileSync(evento, JSON.stringify({ before: git(raiz, "rev-parse", "HEAD~1") }));
  falla(raiz, /\[R5\] ABC-001\/uno/, push);
  writeFileSync(evento, JSON.stringify({ before: "0".repeat(40) }));
  errorInterno(raiz, /base/, push);
});

test("R6: no se puede cerrar una issue con comportamientos pendientes", (t) => {
  const raiz = repositorio(t);
  const cierran = ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved"]
    .map((palabra) => `${palabra} #371`)
    .concat([
      "CLOSES: #371",
      "Closes #1, fixes #371",
      "Closes org/REPO#371",
      "closes GH-371",
      "Resolves https://github.com/org/repo/issues/371",
      "texto\r\n- **Closes** #371\r\n",
    ]);
  for (const cuerpo of cierran) falla(raiz, /\[R6\] ABC-001\/dos: .*#371/, { cuerpo });
  const noCierran = [null, "", "Avanza #371", "Closes #3710", "Closes #37", "Closes otra/repo#371", "hotfix #371"];
  noCierran.push("Closes https://github.com/otra/repo/issues/371");
  for (const cuerpo of noCierran) pasa(raiz, { cuerpo });
});

test("R6: también cuentan el título y los mensajes de los commits de la PR", (t) => {
  const raiz = repositorio(t);
  falla(raiz, /\[R6\] ABC-001\/dos: .*#371.*título/, { cuerpo: null, titulo: "Fixes #371" });
  // La base también cierra la issue; la PR la incorpora con una fusión y ese commit no es suyo.
  const pr = git(raiz, "rev-parse", "HEAD");
  git(raiz, "checkout", "-q", "-b", "base", "origin/main");
  git(raiz, "commit", "-qm", "closes #371 desde la base", "--allow-empty");
  git(raiz, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(raiz, "checkout", "-q", "-b", "rama", pr);
  git(raiz, "merge", "-q", "--no-ff", "-m", "trae la base", "base");
  pasa(raiz, { cuerpo: "" });
  // Commit propio, detrás de otro y del commit de fusión sintético de GitHub Actions, con la base ya avanzada.
  git(raiz, "commit", "-qm", "avanza\n\nCloses #371", "--allow-empty");
  git(raiz, "commit", "-qm", "otro", "--allow-empty");
  falla(raiz, /\[R6\] ABC-001\/dos: .*#371.*commit [0-9a-f]{7}/, { cuerpo: "" });
  git(raiz, "checkout", "-q", "--detach", "base");
  git(raiz, "commit", "-qm", "la base avanza más", "--allow-empty");
  git(raiz, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(raiz, "merge", "-q", "--no-ff", "-m", "Merge rama into base", "rama");
  falla(raiz, /\[R6\] ABC-001\/dos: .*#371.*commit [0-9a-f]{7}/, { cuerpo: "" });
});

test("R6: con la historia recortada faltarían commits de la PR y es un error", (t) => {
  const raiz = repositorio(t);
  git(raiz, "commit", "-qm", "otro", "--allow-empty");
  writeFileSync(join(raiz, ".git/shallow"), `${git(raiz, "rev-parse", "origin/main")}\n`);
  errorInterno(raiz, /recortada/);
});

test("R6: sin poder leer el evento de la PR es un error", (t) => {
  const raiz = repositorio(t);
  const GITHUB_EVENT_NAME = "pull_request";
  errorInterno(raiz, /evento/, { entorno: { GITHUB_EVENT_NAME } });
  errorInterno(raiz, /evento/, { entorno: { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH: join(raiz, "no-existe.json") } });
  for (const evento of [{}, { pull_request: { title: "x" } }, { pull_request: { body: "x" } }]) {
    writeFileSync(join(raiz, "evento.json"), JSON.stringify(evento));
    errorInterno(raiz, /evento/, { entorno: { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH: join(raiz, "evento.json") } });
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

// --- Evidencia: informes con la forma real de Vitest 5.1.2 y Playwright 1.64.0 ---

const VITEST = "apps/demo/tests/a.test.ts";
const NAVEGADOR = "apps/demo/uat/a.spec.ts";
const PROBADAS = { [FICHERO]: BASE, [VITEST]: "", [NAVEGADOR]: "" };

const caso = (title, status = "passed", extra = {}) => ({ ancestorTitles: [], title, status, failureMessages: [], ...extra });
const vitest = (casos, extra = {}) => (raiz) => ({
  success: true,
  testResults: [{ name: join(raiz, VITEST), status: "passed", assertionResults: casos }],
  ...extra,
});
const intento = (status = "passed", expectedStatus = "passed", estado = "expected") => ({
  expectedStatus,
  status: estado,
  results: [{ status, retry: 0 }],
});
const playwright = (specs, extra = {}) => (raiz) => ({
  config: { rootDir: join(raiz, "apps/demo/uat") },
  suites: [{ title: "a.spec.ts", file: "a.spec.ts", specs: specs.map((s) => ({ file: "a.spec.ts", ...s })) }],
  errors: [],
  stats: { unexpected: 0, flaky: 0 },
  ...extra,
});
const BUENO = { servidor: vitest([caso(`[${UNO}] x`)]), navegador: playwright([{ title: `[${UNO}] x`, tests: [intento()] }]) };

function evidencia(raiz, tipo, informe) {
  const ruta = join(raiz, "informe.json");
  const contenido = typeof informe === "function" ? informe(raiz) : informe;
  writeFileSync(ruta, typeof contenido === "string" ? contenido : JSON.stringify(contenido));
  return { args: ["--app", "demo", "--tipo", tipo, "--informe", "informe.json"] };
}

test("R3: pasa si cada etiqueta se ejecutó y pasó, también en el describe y en rutas de Windows", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  for (const tipo of ["servidor", "navegador"]) pasa(raiz, evidencia(raiz, tipo, BUENO[tipo]));
  pasa(raiz, evidencia(raiz, "servidor", vitest([caso("x", "passed", { ancestorTitles: [`[${UNO}] grupo`] })])));
  const spec = { title: "x", file: "a.spec.ts", tests: [intento()] };
  const anidada = [{ title: "a.spec.ts", specs: [], suites: [{ title: `[${UNO}]`, specs: [spec] }] }];
  pasa(raiz, evidencia(raiz, "navegador", playwright([], { suites: anidada })));
  const windows = { name: "C:\\otro\\apps\\demo\\tests\\a.test.ts", assertionResults: [caso(`[${UNO}] x`)] };
  pasa(raiz, evidencia(raiz, "servidor", { success: true, testResults: [windows] }));
});

test("R3: ausente, omitida, por hacer, fallida, intermitente o que se espera que falle no sirve", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  const uno = `[${UNO}] x`;
  const bien = { title: uno, tests: [intento()] };
  const casos = [
    ["servidor", vitest([caso("sin etiqueta")])],
    ["servidor", vitest([caso(uno, "skipped")])],
    ["servidor", vitest([caso(uno, "todo")])],
    ["servidor", vitest([caso(uno, "failed")])],
    ["servidor", vitest([caso(uno, "passed", { failureMessages: ["primer intento"] })])],
    ["servidor", vitest([caso(uno), caso(uno, "failed")])],
    ["servidor", vitest([caso(uno), caso(uno, "skipped")])],
    ["navegador", playwright([{ title: "sin etiqueta", tests: [intento()] }])],
    ["navegador", playwright([{ title: uno, tests: [] }])],
    ["navegador", playwright([{ title: uno, tests: [intento("skipped", "skipped", "skipped")] }])],
    ["navegador", playwright([{ title: uno, tests: [intento("failed", "failed")] }])],
    ["navegador", playwright([{ title: uno, tests: [intento("passed", "passed", "flaky")] }])],
    ["navegador", playwright([{ title: uno, tests: [intento("failed", "passed", "unexpected")] }])],
    ["navegador", playwright([bien, { title: uno, tests: [intento(), intento("skipped", "skipped", "skipped")] }])],
  ];
  for (const [tipo, informe] of casos) falla(raiz, /\[R3\] ABC-001\/uno/, evidencia(raiz, tipo, informe));
});

test("R3: informe vacío, ilegible, ausente, de otro tipo, con la ejecución en rojo o versionado", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  const casos = [
    ["servidor", ""],
    ["servidor", "{}"],
    ["servidor", vitest([])],
    ["servidor", vitest([caso(`[${UNO}] x`)], { success: false })],
    ["servidor", BUENO.navegador],
    ["navegador", BUENO.servidor],
    ["navegador", playwright([])],
    ["navegador", playwright([{ title: `[${UNO}] x`, tests: [intento()] }], { errors: [{ message: "x" }] })],
    ["navegador", playwright([{ title: `[${UNO}] x`, tests: [intento()] }], { stats: { unexpected: 1 } })],
  ];
  for (const [tipo, informe] of casos) falla(raiz, /\[R3\]/, evidencia(raiz, tipo, informe));
  falla(raiz, /\[R3\].*no se puede leer/, { args: ["--app", "demo", "--tipo", "servidor", "--informe", "nada.json"] });
  const opciones = evidencia(raiz, "servidor", BUENO.servidor);
  git(raiz, "add", "informe.json");
  falla(raiz, /\[R3\].*versionado/, opciones);
});

test("R3: informe de otra aplicación o de un fichero que no existe", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  const de = (name) => ({ success: true, testResults: [{ name, assertionResults: [caso(`[${UNO}] x`)] }] });
  falla(raiz, /\[R3\].*no es de apps\/demo/, evidencia(raiz, "servidor", de("/r/apps/otra/tests/a.test.ts")));
  falla(raiz, /\[R3\].*no existe/, evidencia(raiz, "servidor", de("/r/apps/demo/tests/borrado.test.ts")));
});

test("R3: test.fails de Vitest sale como «passed» en el informe y se busca en el fichero", (t) => {
  for (const codigo of ["test.fails('x', f)", "test('x', { fails: true }, f)"]) {
    const raiz = repositorio(t, {}, { ...PROBADAS, [VITEST]: codigo });
    falla(raiz, /\[R3\] ABC-001\/uno: .*fails/, evidencia(raiz, "servidor", BUENO.servidor));
  }
});

test("R3: una etiqueta en un comentario no cuenta como ejecutada", (t) => {
  const raiz = repositorio(t, {}, { ...PROBADAS, [VITEST]: `// [${UNO}]\ntest("x", f);` });
  falla(raiz, /\[R3\] ABC-001\/uno/, evidencia(raiz, "servidor", vitest([caso("x")])));
});

test("R4 y R7 también se comprueban sobre lo ejecutado", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  const informe = vitest([caso(`[${UNO}] x`), caso("[ABC-001/otro] compuesta al ejecutar")]);
  falla(raiz, /\[R4\].*ABC-001\/otro/, evidencia(raiz, "servidor", informe));
  // La etiqueta se compone al ejecutar: el análisis estático no la ve, el informe sí.
  const simula = repositorio(t, {}, { ...PROBADAS, [NAVEGADOR]: "page.route(RUTA, f)" });
  falla(simula, /\[R7\] ABC-001\/uno/, evidencia(simula, "navegador", BUENO.navegador));
});

test("la evidencia en modo aviso sale con 0 y los argumentos incorrectos son un error", (t) => {
  const raiz = repositorio(t, {}, PROBADAS);
  const opciones = evidencia(raiz, "servidor", vitest([]));
  assert.match(pasa(raiz, { ...opciones, entorno: { PARIDAD_MODO: "" } }), /::warning.*\[R3\]/);
  errorInterno(raiz, /--app/, { args: ["--app", "demo"] });
  errorInterno(raiz, /--tipo/, { args: ["--app", "demo", "--tipo", "manual", "--informe", "informe.json"] });
  errorInterno(raiz, /otra/, { args: ["--app", "otra", "--tipo", "servidor", "--informe", "informe.json"] });
});
