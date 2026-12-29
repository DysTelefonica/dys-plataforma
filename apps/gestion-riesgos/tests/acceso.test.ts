import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const SIN_SESION = { error: "Sesión no iniciada." };
const SIN_ACCESO = {
  error: "No tiene acceso a Gestión de Riesgos. Pídalo a quien administra la Lanzadera.",
};
const SUPLANTANDO = {
  error:
    "No se puede entrar en Gestión de Riesgos con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
  codigo: "suplantacion",
};

let claves: Claves;
let app: FastifyInstance;
let lineas: string[];

async function arrancar(webRoot?: string): Promise<void> {
  lineas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  app = await buildApp(
    loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), APP_COMMIT: "abc1234" }),
    {
      webRoot,
      logger: createLogger({
        serviceName: "prueba",
        environment: "test",
        level: "DEBUG",
        stdout: sink,
        stderr: sink,
      }),
    },
  );
}

beforeEach(async () => {
  claves = await crearClaves();
  await arrancar();
});
afterEach(() => app.close());

const me = (pase?: string) =>
  app.inject({ url: "/api/me", headers: pase ? { [CABECERA_PASE]: pase } : {} });

describe("sin pase", () => {
  it("healthz es pública y devuelve el commit", async () => {
    const res = await app.inject({ url: "/api/healthz" });
    expect([res.statusCode, res.json()]).toEqual([200, { status: "ok", commit: "abc1234" }]);
  });

  it.each([
    ["GET", "/api/me"],
    ["GET", "/api/no-existe"],
    ["GET", "/api"],
    ["POST", "/api/me"],
    ["POST", "/api/healthz"],
  ] as const)("%s %s responde 401", async (method, url) => {
    const res = await app.inject({ method, url });
    expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
  });
});

describe("con pase", () => {
  it.each([
    ["administrador", true, ["EsUsuarioAdministrador"]],
    ["administrador", true, ["EsUsuarioAdministrador", "EsUsuarioCalidad", "EsUsuarioTecnico"]],
    ["calidad", true, ["EsUsuarioCalidad"]],
    ["calidad", true, ["EsUsuarioCalidad", "EsUsuarioTecnico"]],
    ["tecnico", false, ["EsUsuarioTecnico"]],
    ["tecnico", false, ["EsUsuarioEconomia"]],
  ])("como %s (tablero: %s) entra con %j", async (rol, tablero, permisos) => {
    const res = await me(
      await firmarPase(claves, Object.fromEntries(permisos.map((p) => [p, true]))),
    );
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona Prueba01", rol, tablero },
    ]);
  });

  it("admin_general entra como administrador aunque tenga EsUsuarioSinAcceso", async () => {
    const pase = await firmarPase(claves, { EsUsuarioSinAcceso: true }, { admin_general: true });
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona Prueba01", rol: "administrador", tablero: true },
    ]);
  });

  it("rechaza con 403 si no tiene permisos", async () => {
    const pase = await firmarPase(claves, {});
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([403, SIN_ACCESO]);
  });

  it("rechaza con 403 si tiene EsUsuarioSinAcceso", async () => {
    const pase = await firmarPase(claves, { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true });
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([403, SIN_ACCESO]);
  });

  it("rechaza con 401 un pase caducado", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const pase = await firmarPase(
      claves,
      { EsUsuarioTecnico: true },
      { iat: ahora - 120, exp: ahora - 60 },
    );
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
  });

  it("rechaza con 401 un pase de otra aplicación", async () => {
    const pase = await firmarPase(claves, { EsUsuarioTecnico: true }, { aud: "nc" });
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
  });

  it.each(["ver", "actuar"] as const)(
    "rechaza con 403 la suplantación (%s) mientras no hay base de auditoría",
    async (modo) => {
      const pase = await firmarPase(
        claves,
        { EsUsuarioTecnico: true },
        {
          suplantacion: {
            actor_id_lanzadera: "7",
            actor_nombre: "Persona Prueba09",
            modo,
          },
        },
      );
      const res = await me(pase);
      expect([res.statusCode, res.json()]).toEqual([403, SUPLANTANDO]);
    },
  );

  it("no escribe nombres en el registro estructurado", async () => {
    const res = await me(await firmarPase(claves, { EsUsuarioCalidad: true }));
    expect(res.statusCode).toBe(200);
    expect(lineas.join("\n")).not.toContain("Persona Prueba01");
  });

  it("oculta detalles internos en errores 500", async () => {
    app.get("/api/fallo-interno", async () => {
      throw new Error("detalle secreto interno");
    });
    const res = await app.inject({
      url: "/api/fallo-interno",
      headers: { [CABECERA_PASE]: await firmarPase(claves) },
    });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("detalle secreto interno");
  });
});

describe("con la web compilada", () => {
  let raiz: string;
  beforeEach(async () => {
    raiz = await mkdtemp(join(tmpdir(), "riesgos-web-"));
    await writeFile(join(raiz, "index.html"), "<title>web</title>");
    await app.close();
    await arrancar(raiz);
  });
  afterEach(async () => {
    await app.close();
    await rm(raiz, { recursive: true, force: true });
  });

  it("sirve index.html en rutas SPA y 404 en /api desconocida", async () => {
    for (const url of ["/", "/cualquier/ruta"]) {
      const res = await app.inject({ url });
      expect([res.statusCode, res.body]).toEqual([200, "<title>web</title>"]);
    }
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };
    expect((await app.inject({ url: "/api/no-existe", headers })).statusCode).toBe(404);
  });

  it("responde 404 si falta una captura de ayuda", async () => {
    await mkdir(join(raiz, "ayuda-capturas"), { recursive: true });
    await writeFile(join(raiz, "ayuda-capturas", "inicio.webp"), "RIFF");
    const ok = await app.inject({ url: "/ayuda-capturas/inicio.webp" });
    expect([ok.statusCode, ok.body]).toEqual([200, "RIFF"]);

    const res = await app.inject({ url: "/ayuda-capturas/no-existe.webp" });
    expect([res.statusCode, res.json()]).toEqual([404, { error: "Not Found" }]);
  });

  it("impide registrar rutas fuera de /api", () => {
    expect(() => app.get("/otra", async () => "datos")).toThrow("GET /otra");
  });
});
