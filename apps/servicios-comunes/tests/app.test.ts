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

  it("dice en datosReales si el entorno admite datos reales", async () => {
    const { app: a, claves } = await appConPase({ DATOS_REALES_PERMITIDOS: "1" });
    const res = await me(a, await firmarPase(claves));
    expect(res.json().datosReales).toBe(true);
  });

  it("con un pase válido responde 200 con la persona, sus permisos y sus aplicaciones", async () => {
    const { app: a, claves } = await appConPase();
    const res = await me(a, await firmarPase(claves));
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo).toEqual({
      id: "42",
      name: "Persona Prueba01",
      adminGeneral: false,
      datosReales: false,
      permisosPorAplicacion: {
        alfa: expect.objectContaining({ EsUsuarioTecnico: true, EsUsuarioSinAcceso: false }),
        beta: expect.objectContaining({ EsUsuarioCalidad: true, EsUsuarioSinAcceso: true }),
      },
      // alfa: tiene su permiso; beta: lo tiene pero está sin acceso; gamma: no consta.
      aplicaciones: [
        { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
      ],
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
      { clave: "beta", nombre: "Aplicación Beta", repositorio: "org-ejemplo/repo-beta" },
    ]);
  });

  it("el administrador general ve todas las aplicaciones configuradas", async () => {
    const { app: a, claves } = await appConPase();
    const res = await me(a, await firmarPase(claves, { adminGeneral: true, permisos: [] }));
    expect(res.json().adminGeneral).toBe(true);
    expect(res.json().aplicaciones).toEqual(
      APLICACIONES.map(({ clave, nombre, repositorio }) => ({ clave, nombre, repositorio })),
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
    expect(res.json().name).toBe("Persona Prueba01");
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
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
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

describe("notas del pase en el log", () => {
  async function conLog() {
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const claves = await crearClaves();
    const config = loadConfig(
      entorno({ NODE_ENV: "production", LANZADERA_JWKS: JSON.stringify(claves.jwks) }),
    );
    app = await buildApp(config, {
      logger: createLogger({
        serviceName: "prueba",
        environment: "test",
        version: "test",
        level: "INFO",
        stdout: sink,
        stderr: sink,
      }),
    });
    return { lineas, claves };
  }

  it("un pase rechazado se anota como «Pase rechazado» con su motivo, sin el pase", async () => {
    const { lineas } = await conLog();
    const ajeno = await firmarPase(await crearClaves());
    expect((await me(app as FastifyInstance, ajeno)).statusCode).toBe(401);
    const registro = lineas.join("");
    expect(registro).toContain("Pase rechazado: ");
    expect(registro).not.toContain("Pase con claims desconocidos");
    expect(registro).not.toContain(ajeno);
  });

  it("se anotan como claims desconocidos, con sus nombres y sin valores, no como «Pase rechazado»", async () => {
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const claves = await crearClaves();
    const config = loadConfig(
      entorno({ NODE_ENV: "production", LANZADERA_JWKS: JSON.stringify(claves.jwks) }),
    );
    app = await buildApp(config, {
      logger: createLogger({
        serviceName: "prueba",
        environment: "test",
        version: "test",
        level: "INFO",
        stdout: sink,
        stderr: sink,
      }),
    });

    const pase = await firmarPase(claves, { extra: { claim_nuevo: "valor-secreto-123" } });
    // El pase es válido: la petición entra, y el aviso es solo para quien mantiene la aplicación.
    expect((await me(app, pase)).statusCode).toBe(200);

    const registro = lineas.join("");
    const aviso = lineas.map((l) => JSON.parse(l)).find((e) => e.event.action === "identidad.pase");
    expect(aviso?.message).toBe("Pase con claims desconocidos");
    expect(aviso?.details).toEqual({ claims: ["claim_nuevo"] });
    expect(registro).not.toContain("Pase rechazado");
    expect(registro).not.toContain("valor-secreto-123");
  });
});
