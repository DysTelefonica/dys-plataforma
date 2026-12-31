import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Cada caso monta una carpeta temporal con una copia del script y ejecuta su línea de comandos.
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
const BASE = paridad({ [UNO]: probado("servidor", "navegador"), [DOS]: pendiente(371) });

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

/** Cambia los ficheros de una carpeta ya montada. */
function con(raiz, ficheros) {
  escribir(raiz, ficheros);
  return raiz;
}

/** Carpeta con `base` y, encima, `cambios` (ruta → contenido, o null para borrar). */
function repositorio(t, cambios = {}, base = { [FICHERO]: BASE }) {
  const raiz = mkdtempSync(join(tmpdir(), "paridad-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "scripts"));
  mkdirSync(join(raiz, "apps"));
  copyFileSync(GUION, join(raiz, "scripts/check-paridad.mjs"));
  escribir(raiz, base);
  escribir(raiz, cambios);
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
    [FICHERO]: datos,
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
