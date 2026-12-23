import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { comprobarLimites } from "../check-limites.mjs";

function montar(ficheros) {
  const raiz = mkdtempSync(join(tmpdir(), "limites-"));
  for (const [ruta, contenido] of Object.entries(ficheros)) {
    const destino = join(raiz, ruta);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido);
  }
  return raiz;
}

const base = {
  "apps/expedientes/package.json": JSON.stringify({ name: "expedientes-web" }),
  "apps/lanzadera/package.json": JSON.stringify({ name: "lanzadera-web" }),
  "paquetes/acceso/package.json": JSON.stringify({ name: "@dys/acceso" }),
  "paquetes/acceso/src/index.ts": "export const x = 1;\n",
};

test("permite importar dentro de la propia app y desde paquetes", () => {
  const raiz = montar({
    ...base,
    "apps/expedientes/src/a.ts": "import { b } from './b';\nimport { x } from '@dys/acceso';\n",
    "apps/expedientes/src/b.ts": "export const b = 1;\n",
  });
  try {
    assert.deepEqual(comprobarLimites(raiz), []);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("rechaza que una app importe otra por ruta relativa", () => {
  const raiz = montar({
    ...base,
    "apps/expedientes/src/a.ts": "import { y } from '../../lanzadera/src/y';\n",
    "apps/lanzadera/src/y.ts": "export const y = 1;\n",
  });
  try {
    const r = comprobarLimites(raiz);
    assert.equal(r.length, 1);
    assert.match(r[0].motivo, /apps\/expedientes importa código de apps\/lanzadera/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("rechaza que una app importe otra por nombre de paquete", () => {
  const raiz = montar({ ...base, "apps/expedientes/src/a.ts": "const m = await import('lanzadera-web/src/y');\n" });
  try {
    assert.equal(comprobarLimites(raiz).length, 1);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("rechaza que un paquete compartido importe una app", () => {
  const raiz = montar({
    ...base,
    "paquetes/acceso/src/index.ts": "export { y } from '../../../apps/lanzadera/src/y';\n",
    "apps/lanzadera/src/y.ts": "export const y = 1;\n",
  });
  try {
    const r = comprobarLimites(raiz);
    assert.equal(r.length, 1);
    assert.match(r[0].motivo, /paquetes\/acceso importa código de apps\/lanzadera/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
