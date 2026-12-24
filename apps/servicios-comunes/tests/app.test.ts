import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  APLICACIONES,
  CABECERA_PASE,
  type Claves,
  crearClaves,
  entorno,
  firmarPase,
} from "./ayudas.js";

const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  version: "test",
  enabled: false,
});

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** App con identidad del pase (JWKS configurado), como en producción. */
async function appConPase(extra: Record<string, string> = {}, webRoot?: string) {
  const claves = await crearClaves();
  const config = loadConfig(
    entorno({ NODE_ENV: "production", LANZADERA_JWKS: JSON.stringify(claves.jwks), ...extra }),
  );
  app = await buildApp(config, { logger, ...(webRoot && { webRoot }) });
  return { app, claves };
}

const me = (a: FastifyInstance, pase?: string) =>
  a.inject({ method: "GET", url: "/api/me", headers: pase ? { [CABECERA_PASE]: pase } : {} });

describe("GET /api/healthz", () => {
  it("responde sin identidad con estado y commit", async () => {
    const { app: a } = await appConPase();
    const res = await a.inject({ method: "GET", url: "/api/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "test" });
  });
});

describe("GET /api/me", () => {
  it("sin pase responde 401", async () => {
    const { app: a } = await appConPase();
    const res = await me(a);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Sesión no iniciada." });
  });

  it("con un pase válido responde 200 con la persona, sus permisos y sus aplicaciones", async () => {
    const { app: a, claves } = await appConPase();
    const res = await me(a, await firmarPase(claves));
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo).toEqual({
      name: "Persona de prueba",
      adminGeneral: false,
      permisosPorAplicacion: {
        alfa: expect.objectContaining({ EsUsuarioTecnico: true, EsUsuarioSinAcceso: false }),
        beta: expect.objectContaining({ EsUsuarioCalidad: true, EsUsuarioSinAcceso: true }),
      },
      // alfa: tiene su permiso; beta: lo tiene pero está sin acceso; gamma: no consta.
      aplicaciones: [{ clave: "alfa", nombre: "Aplicación Alfa" }],
    });
    expect(cuerpo).not.toHaveProperty("impersonation");
    expect(res.body).not.toContain("healthz");
    expect(res.body).not.toContain(".invalid");
  });

  it("cada persona ve solo las aplicaciones donde tiene el permiso de su entrada", async () => {
    const { app: a, claves } = await appConPase();
    const pase = await firmarPase(claves, {
      permisos: [
        { clave: "beta", permisos: ["EsUsuarioCalidad"] },
        { clave: "gamma", permisos: ["EsUsuarioTecnico"] },
      ],
    });
    expect((await me(a, pase)).json().aplicaciones).toEqual([
      { clave: "beta", nombre: "Aplicación Beta" },
    ]);
  });

  it("el administrador general ve todas las aplicaciones configuradas", async () => {
    const { app: a, claves } = await appConPase();
    const res = await me(a, await firmarPase(claves, { adminGeneral: true, permisos: [] }));
    expect(res.json().adminGeneral).toBe(true);
    expect(res.json().aplicaciones).toEqual(
      APLICACIONES.map(({ clave, nombre }) => ({ clave, nombre })),
    );
  });

  it("un pase para otra aud responde 401", async () => {
    const { app: a, claves } = await appConPase();
    expect((await me(a, await firmarPase(claves, { aud: "otra-aplicacion" }))).statusCode).toBe(
      401,
    );
  });

  it("un pase firmado con otra clave responde 401", async () => {
    const { app: a } = await appConPase();
    const otra: Claves = await crearClaves();
    expect((await me(a, await firmarPase(otra))).statusCode).toBe(401);
  });

  it("una suplantación se muestra sin motivo ni fin previsto", async () => {
    const { app: a, claves } = await appConPase({ SUPLANTACION_PERMITIDA: "1" });
    const pase = await firmarPase(claves, {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Admin de prueba", modo: "ver" },
    });
    const res = await me(a, pase);
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBe("Persona de prueba");
    expect(res.json().impersonation).toEqual({ actor: "Admin de prueba", mode: "ver" });
  });

  it("con la suplantación no permitida, un pase de suplantación responde 401", async () => {
    const { app: a, claves } = await appConPase();
    const pase = await firmarPase(claves, {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Admin de prueba", modo: "ver" },
    });
    expect((await me(a, pase)).statusCode).toBe(401);
  });
});

describe("escrituras durante una suplantación", () => {
  it("con «ver», una escritura responde 403", async () => {
    const { app: a, claves } = await appConPase({ SUPLANTACION_PERMITIDA: "1" });
    const pase = await firmarPase(claves, {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Admin de prueba", modo: "ver" },
    });
    const res = await a.inject({
      method: "POST",
      url: "/api/cualquiera",
      headers: { [CABECERA_PASE]: pase },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Solo lectura: estás viendo como otra persona" });
  });
});

describe("identidad simulada", () => {
  it("en test (sin LANZADERA_JWKS) existe y es administradora general", async () => {
    app = await buildApp(loadConfig(entorno()), { logger });
    const res = await me(app);
    expect(res.statusCode).toBe(200);
    expect(res.json().adminGeneral).toBe(true);
    expect(res.json().aplicaciones).toHaveLength(APLICACIONES.length);
  });

  it("fuera de development y test el arranque falla sin LANZADERA_JWKS", async () => {
    const config = { ...loadConfig(entorno()), nodeEnv: "production" };
    await expect(buildApp(config, { logger })).rejects.toThrow(/simulada/);
  });
});

describe("web estática", () => {
  it("con webRoot sirve index.html en cualquier ruta que no sea de la API", async () => {
    const raiz = await mkdtemp(join(tmpdir(), "sc-web-"));
    try {
      await writeFile(join(raiz, "index.html"), "<!doctype html><title>web</title>");
      const { app: a } = await appConPase({}, raiz);
      for (const url of ["/", "/cualquier/ruta"]) {
        const res = await a.inject({ method: "GET", url });
        expect(res.statusCode).toBe(200);
        expect(res.body).toContain("<title>web</title>");
      }
      expect((await a.inject({ method: "GET", url: "/api/nada" })).statusCode).toBe(401);
    } finally {
      await app?.close();
      app = undefined;
      await rm(raiz, { recursive: true, force: true });
    }
  });
});
