import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { comprobarMigraciones } from "../check-migraciones.mjs";

const creadas = [];
after(() => {
  for (const d of creadas) rmSync(d, { recursive: true, force: true });
});

function montar(ficheros) {
  const raiz = mkdtempSync(join(tmpdir(), "migraciones-"));
  creadas.push(raiz);
  for (const [ruta, contenido] of Object.entries(ficheros)) {
    const destino = join(raiz, ruta);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido);
  }
  return raiz;
}
const M = "apps/nueva/src/server/migrations";
const PRUEBA = { "apps/nueva/tests/m.test.ts": "await verificarMigracionesSoloAnaden({});\n" };
const revisar = (ficheros, opciones = {}) =>
  comprobarMigraciones(montar(ficheros), { excepciones: [], pendientes: [], ...opciones });

test("una aplicación nueva con migraciones propias y su prueba, bien", () => {
  assert.deepEqual(revisar({ [`${M}/0001_a.ts`]: "sql`CREATE SCHEMA nueva`", ...PRUEBA }), []);
});

for (const [caso, texto] of [
  ["ALTER TABLE", "await sql`ALTER TABLE expedientes_legacy.tbexpedientes ADD COLUMN x text`;"],
  ["DROP con IF EXISTS", "await sql`DROP INDEX IF EXISTS nc_legacy.ix`;"],
  ["el constructor de Kysely", 'db.schema.withSchema("lanzadera_legacy").createTable("x");'],
  ["un nombre compuesto", `const e = \`\${app}_legacy\`;`],
  ["mayúsculas", "await sql`CREATE INDEX i ON EXPEDIENTES_LEGACY.t (a)`;"],
]) {
  test(`una migración de la web no toca un *_legacy: ${caso}`, () => {
    const r = revisar({ [`${M}/web/0002_b.ts`]: `// uno\n${texto}\n`, ...PRUEBA });
    assert.equal(r.length, 1);
    assert.match(r[0], /^apps\/nueva\/src\/server\/migrations\/web\/0002_b\.ts:2: /);
  });
}

test("la réplica desechable y los comentarios quedan fuera", () => {
  const r = revisar({
    [`${M}/replica/0001_r.ts`]: "sql`CREATE SCHEMA nueva_legacy`",
    [`${M}/web/0002_b.ts`]: "/* no toca\n nueva_legacy */\n// ni nueva_legacy\nsql`CREATE TABLE nueva.t ()`",
    ...PRUEBA,
  });
  assert.deepEqual(r, []);
});

test("una excepción vale solo para su fichero, con motivo y mientras haga falta", () => {
  const ficheros = { [`${M}/0001_a.ts`]: "sql`SELECT 1 FROM nueva_legacy.t`", ...PRUEBA };
  const fichero = `${M}/0001_a.ts`;
  assert.deepEqual(revisar(ficheros, { excepciones: [{ fichero, motivo: "solo lee" }] }), []);
  assert.equal(revisar(ficheros, { excepciones: [{ fichero, motivo: " " }] }).length, 2);
  assert.match(
    revisar(PRUEBA, { excepciones: [{ fichero, motivo: "solo lee" }] })[0],
    /Excepción sin uso/,
  );
});

test("una aplicación con migraciones y sin la prueba falla, aunque la nombre en un comentario", () => {
  const ficheros = {
    [`${M}/0001_a.ts`]: "sql`CREATE SCHEMA nueva`",
    "apps/nueva/tests/m.test.ts": "// verificarMigracionesSoloAnaden(\n",
  };
  assert.match(revisar(ficheros)[0], /ninguna prueba usa/);
  assert.deepEqual(revisar(ficheros, { pendientes: ["nueva"] }), []);
});

test("la lista de pendientes solo puede menguar", () => {
  const ficheros = { [`${M}/0001_a.ts`]: "sql`CREATE SCHEMA nueva`", ...PRUEBA };
  assert.match(revisar(ficheros, { pendientes: ["nueva"] })[0], /quítela de PENDIENTES/);
  assert.match(revisar(ficheros, { pendientes: ["otra"] })[0], /no existe/);
});

test("las migraciones en otra carpeta no se escapan", () => {
  const r = revisar({
    "apps/nueva/src/server/cambios.ts": 'import { Migrator } from "kysely/migration";',
  });
  assert.match(r[0], /no están en una carpeta `migrations`/);
});

test("las aplicaciones de este repositorio cumplen", () => {
  assert.deepEqual(comprobarMigraciones(resolve(import.meta.dirname, "..", "..")), []);
});
