import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { comprobarSeguridad } from "../check-seguridad.mjs";

const RAIZ_REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SHA = "a".repeat(64);

function conProyecto(ficheros, fn) {
  const dir = mkdtempSync(join(tmpdir(), "check-seguridad-"));
  try {
    for (const [ruta, contenido] of Object.entries(ficheros)) {
      const destino = join(dir, ruta);
      mkdirSync(dirname(destino), { recursive: true });
      writeFileSync(destino, contenido, "utf8");
    }
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const DOCKERFILE_VALIDO = `
FROM node:24.24.0-slim@sha256:${SHA} AS node
FROM node AS base
RUN corepack enable
FROM node AS runtime
USER node
HEALTHCHECK CMD ["node", "-e", "process.exit(0)"]
`;

const SERVIDOR_VALIDO = `
import { exigirMismoOrigen } from "@dys/identidad";
import { cuerpoErrorInterno, sinDirecciones } from "@dys/registro";
export { exigirMismoOrigen, cuerpoErrorInterno, sinDirecciones };
`;

test("el repositorio actual cumple todas las reglas de seguridad estructural", () => {
  assert.deepEqual(comprobarSeguridad(RAIZ_REPO), []);
});

test("acepta una aplicación limpia con digest, USER no-root, HEALTHCHECK y guardias de servidor", () => {
  conProyecto(
    {
      "apps/demo/Dockerfile": DOCKERFILE_VALIDO,
      "apps/demo/compose.yml": `services:\n  db:\n    image: postgres:16.16@sha256:${SHA}\n`,
      "apps/demo/src/server/app.ts": SERVIDOR_VALIDO,
      "apps/demo/src/web/vista.tsx": `export const k = localStorage.getItem(me.id);\n`,
    },
    (dir) => {
      assert.deepEqual(comprobarSeguridad(dir), []);
    },
  );
});

test("rechaza imágenes sin @sha256, runtime desde base con corepack, USER root y falta de HEALTHCHECK", () => {
  conProyecto(
    {
      "apps/demo/Dockerfile": `
FROM node:24-slim AS base
RUN corepack enable
FROM base AS runtime
USER root
`,
      "apps/demo/compose.yml": "services:\n  db:\n    image: postgres:16\n",
    },
    (dir) => {
      const reglas = comprobarSeguridad(dir).map((i) => i.regla).sort();
      assert.deepEqual(reglas, [
        "compose-digest",
        "docker-digest",
        "docker-healthcheck",
        "docker-runtime-limpio",
        "docker-user",
      ]);
    },
  );
});

test("acepta imagen base unprivileged (como puerta) sin línea USER explícita", () => {
  conProyecto(
    {
      "apps/puerta/Dockerfile": `
FROM nginxinc/nginx-unprivileged@sha256:${SHA}
HEALTHCHECK CMD ["true"]
`,
    },
    (dir) => {
      assert.deepEqual(comprobarSeguridad(dir), []);
    },
  );
});

test("rechaza un servidor sin exigirMismoOrigen, cuerpoErrorInterno o sinDirecciones", () => {
  conProyecto(
    {
      "apps/demo/src/server/app.ts": "export const app = {};\n",
    },
    (dir) => {
      const reglas = comprobarSeguridad(dir).map((i) => i.regla).sort();
      assert.deepEqual(reglas, [
        "servidor-cuerpoErrorInterno",
        "servidor-exigirMismoOrigen",
        "servidor-sinDirecciones",
      ]);
    },
  );
});

test("rechaza dangerouslySetInnerHTML, eval, new Function y me.name en localStorage", () => {
  conProyecto(
    {
      "apps/demo/src/web/peligro.tsx": [
        "export const a = <div dangerouslySetInnerHTML={{ __html: x }} />;",
        "export const b = eval('1');",
        "export const c = new Function('return 1');",
        "export const d = localStorage.getItem(me.name);",
      ].join("\n"),
    },
    (dir) => {
      const reglas = comprobarSeguridad(dir).map((i) => i.regla).sort();
      assert.deepEqual(reglas, [
        "cliente-eval",
        "cliente-html-crudo",
        "cliente-localstorage-nombre",
        "cliente-new-function",
      ]);
    },
  );
});
