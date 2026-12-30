import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registrarParserMultipart } from "../src/server/almacen-anexos.js";
import {
  ERROR_SUPLANTACION_ANEXOS,
  registrarRutasAnexosEscritura,
} from "../src/server/anexos-escritura.js";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SOLO_CALIDAD_PUBLICACION,
  ERROR_SUPLANTACION_PUBLICACION,
  registrarRutasPublicacion,
} from "../src/server/publicacion-escritura.js";
import {
  guardarNotasCalidadBodySchema,
  rechazarPublicacionBodySchema,
  renombrarAnexoBodySchema,
} from "../src/shared/anexos-publicacion.js";
import { SUPLANTACION } from "../src/shared/me.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de Fase 5A (CAP-12 y CAP-14)", () => {
  it("valida renombrado de anexo, motivo de rechazo y notas de Calidad", () => {
    expect(renombrarAnexoBodySchema.parse({ titulo: "  Acta revisada  " })).toEqual({
      titulo: "Acta revisada",
    });
    expect(renombrarAnexoBodySchema.safeParse({ titulo: "   " }).success).toBe(false);

    expect(rechazarPublicacionBodySchema.parse({ motivo: "Falta plan de contingencia" })).toEqual({
      motivo: "Falta plan de contingencia",
    });
    expect(rechazarPublicacionBodySchema.safeParse({ motivo: "" }).success).toBe(false);

    expect(guardarNotasCalidadBodySchema.parse({ notas: "  Revisar UTE  " })).toEqual({
      notas: "Revisar UTE",
    });
    expect(guardarNotasCalidadBodySchema.parse({ notas: "   " })).toEqual({ notas: null });
  });
});

describe("guardias de rutas de Fase 5A (CAP-12 y CAP-14) sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS_MUTACION_ANEXOS = [
    ["POST", "/api/gestiones/1/anexos", { ambito: "edicion" }],
    ["PATCH", "/api/gestiones/1/anexos/10", { titulo: "Nuevo título" }],
    ["DELETE", "/api/gestiones/1/anexos/10", undefined],
  ] as const;

  const RUTAS_MUTACION_PUBLICACION = [
    ["POST", "/api/gestiones/1/publicacion/evidencia-ute", {}],
    ["POST", "/api/gestiones/1/publicacion/suministradores/sincronizar", {}],
    ["POST", "/api/gestiones/1/publicacion/suministradores/5/evidencia", {}],
    ["DELETE", "/api/gestiones/1/publicacion/suministradores/5/evidencia", undefined],
    ["POST", "/api/gestiones/1/publicacion/proponer", {}],
    ["POST", "/api/gestiones/1/publicacion/quitar-propuesta", {}],
    ["POST", "/api/gestiones/1/publicacion/rechazar", { motivo: "Revisar valoración" }],
    ["PUT", "/api/gestiones/1/publicacion/notas", { notas: "Nota de revisión" }],
  ] as const;

  const TODAS_MUTACIONES = [...RUTAS_MUTACION_ANEXOS, ...RUTAS_MUTACION_PUBLICACION] as const;

  const RUTAS_SOLO_CALIDAD = [
    ["POST", "/api/gestiones/1/publicacion/rechazar", { motivo: "Falta plan" }],
    ["PUT", "/api/gestiones/1/publicacion/notas", { notas: "Nota interna" }],
  ] as const;

  beforeEach(async () => {
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("devuelve 503 sin base de datos para Calidad en todas las rutas de Fase 5A", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const rutasGet = [
      ["GET", "/api/gestiones/1/anexos/10/descargar", undefined],
      ["GET", "/api/gestiones/1/publicacion", undefined],
    ] as const;

    for (const [method, url, payload] of [...rutasGet, ...TODAS_MUTACIONES]) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(503);
    }
  });

  it.each(TODAS_MUTACIONES)(
    "rechaza 403 CSRF si %s %s llega con sec-fetch-site cross-site",
    async (method, url, payload) => {
      const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          "sec-fetch-site": "cross-site",
        },
        payload,
      });
      expect(res.statusCode).toBe(403);
    },
  );

  it.each(RUTAS_SOLO_CALIDAD)(
    "rechaza 403 a Técnico en %s %s ANTES de consultar BD",
    async (method, url, payload) => {
      const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: paseTecnico,
          "sec-fetch-site": "same-origin",
        },
        payload,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe(ERROR_SOLO_CALIDAD_PUBLICACION);
    },
  );

  it("rechaza con 400 la subida de anexo a nivel de plan (ambito=plan) ANTES de tocar BD o almacén", async () => {
    const pase = await firmarPase(claves, { EsUsuarioTecnico: true });
    const form = new FormData();
    form.set("ambito", "plan");
    form.set("titulo", "Anexo prohibido en plan");
    form.set("fichero", new File(["contenido"], "doc.pdf", { type: "application/pdf" }));
    const reqSim = new Request("http://local/api/gestiones/1/anexos", {
      method: "POST",
      body: form,
    });
    const contentType = reqSim.headers.get("content-type") ?? "";
    const payload = Buffer.from(await reqSim.arrayBuffer());

    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/anexos",
      headers: {
        [CABECERA_PASE]: pase,
        "sec-fetch-site": "same-origin",
        "content-type": contentType,
      },
      payload,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain("plan");
  });

  it.each(RUTAS_MUTACION_ANEXOS)(
    "rechaza «Ver como» con 403 codigo: suplantacion en %s %s ANTES de tocar BD",
    async (method, url, payload) => {
      const mini = Fastify();
      registrarParserMultipart(mini);
      mini.addHook("onRequest", async (request) => {
        request.identidad = {
          usuarioId: "1",
          nombre: "Persona Prueba01",
          tieneAcceso: true,
          rol: "calidad",
          suplantacion: {
            actor: { id: "7", nombre: "Persona Prueba09" },
            sujeto: { id: "1", nombre: "Persona Prueba01" },
            modo: "ver",
          },
        };
      });
      registrarRutasAnexosEscritura(mini);
      try {
        const res = await mini.inject({ method, url, payload });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_ANEXOS,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it.each(RUTAS_MUTACION_PUBLICACION)(
    "rechaza «Ver como» con 403 codigo: suplantacion en %s %s ANTES de tocar BD",
    async (method, url, payload) => {
      const mini = Fastify();
      registrarParserMultipart(mini);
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
      registrarRutasPublicacion(mini);
      try {
        const res = await mini.inject({ method, url, payload });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_PUBLICACION,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it("valida 400 cuando los parámetros o cuerpos son inválidos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const casos: readonly [
      "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
      string,
      Record<string, unknown> | undefined,
    ][] = [
      ["GET", "/api/gestiones/abc/publicacion", undefined],
      ["GET", "/api/gestiones/1/anexos/0/descargar", undefined],
      ["PATCH", "/api/gestiones/1/anexos/10", { titulo: "   " }],
      ["POST", "/api/gestiones/1/publicacion/rechazar", { motivo: "  " }],
      ["POST", "/api/gestiones/0/publicacion/proponer", {}],
      ["DELETE", "/api/gestiones/1/publicacion/suministradores/xyz/evidencia", undefined],
    ];
    for (const [method, url, payload] of casos) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(400);
    }
  });
});
