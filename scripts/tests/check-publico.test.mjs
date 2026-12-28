import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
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
      "b.ps1": `$d = 'postgres://usuario:$clave@${maquina}:5432/base'\n`,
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
    "postgres://u:$CLAVE@db:5432/x",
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
      "b.ps1": `$env:SEED_VALOR='${candidata}'\n`,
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

// Lo que no debe aparecer se compone por partes para que este fichero también pase la comprobación.
const FALSA = ["inventada", "9"].join("");
const uri = (host, clave = FALSA) => `postgres://usuario:${clave}@${host}:5432/base`;
const IP_PRIVADAS = [["10", "20", "30", "40"], ["172", "16", "0", "9"], ["172", "31", "0", "9"], ["192", "168", "7", "9"]].map((p) => p.join("."));

test("rechaza por su nombre los ficheros de entorno, los de claves y los comprimidos", () => {
  const entorno = [".", "env"].join("");
  const fuera = [entorno, `apps/x/${entorno}`, `apps/x/${entorno}.local`, "a.pem", "b.KEY", "c.p12", "d.pfx", "e.zip", "f.tar.gz", "g.tgz"];
  const r = comprobarPublico(tmpdir(), fuera);
  assert.deepEqual(r.map((i) => i.fichero), fuera);
  assert.ok(r.every((i) => i.motivo === "fichero de entorno, de claves o comprimido"));
  con({ "entorno.ejemplo": "", "src/entorno.ts": "", "src/key.ts": "", "src/env.d.ts": "" }, (x) => assert.deepEqual(x, []));
});

test("rechaza una contraseña escrita en una dirección, aunque el host sea local, sin mostrarla", () => {
  con({ "a.ts": `const u = "${uri("localhost")}";\n`, "b.yml": `URL: ${uri("db")}\n` }, (r) => {
    assert.deepEqual(r.map((i) => [i.fichero, i.motivo]), [
      ["a.ts:1", "contraseña escrita en una dirección"],
      ["b.yml:1", "contraseña escrita en una dirección"],
    ]);
    assert.doesNotMatch(JSON.stringify(r), new RegExp(FALSA));
  });
});

test("admite en una dirección las variables y los marcadores, y los valores inventados de las pruebas", () => {
  const variables = ["${clave}", "$CLAVE", "<clave>", "%CLAVE%", "***"].map((c) => uri("db", c)).join("\n");
  con({ "a.yml": variables, "apps/x/tests/a.test.ts": uri("localhost"), "apps/x/uat/b.ts": uri("db") }, (r) => assert.deepEqual(r, []));
});

test("rechaza la cabecera de una clave privada y la de un volcado de PostgreSQL, también en las pruebas", () => {
  const cabecera = (tipo) => ["-----BEGIN", `${tipo}PRIVATE`, "KEY-----"].join(" ");
  const volcado = ["-- PostgreSQL", "database", "dump"].join(" ");
  con({ "a.ts": cabecera(""), "apps/x/tests/b.ts": cabecera("RSA "), "c.txt": cabecera("OPENSSH "), "d.sql": volcado }, (r) =>
    assert.deepEqual(r.map((i) => [i.fichero, i.motivo]), [
      ["a.ts:1", "clave privada"],
      ["apps/x/tests/b.ts:1", "clave privada"],
      ["c.txt:1", "clave privada"],
      ["d.sql:1", "volcado de una base de datos"],
    ]),
  );
});

test("rechaza una contraseña, un secreto o un token escritos, sin mostrarlos", () => {
  const ficheros = {
    "a.ts": `const SESSION_SECRET = "${FALSA}";\n`,
    "b.json": `{ "password": "${FALSA}" }\n`,
    "c.yml": `  POSTGRES_PASSWORD: ${FALSA}\n`,
    "d.ps1": `$env:API_TOKEN = '${FALSA}'\n`,
    "d.yml": `  API_TOKEN: \${API_TOKEN:-${FALSA}}\n`,
    "e.sh": `export API_TOKEN=${FALSA}\n`,
    "apps/x/Dockerfile": `ENV API_TOKEN=${FALSA}\n`,
  };
  con(ficheros, (r) => {
    assert.deepEqual(r.map((i) => i.fichero), Object.keys(ficheros).map((f) => `${f}:1`));
    assert.ok(r.every((i) => i.motivo === "contraseña, secreto o token escrito"));
    assert.doesNotMatch(JSON.stringify(r), new RegExp(FALSA));
  });
});

test("admite los nombres de variable, las rutas, el código y los valores inventados de las pruebas", () => {
  con(
    {
      "a.ts": 'const RUTA_TOKEN = "/api/token";\nconst x = { secreto: "DESARROLLO_CLIENT_SECRET", SESSION_SECRET: z.string().min(32) };\n',
      "d.yml": "  API_TOKEN: ${API_TOKEN:-${OTRA_VARIABLE}}\n",
      "b.yml": "  U: x://u:${POSTGRES_PASSWORD:?define POSTGRES_PASSWORD}@db\n  POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}\n  password: ${{ secrets.GITHUB_TOKEN }}\n",
      "c.tsx": '<input type="password" autoComplete="new-password" />\n',
      "apps/x/tests/a.test.ts": `const SESSION_SECRET = "${FALSA}";\n`,
    },
    (r) => assert.deepEqual(r, []),
  );
});

test("rechaza las IP privadas sin esquema fuera de las pruebas, sin mostrarlas", () => {
  con({ "a.ps1": IP_PRIVADAS.map((ip) => `$h = '${ip}'`).join("\n") }, (r) => {
    assert.deepEqual(r.map((i) => i.fichero), [1, 2, 3, 4].map((n) => `a.ps1:${n}`));
    assert.ok(r.every((i) => i.motivo === "dirección de un entorno"));
    for (const ip of IP_PRIVADAS) assert.ok(!JSON.stringify(r).includes(ip));
  });
  const publicas = ["172.32.0.1", "1.10.20.30.40", "11.0.0.1", "127.0.0.1"].join("\n");
  con({ "a.txt": publicas, "paquetes/x/src/__tests__/a.test.ts": IP_PRIVADAS.join("\n") }, (r) => assert.deepEqual(r, []));
});

test("un valor que solo empieza como un marcador no es un marcador", () => {
  for (const valor of ["envidia9", "$", "[abierto9", "{abierto9", "%abierto9"]) {
    const clave = valor === "$" ? "$9abierto" : valor;
    con({ "a.txt": `x;PWD${"="}${clave}\n` }, (r) => assert.deepEqual(r.map((i) => i.fichero), ["a.txt:1"], valor));
  }
});

test("lee los ficheros en UTF-16 y los comprimidos en base64", () => {
  const linea = `const u = "${uri("localhost")}";\n`;
  const b64 = (texto) => gzipSync(texto).toString("base64");
  con(
    {
      "a.ps1": Buffer.from(`\ufeff${linea}`, "utf16le"),
      "b.gz.b64": b64(`limpio\n${linea}`),
      "limpio.gz.b64": b64("limpio\n"),
      "roto.gz.b64": "no es gzip",
    },
    (r) =>
      assert.deepEqual(r.map((i) => [i.fichero, i.motivo]), [
        ["a.ps1:1", "contraseña escrita en una dirección"],
        ["b.gz.b64:2", "contraseña escrita en una dirección"],
        ["roto.gz.b64", "comprimido que no se puede leer"],
      ]),
  );
});
