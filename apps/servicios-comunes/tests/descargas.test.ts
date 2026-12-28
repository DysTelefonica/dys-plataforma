import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { crearClaves, entorno } from "./ayudas.js";

/*
 * `GET /descargas/dys/version.json` y `/descargas/dys/dys.cjs` (la puerta los publica en `/desarrollo/descargas/dys/`):
 * código público, sin sesión; solo esos dos nombres, solo GET y HEAD, desde la carpeta de la compilación.
 */

const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  version: "test",
  enabled: false,
});
const VERSION = JSON.stringify({ version: "9.9.9", fichero: "dys.cjs", sha256: "a".repeat(64) });
const PROGRAMA = "#!/usr/bin/env node\nconsole.log('dys');\n";

let app: FastifyInstance | undefined;
const carpetas: string[] = [];
afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const c of carpetas.splice(0)) await rm(c, { recursive: true, force: true });
});

async function carpetaTemporal(con: Record<string, string> = {}) {
  const c = await mkdtemp(join(tmpdir(), "sc-descargas-"));
  carpetas.push(c);
  for (const [nombre, texto] of Object.entries(con)) await writeFile(join(c, nombre), texto);
  return c;
}

async function arrancar(opciones: { carpetaDescargas?: string; webRoot?: string } = {}) {
  const claves = await crearClaves();
  const config = loadConfig(
    entorno({ NODE_ENV: "production", LANZADERA_JWKS: JSON.stringify(claves.jwks) }),
  );
  app = await buildApp(config, { logger, ...opciones });
  return app;
}

const publicadas = () =>
  carpetaTemporal({
    "version.json": VERSION,
    "dys.cjs": PROGRAMA,
    "desarrollo.cjs": "// el otro programa: no se publica",
  });

describe("las descargas de dys", () => {
  it("un fallo al leer el fichero es un error del servidor, no «no publicado»", async () => {
    const carpetaDescargas = await carpetaTemporal({ "version.json": VERSION });
    // Una carpeta donde debía estar el fichero: existe y no se puede leer.
    await mkdir(join(carpetaDescargas, "dys.cjs"));
    const a = await arrancar({ carpetaDescargas });
    expect((await a.inject("/descargas/dys/dys.cjs")).statusCode).toBe(500);
    expect((await a.inject("/descargas/dys/version.json")).statusCode).toBe(200);
  });

  it("sirven version.json y dys.cjs tal cual, sin sesión, con su tipo y sin guardarse en ninguna caché", async () => {
    const a = await arrancar({ carpetaDescargas: await publicadas() });
    for (const [nombre, tipo, cuerpo] of [
      ["version.json", "application/json; charset=utf-8", VERSION],
      ["dys.cjs", "text/javascript; charset=utf-8", PROGRAMA],
    ] as const) {
      const res = await a.inject({ method: "GET", url: `/descargas/dys/${nombre}` });
      expect(res.statusCode, nombre).toBe(200);
      expect(res.body, nombre).toBe(cuerpo);
      expect(res.headers["content-type"], nombre).toBe(tipo);
      expect(res.headers["cache-control"], nombre).toBe("no-cache");
      expect(res.headers["x-content-type-options"], nombre).toBe("nosniff");
      expect(res.headers["content-length"], nombre).toBe(String(Buffer.byteLength(cuerpo)));
    }
    expect(
      (await a.inject({ method: "GET", url: "/descargas/dys/dys.cjs" })).headers[
        "content-disposition"
      ],
    ).toBe('attachment; filename="dys.cjs"');
  });

  it("HEAD da las mismas cabeceras sin cuerpo", async () => {
    const a = await arrancar({ carpetaDescargas: await publicadas() });
    const res = await a.inject({ method: "HEAD", url: "/descargas/dys/dys.cjs" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("");
    expect(res.headers["content-length"]).toBe(String(Buffer.byteLength(PROGRAMA)));
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("ningún otro fichero se puede pedir por ahí, ni escapando de la carpeta, ni con la web delante", async () => {
    const raiz = await carpetaTemporal({ "index.html": "<!doctype html><title>web</title>" });
    const a = await arrancar({ carpetaDescargas: await publicadas(), webRoot: raiz });
    for (const url of [
      "/descargas/dys/desarrollo.cjs",
      "/descargas/dys/../desarrollo.cjs",
      "/descargas/dys/..%2Fdesarrollo.cjs",
      "/descargas/dys/%2e%2e/desarrollo.cjs",
      "/descargas/dys/%2e%2e%2fdesarrollo.cjs",
      "/descargas/dys/..%5Cdesarrollo.cjs",
      "/descargas/dys/dys.cjs/",
      "/descargas/dys/dys.cjs.map",
      "/descargas/dys/DYS.CJS",
      "/descargas/dys/",
      "/descargas/otro/dys.cjs",
      "/descargas/dys.cjs",
      "/descargas/",
    ]) {
      const res = await a.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain("el otro programa");
      expect(res.body, url).not.toContain("<title>web</title>");
    }
  });

  it("solo GET y HEAD: lo demás no escribe ni sirve nada", async () => {
    const carpeta = await publicadas();
    const a = await arrancar({ carpetaDescargas: carpeta });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const res = await a.inject({ method, url: "/descargas/dys/dys.cjs", payload: "x" });
      expect(res.statusCode, method).toBeGreaterThanOrEqual(400);
      expect(res.body, method).not.toContain("console.log");
    }
    expect((await a.inject({ method: "GET", url: "/descargas/dys/dys.cjs" })).body).toBe(PROGRAMA);
  });

  it("si los ficheros no existen (sin `cli:build`) responden 404 y la aplicación arranca igual", async () => {
    for (const carpeta of [await carpetaTemporal(), join(await carpetaTemporal(), "no-existe")]) {
      const a = await arrancar({ carpetaDescargas: carpeta });
      for (const nombre of ["version.json", "dys.cjs"]) {
        const res = await a.inject({ method: "GET", url: `/descargas/dys/${nombre}` });
        expect(res.statusCode, nombre).toBe(404);
      }
      expect((await a.inject({ method: "GET", url: "/api/healthz" })).statusCode).toBe(200);
      await a.close();
      app = undefined;
    }
  });

  it("sin carpeta indicada busca en la de la compilación, que en desarrollo no tiene nada: 404", async () => {
    const a = await arrancar();
    expect((await a.inject({ method: "GET", url: "/descargas/dys/dys.cjs" })).statusCode).toBe(404);
  });

  it("el resto del acceso no cambia: la API sigue pidiendo sesión y las rutas de la web siguen igual", async () => {
    const raiz = await carpetaTemporal({ "index.html": "<!doctype html><title>web</title>" });
    const a = await arrancar({ carpetaDescargas: await publicadas(), webRoot: raiz });
    expect((await a.inject({ method: "GET", url: "/api/me" })).statusCode).toBe(401);
    expect((await a.inject({ method: "GET", url: "/api/descargas/dys/dys.cjs" })).statusCode).toBe(
      401,
    );
    expect((await a.inject({ method: "GET", url: "/api/healthz" })).statusCode).toBe(200);
    const web = await a.inject({ method: "GET", url: "/cualquier/ruta" });
    expect(web.statusCode).toBe(200);
    expect(web.body).toContain("<title>web</title>");
  });
});
