import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { comprobarPublico } from "../check-publico.mjs";

// Los valores prohibidos se construyen aquí para no escribirlos en el repositorio.
const EJEMPLO_TEST = ["ejemplo", "test"].join(".");
const CORPORATIVO = `${["tele", "fonica"].join("")}.com`;

function con(ficheros, comprobar, opciones) {
  const raiz = mkdtempSync(join(tmpdir(), "publico-"));
  try {
    for (const [n, c] of Object.entries(ficheros)) {
      mkdirSync(dirname(join(raiz, n)), { recursive: true });
      writeFileSync(join(raiz, n), c);
    }
    comprobar(comprobarPublico(raiz, Object.keys(ficheros), opciones));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
}

test("rechaza backends y copias de bases de datos", () => {
  con({ "Datos.accdb": "", "copia.BAK": "", "README.md": "texto" }, (r) =>
    assert.deepEqual(r.map((i) => i.fichero), ["Datos.accdb", "copia.BAK"]),
  );
});

test("rechaza una clave literal de conexión sin mostrar su valor", () => {
  con({ "README.md": `uno\nx;PWD=***;PWD${"="}inventada1\n` }, (r) => {
    assert.equal(r.length, 1);
    assert.equal(r[0].fichero, "README.md:2");
    assert.doesNotMatch(JSON.stringify(r), /inventada1/);
  });
});

test("admite variables y marcadores", () => {
  con({ "README.md": 'x;PWD=***\nx;PWD=<clave>\nx;PWD=$env:CLAVE\n"x;PWD=" & clave\nx;PWD=;\n' }, (r) => assert.deepEqual(r, []));
});

test("rechaza usuarios, claves de desarrollo y direcciones de entornos en los documentos, sin mostrar su valor", () => {
  const correo = ["ana.prueba", EJEMPLO_TEST].join("@");
  const clave = ["clave", "ejemplo", "1"].join("-");
  const direccion = ["algo", "entorno", "empresa", "es"].join(".");
  con({ "README.md": `${correo}\n${clave}\nhttps://${direccion}/x\nlimpio\n` }, (r) => {
    assert.deepEqual(r.map((i) => i.fichero), ["README.md:1", "README.md:2", "README.md:3"]);
    assert.doesNotMatch(JSON.stringify(r), /ana\.prueba|ejemplo-1|algo\.entorno/);
  });
});

test("rechaza la documentación local y los informes de pruebas generados", () => {
  const ficheros = ["docs-local/accesos.md", "apps/x/docs/uat/evidencias/U01.png", "apps/x/docs/uat/ejecucion-2026-01-01.html"];
  assert.deepEqual(comprobarPublico(tmpdir(), ficheros).map((i) => i.fichero), ficheros);
});


test("rechaza en el código (ts, sql, json, ps1) los correos del dominio de ejemplo anterior, sin mostrar su valor", () => {
  const correo = ["ana.prueba", EJEMPLO_TEST].join("@");
  con(
    {
      "a.ts": `const x = "${correo}";\n`,
      "b.sql": `INSERT INTO t VALUES ('${correo}');\n`,
      "c.json": `{ "correo": "${correo}" }\n`,
      "d.ps1": `$c = '${correo}'\n`,
    },
    (r) => {
      assert.deepEqual(r.map((i) => i.fichero), ["a.ts:1", "b.sql:1", "c.json:1", "d.ps1:1"]);
      assert.ok(r.every((i) => i.motivo === "correo de dominio de ejemplo anterior"));
      assert.doesNotMatch(JSON.stringify(r), /ana\.prueba/);
    },
  );
});

test("admite .invalid, .test y .example, y los correos corporativos solo con parte local de prueba", () => {
  const ok = [
    "tramitadora01@ejemplo.invalid",
    "a@b.test",
    "a@empresa.test",
    "persona@otro.example",
    `prueba.p0001@${CORPORATIVO}`,
    `uat.baja@${CORPORATIVO}`,
    `cert-recorrido@${CORPORATIVO}`,
    `prueba-p0030@${CORPORATIVO}.es`,
    `cert-%@${CORPORATIVO}`,
  ];
  con({ "a.ts": `${ok.map((c) => `"${c}"`).join(", ")}\n` }, (r) => assert.deepEqual(r, []));
});

test("rechaza un correo corporativo cuya parte local no es de prueba", () => {
  for (const local of ["persona.prueba04", "x", "usuario", "fk"]) {
    con({ "a.ts": `"${local}@${CORPORATIVO}"\n"${local}@mail.${CORPORATIVO}"\n` }, (r) => {
      assert.deepEqual(r.map((i) => [i.fichero, i.motivo]), [
        ["a.ts:1", "correo corporativo sin parte local de prueba"],
        ["a.ts:2", "correo corporativo sin parte local de prueba"],
      ]);
      assert.doesNotMatch(JSON.stringify(r), new RegExp(local + "@"));
    });
  }
});

test("rechaza direcciones de entornos (URL y dominio de correo) fuera de la lista permitida", () => {
  const maquina = ["servidor01", "empresa", "es"].join(".");
  con(
    {
      "a.ts": `const u = "https://${maquina}/api";\n`,
      "b.ps1": `$d = 'postgres://usuario:clave@${maquina}:5432/base'\n`,
      "README.md": `Escriba a persona@${maquina}.\n`,
      "d.ts": `const ip = "http://${["10", "20", "30", "40"].join(".")}:8000";\n`,
    },
    (r) => {
      assert.deepEqual(r.map((i) => i.fichero), ["a.ts:1", "b.ps1:1", "README.md:1", "d.ts:1"]);
      assert.ok(r.every((i) => i.motivo === "dirección de un entorno"));
      assert.doesNotMatch(JSON.stringify(r), /servidor01|10\.20\.30/);
    },
  );
});

test("admite los hosts locales, los reservados y los de herramientas públicas", () => {
  const lineas = [
    "http://localhost:8000/x",
    "http://127.0.0.1:5432",
    "postgres://u:p@db:5432/x",
    `https://sharepoint.${EJEMPLO_TEST}/a`,
    "https://ejemplo.invalid/a",
    "https://app.example/a",
    "https://github.com/org/repo",
    "ghcr.io/org/imagen y https://ghcr.io/v2/",
    "https://registry.npmjs.org/x",
    "http://${host}:${puerto}/ruta",
    "https://cdn.../x.svg",
    "hps=https://a.test,hps=https://b.test;otra=https://c.test",
  ];
  con({ "a.ts": lineas.join("\n") + "\n" }, (r) => assert.deepEqual(r, []));
});

test("rechaza la contraseña de desarrollo de las dos formas: patrón y huella, sin mostrarla", () => {
  const candidata = ["Candidata", "prueba", "x9"].join("-");
  const huellas = [{ longitud: candidata.length, sha256: createHash("sha256").update(candidata).digest("hex") }];
  const patron = ["clave", "ejemplo", "1"].join("-");
  con(
    {
      "a.ts": `const p = "${candidata}";\n`,
      "b.ps1": `$env:SEED_PASSWORD='${candidata}'\n`,
      "c.ts": `const p = "${patron}";\n`,
      "d.ts": 'const p = "otra-cosa-de-igual-largo";\n',
    },
    (r) => {
      assert.deepEqual(r.map((i) => i.fichero), ["a.ts:1", "b.ps1:1", "c.ts:1"]);
      assert.ok(r.every((i) => i.motivo === "clave de desarrollo"));
      assert.doesNotMatch(JSON.stringify(r), /Candidata|ejemplo-1/);
    },
    { huellas },
  );
});

test("la excepción nombrada de la migración 0009 solo exime el dominio de ejemplo anterior y solo en ese fichero", () => {
  const correo = ["usuario", EJEMPLO_TEST].join("@");
  const migracion = "apps/expedientes/src/server/migrations/web/0009_mapeo_lanzadera.ts";
  con(
    {
      [migracion]: `const patron = "%@${EJEMPLO_TEST}";\nconst c = "${correo}";\n`,
      "apps/expedientes/src/server/otra.ts": `const c = "${correo}";\n`,
    },
    (r) => assert.deepEqual(r.map((i) => i.fichero), ["apps/expedientes/src/server/otra.ts:1"]),
  );
  con({ [migracion]: `const c = "x@${["servidor", "empresa", "es"].join(".")}";\n` }, (r) =>
    assert.deepEqual(r.map((i) => i.motivo), ["dirección de un entorno"]),
  );
});

test("rechaza la documentación: va en el repositorio privado", () => {
  const fuera = ["docs/a.txt", "apps/x/docs/b.json", "apps/x/deploy/pruebas/compose.yml", "odd/tasks/t.md", "PLAN.md", "apps/x/AGENTS.md", "apps/x/captura.png", ".agents/skills/otra/SKILL.md"];
  const r = comprobarPublico(tmpdir(), fuera);
  assert.deepEqual(r.map((i) => i.fichero), fuera);
  assert.ok(r.every((i) => i.motivo.startsWith("documentación: va en el repositorio privado")));
});

test("de la skill contexto-proyecto admite solo su SKILL.md", () => {
  const skill = ".agents/skills/contexto-proyecto/SKILL.md";
  assert.deepEqual(comprobarPublico(tmpdir(), [skill]), []);
  const fuera = [".agents/skills/contexto-proyecto/otro.md", ".agents/skills/contexto-proyecto/sub/SKILL.md", ".agents/skills/otra/SKILL.md"];
  assert.deepEqual(comprobarPublico(tmpdir(), fuera).map((i) => i.fichero), fuera);
});

test("admite los README, los punteros para las IAs y el código cuya ruta contiene «docs»", () => {
  const dentro = ["README.md", "AGENTS.md", "CLAUDE.md", "apps/x/README.md", "paquetes/p/README.md", ".agents/skills-puente/documentacion-privada/SKILL.md", "apps/x/src/docs/ruta.ts"];
  assert.deepEqual(comprobarPublico(tmpdir(), dentro), []);
});
