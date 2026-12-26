import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { comprobarReact } from "../check-react.mjs";

const creadas = [];
after(() => {
  for (const d of creadas) rmSync(d, { recursive: true, force: true });
});

function montar(ficheros) {
  const raiz = mkdtempSync(join(tmpdir(), "react-"));
  creadas.push(raiz);
  for (const [ruta, contenido] of Object.entries(ficheros)) {
    const destino = join(raiz, ruta);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido);
  }
  return raiz;
}

const paquete = (nombre, version = "19.0.0") => JSON.stringify({ name: nombre, version });
const usa = (...dependencias) =>
  JSON.stringify({ name: "web", devDependencies: Object.fromEntries(dependencias.map((d) => [d, "*"])) });
/** Un React y un react-dom en `carpeta/node_modules`. */
const react = (carpeta) => ({
  [`${carpeta}/node_modules/react/package.json`]: paquete("react"),
  [`${carpeta}/node_modules/react-dom/package.json`]: paquete("react-dom"),
});

const BASE = { "paquetes/ui/package.json": usa("react"), "apps/nueva/package.json": usa("@dys/ui") };

test("la aplicación y paquetes/ui comparten el React de la raíz: bien", () => {
  assert.deepEqual(comprobarReact(montar({ ...BASE, ...react(".") })), []);
});

test("una aplicación con su propio React y el del paquete aparte falla, con los dos paquetes", () => {
  const r = comprobarReact(montar({ ...BASE, ...react("."), ...react("apps/nueva") }));
  assert.equal(r.length, 2);
  assert.match(r[0], /apps\/nueva: `react` de la aplicación y el de paquetes\/ui son copias distintas/);
  assert.match(r[1], /`react-dom`/);
});

test("un react-dom distinto basta para fallar", () => {
  const r = comprobarReact(
    montar({
      ...BASE,
      ...react("."),
      "apps/nueva/node_modules/react-dom/package.json": paquete("react-dom"),
    }),
  );
  assert.equal(r.length, 1);
  assert.match(r[0], /`react-dom`/);
});

test("el React propio de paquetes/ui frente al de la raíz también es una copia distinta", () => {
  const r = comprobarReact(montar({ ...BASE, ...react("."), ...react("paquetes/ui") }));
  assert.equal(r.length, 2);
});

test("sin React instalado no se da por bueno", () => {
  const r = comprobarReact(montar(BASE));
  assert.match(r[0], /no se puede resolver `react` desde la aplicación/);
});

test("una aplicación que no usa @dys/ui no se mira", () => {
  const ficheros = {
    ...BASE,
    ...react("."),
    ...react("apps/otra"),
    "apps/otra/package.json": usa("react"),
  };
  assert.deepEqual(comprobarReact(montar(ficheros)), []);
});

test("también la que lo declara como dependencia normal", () => {
  const ficheros = {
    ...BASE,
    ...react("."),
    ...react("apps/otra"),
    "apps/otra/package.json": JSON.stringify({ dependencies: { "@dys/ui": "*" } }),
  };
  assert.equal(comprobarReact(montar(ficheros)).length, 2);
});
