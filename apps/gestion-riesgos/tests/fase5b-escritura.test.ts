import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SOLO_CALIDAD_PUBLICACION,
  ERROR_SUPLANTACION_PUBLICACION,
} from "../src/server/publicacion-escritura.js";
import { registrarRutasPublicacionPublicar } from "../src/server/publicacion-publicar-rutas.js";
import { publicarEdicionBodySchema } from "../src/shared/anexos-publicacion.js";
import { SUPLANTACION } from "../src/shared/me.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquema Zod de Fase 5B: publicar edición", () => {
  it("exige la marca de última edición cargada en la pantalla", () => {
    expect(publicarEdicionBodySchema.parse({ propuestaEsUltimaEdicion: true })).toEqual({
      propuestaEsUltimaEdicion: true,
    });
    expect(publicarEdicionBodySchema.parse({ propuestaEsUltimaEdicion: false })).toEqual({
      propuestaEsUltimaEdicion: false,
    });
    expect(publicarEdicionBodySchema.safeParse({}).success).toBe(false);
    expect(publicarEdicionBodySchema.safeParse({ propuestaEsUltimaEdicion: "sí" }).success).toBe(
      false,
    );
  });
});

describe("guardias de la ruta de publicación (Fase 5B) sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("devuelve 503 sin base de datos para Calidad", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(res.statusCode).toBe(503);
  });

  it("rechaza 403 CSRF si la petición llega con sec-fetch-site cross-site", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "cross-site" },
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rechaza 403 a Técnico ANTES de consultar la base de datos", async () => {
    const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: { [CABECERA_PASE]: paseTecnico, "sec-fetch-site": "same-origin" },
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe(ERROR_SOLO_CALIDAD_PUBLICACION);
  });

  it("rechaza «Ver como» con 403 codigo: suplantacion ANTES de tocar la base de datos", async () => {
    const mini = Fastify();
    mini.addHook("onRequest", async (request) => {
      request.identidad = {
        usuarioId: "3",
        nombre: "Persona Prueba03",
        tieneAcceso: true,
        rol: "calidad",
        suplantacion: {
          actor: { id: "7", nombre: "Persona Prueba09" },
          sujeto: { id: "3", nombre: "Persona Prueba03" },
          modo: "ver",
        },
      };
    });
    registrarRutasPublicacionPublicar(mini);
    try {
      const res = await mini.inject({
        method: "POST",
        url: "/api/gestiones/1/publicacion/publicar",
        payload: { propuestaEsUltimaEdicion: false },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({
        error: ERROR_SUPLANTACION_PUBLICACION,
        codigo: SUPLANTACION,
      });
    } finally {
      await mini.close();
    }
  });

  it("valida 400 cuando el identificador o el cuerpo no son válidos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const casos: readonly [string, Record<string, unknown> | undefined][] = [
      ["/api/gestiones/abc/publicacion/publicar", { propuestaEsUltimaEdicion: false }],
      ["/api/gestiones/0/publicacion/publicar", { propuestaEsUltimaEdicion: false }],
      ["/api/gestiones/1/publicacion/publicar", {}],
      ["/api/gestiones/1/publicacion/publicar", undefined],
    ];
    for (const [url, payload] of casos) {
      const res = await app.inject({
        method: "POST",
        url,
        headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
        payload,
      });
      expect(res.statusCode, url).toBe(400);
    }
  });

  it("devuelve 503 si falta el almacén de informes antes de tocar la base de datos", async () => {
    const mini = Fastify();
    mini.addHook("onRequest", async (request) => {
      request.identidad = {
        usuarioId: "3",
        nombre: "Persona Prueba03",
        tieneAcceso: true,
        rol: "calidad",
      };
    });
    registrarRutasPublicacionPublicar(mini, {} as never, undefined);
    try {
      const res = await mini.inject({
        method: "POST",
        url: "/api/gestiones/1/publicacion/publicar",
        payload: { propuestaEsUltimaEdicion: false },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toContain("almacenamiento");
    } finally {
      await mini.close();
    }
  });
});
