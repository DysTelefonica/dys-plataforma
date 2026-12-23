import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { comprobarPublico } from "../check-publico.mjs";

function con(ficheros, comprobar) {
  const raiz = mkdtempSync(join(tmpdir(), "publico-"));
  try {
    for (const [n, c] of Object.entries(ficheros)) writeFileSync(join(raiz, n), c);
    comprobar(comprobarPublico(raiz, Object.keys(ficheros)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

test("rechaza backends y copias de bases de datos", () => {
  con({ "Datos.accdb": "", "copia.BAK": "", "a.md": "texto" }, (r) =>
    assert.deepEqual(r.map((i) => i.fichero), ["Datos.accdb", "copia.BAK"]),
  );
});

test("rechaza una clave literal de conexión sin mostrar su valor", () => {
  con({ "a.md": `uno\nx;PWD=***;PWD${"="}inventada1\n` }, (r) => {
    assert.equal(r.length, 1);
    assert.equal(r[0].fichero, "a.md:2");
    assert.doesNotMatch(JSON.stringify(r), /inventada1/);
  });
});

test("admite variables y marcadores", () => {
  con({ "a.md": 'x;PWD=***\nx;PWD=<clave>\nx;PWD=$env:CLAVE\n"x;PWD=" & clave\nx;PWD=;\n' }, (r) => assert.deepEqual(r, []));
});

test("rechaza usuarios, claves de desarrollo y direcciones de entornos en los documentos, sin mostrar su valor", () => {
  const correo = ["ana.prueba", "ejemplo.invalid"].join("@");
  const clave = ["clave", "ejemplo", "1"].join("-");
  const direccion = ["algo", "dominio-entorno", "eu"].join(".");
  con({ "a.md": `${correo}\n${clave}\nhttps://${direccion}/x\nlimpio\n` }, (r) => {
    assert.deepEqual(r.map((i) => i.fichero), ["a.md:1", "a.md:2", "a.md:3"]);
    assert.doesNotMatch(JSON.stringify(r), /ana\.prueba|ejemplo-1|algo\./);
  });
});

test("rechaza la documentación local y los informes de pruebas generados", () => {
  const ficheros = ["docs-local/accesos.md", "apps/x/docs/uat/evidencias/U01.png", "apps/x/docs/uat/ejecucion-2026-01-01.html"];
  assert.deepEqual(comprobarPublico(tmpdir(), ficheros).map((i) => i.fichero), ficheros);
});
