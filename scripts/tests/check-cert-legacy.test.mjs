import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { RUTAS_PROTEGIDAS, comprobarCertLegacy } from "../check-cert-legacy.mjs";

const script = fileURLToPath(new URL("../check-cert-legacy.mjs", import.meta.url));
const SHA = "9b3c5b8ed739be4c7866364e64e876c222e75286";

function evaluar(opciones) {
  return comprobarCertLegacy({ autorizaciones: [], headSha: SHA, ...opciones });
}

test("una PR sin rutas protegidas sale con 0", () => {
  const r = evaluar({ ficherosCambiados: ["apps/seguridad/src/web/Inicio.tsx", "README.md"] });
  assert.equal(r.exit, 0);
  assert.match(r.lineas.join("\n"), /sin cambios en rutas protegidas/);
});

test("una PR con una réplica legacy y sin entrada de autorización sale con 2", () => {
  const r = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
  });
  assert.equal(r.exit, 2);
  const texto = r.lineas.join("\n");
  assert.match(texto, /apps\/seguridad\/src\/server\/migrador-legacy\.ts/);
  assert.match(
    texto,
    /exige pase de SANEAMIENTO \(coordinación, sesión 01a2c65e\)/,
  );
});

test("una PR con entrada cuyo head_sha coincide con la cabeza sale con 0 y nombra la entrada", () => {
  const r = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
    autorizaciones: [
      {
        ruta_glob: "apps/*/src/server/**/*legacy*.ts",
        head_sha: SHA,
        motivo: "Recotejo de DDL certificado",
        autorizada_por: "saneamiento",
      },
    ],
  });
  assert.equal(r.exit, 0);
  assert.match(r.lineas.join("\n"), /apps\/\*\/src\/server\/\*\*\/\*legacy\*\.ts/);
  assert.match(r.lineas.join("\n"), /Recotejo de DDL certificado/);
});

test("una PR con entrada cuyo head_sha no coincide sale con 2", () => {
  const r = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
    autorizaciones: [
      {
        ruta_glob: "apps/*/src/server/**/*legacy*.ts",
        head_sha: "0".repeat(40),
        motivo: "Autorización antigua",
        autorizada_por: "saneamiento",
      },
    ],
  });
  assert.equal(r.exit, 2);
});

test("una entrada con autorizada_por distinto de saneamiento no autoriza", () => {
  const r = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
    autorizaciones: [
      {
        ruta_glob: "apps/*/src/server/**/*legacy*.ts",
        head_sha: SHA,
        motivo: "Dice ser otra cosa",
        autorizada_por: "desarrollo",
      },
    ],
  });
  assert.equal(r.exit, 2);
});

test("una entrada con motivo vacio no autoriza", () => {
  const r = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
    autorizaciones: [
      {
        ruta_glob: "apps/*/src/server/**/*legacy*.ts",
        head_sha: SHA,
        motivo: "   ",
        autorizada_por: "saneamiento",
      },
    ],
  });
  assert.equal(r.exit, 2);
});

test("si el diff no se puede medir sale con 1", () => {
  assert.equal(evaluar({ ficherosCambiados: null }).exit, 1);
  assert.equal(evaluar({ ficherosCambiados: [] }).exit, 1);
  assert.equal(evaluar({ ficherosCambiados: ["README.md"], headSha: "" }).exit, 1);
  assert.equal(evaluar({ ficherosCambiados: ["README.md"], autorizaciones: null }).exit, 1);
});

test("en modo ensayo nunca sale distinto de 0 aunque haya bloqueo o no se pueda medir", () => {
  const bloqueada = evaluar({
    ficherosCambiados: ["apps/seguridad/src/server/migrador-legacy.ts"],
    modo: "ensayo",
  });
  assert.equal(bloqueada.exit, 0);
  assert.match(bloqueada.lineas.join("\n"), /\[ENSAYO\]/);
  assert.match(bloqueada.lineas.join("\n"), /exige pase de SANEAMIENTO/);
  const sinMedir = evaluar({ ficherosCambiados: null, modo: "ensayo" });
  assert.equal(sinMedir.exit, 0);
  assert.match(sinMedir.lineas.join("\n"), /\[ENSAYO\]/);
});

test("editar el propio guard o el registro sin entrada sale con 2", () => {
  for (const fichero of ["scripts/check-cert-legacy.mjs", "scripts/autorizaciones-saneamiento.json"]) {
    const r = evaluar({ ficherosCambiados: [fichero] });
    assert.equal(r.exit, 2, fichero);
    assert.match(r.lineas.join("\n"), new RegExp(fichero.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.ok(RUTAS_PROTEGIDAS.includes("scripts/check-cert-legacy.mjs"));
  assert.ok(RUTAS_PROTEGIDAS.includes("scripts/autorizaciones-saneamiento.json"));
});

test("protege permisos legacy y DDL versionado, y no los datos inventados de UAT", () => {
  for (const fichero of [
    "apps/seguridad/config/permisos-rol.sql",
    "apps/agpedys/scripts/cert/grants-web.sql",
    "apps/seguridad/tests/fixtures/esquema-legacy.json",
    "apps/seguridad/src/server/migrations/001_esquema.ts",
    "docs/07-migracion/ddl-seguridad.sql",
  ]) {
    assert.equal(evaluar({ ficherosCambiados: [fichero] }).exit, 2, fichero);
  }
  for (const fichero of [
    "apps/seguridad/uat/datos/seguridad.sql",
    "apps/seguridad/src/server/identidad.ts",
    "scriptss/check-cert-legacy.mjs",
    "scriptsx/check-cert-legacy.mjs",
  ]) {
    assert.equal(evaluar({ ficherosCambiados: [fichero] }).exit, 0, fichero);
  }
});

test("la orden de línea de órdenes mide el diff con git y respeta el modo de ensayo", () => {
  const raiz = mkdtempSync(join(tmpdir(), "cert-legacy-"));
  const git = (...args) =>
    spawnSync("git", args, { cwd: raiz, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b.invalid", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b.invalid" } });
  const escribir = (ruta, texto) => {
    mkdirSync(dirname(join(raiz, ruta)), { recursive: true });
    writeFileSync(join(raiz, ruta), texto);
  };
  const ejecutar = (extra) =>
    spawnSync(process.execPath, [script], {
      cwd: raiz,
      encoding: "utf8",
      env: {
        ...process.env,
        CERT_LEGACY_RAIZ: raiz,
        CERT_LEGACY_BASE: "HEAD~1",
        CERT_LEGACY_AUTORIZACIONES: join(raiz, "registro.json"),
        ...extra,
      },
    });
  try {
    git("init", "-q", "-b", "main");
    escribir("apps/seguridad/config/permisos-rol.sql", "GRANT SELECT ON x TO rol;\n");
    escribir("registro.json", "[]\n");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    escribir("apps/seguridad/config/permisos-rol.sql", "GRANT SELECT ON x, y TO rol;\n");
    git("add", ".");
    git("commit", "-q", "-m", "permisos");
    const falla = ejecutar({});
    assert.equal(falla.status, 2, falla.stderr);
    assert.match(falla.stderr, /exige pase de SANEAMIENTO/);
    const ensayo = ejecutar({ CERT_LEGACY_MODO: "ensayo" });
    assert.equal(ensayo.status, 0, ensayo.stderr);
    assert.match(ensayo.stderr, /\[ENSAYO\]/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
