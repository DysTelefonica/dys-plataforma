import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import {
  ERROR_SUPLANTACION_BIBLIOTECA,
  registrarRutasBiblioteca,
  SOLO_CALIDAD_BIBLIOTECA,
} from "../src/server/biblioteca.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SOLO_CALIDAD_VISADO,
  ERROR_SUPLANTACION_ESTADO,
  registrarRutasEstadosRiesgoEscritura,
} from "../src/server/estados-riesgo-escritura.js";
import {
  actualizarBibliotecaBodySchema,
  bibliotecaUsoRespuestaSchema,
  crearBibliotecaBodySchema,
} from "../src/shared/biblioteca.js";
import {
  cancelarAceptacionBodySchema,
  estadoRiesgoMutadoResponseSchema,
  proponerAceptacionBodySchema,
  proponerRetiradaBodySchema,
  visarEstadoBodySchema,
} from "../src/shared/estados-riesgo.js";
import { SUPLANTACION } from "../src/shared/me.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de Fase 4A (CAP-8 y CAP-13)", () => {
  it("valida cuerpos y respuestas de aceptación, retirada y biblioteca", () => {
    expect(
      proponerAceptacionBodySchema.parse({
        justificacion: "Impacto asumible",
        fecha: "2026-12-30",
      }),
    ).toEqual({ justificacion: "Impacto asumible", fecha: "2026-12-30" });
    expect(proponerAceptacionBodySchema.safeParse({ justificacion: "   " }).success).toBe(false);

    expect(cancelarAceptacionBodySchema.parse({ nuevaMitigacion: "Mitigar" })).toEqual({
      nuevaMitigacion: "Mitigar",
    });

    expect(visarEstadoBodySchema.parse({ accion: "aprobar", fecha: "" })).toEqual({
      accion: "aprobar",
      fecha: undefined,
    });
    expect(visarEstadoBodySchema.safeParse({ accion: "otra" }).success).toBe(false);

    expect(
      proponerRetiradaBodySchema.parse({
        fechaRetirado: "2026-12-28",
        justificacion: "Riesgo superado",
      }),
    ).toEqual({ fechaRetirado: "2026-12-28", justificacion: "Riesgo superado" });

    expect(
      estadoRiesgoMutadoResponseSchema.parse({
        idRiesgo: 3,
        idEdicion: 2,
        estado: "Retirado",
        fechaEstado: "2026-12-30",
        mitigacion: "Mitigar",
        requierePlanContingencia: false,
        accionesCerradas: 2,
        fechaMaxProximaPublicacion: "2027-01-06",
      }).accionesCerradas,
    ).toBe(2);

    expect(
      crearBibliotecaBodySchema.parse({
        familia: "Suministro",
        descripcion: "Retraso por aduanas en equipamiento",
      }),
    ).toMatchObject({ familia: "Suministro", activo: "Sí" });

    expect(
      actualizarBibliotecaBodySchema.safeParse({
        familia: "Suministro",
        descripcion: "Descripción actualizada",
        activo: "Invalido",
      }).success,
    ).toBe(false);

    expect(
      bibliotecaUsoRespuestaSchema.parse({
        idRiesgoTipo: 1,
        codigo: "BIB-001",
        esReservadoRetipificacion: false,
        usadoEnRiesgos: 2,
        proyectos: [
          {
            idProyecto: 1,
            proyecto: "EXP-PRUEBA-01",
            nombreProyecto: "Proyecto Prueba Uno",
            riesgos: 2,
          },
        ],
      }).usadoEnRiesgos,
    ).toBe(2);
  });
});

describe("guardias de rutas de Fase 4A (CAP-8 y CAP-13) sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS_MUTACION_ESTADOS = [
    ["POST", "/api/gestiones/1/riesgos/10/aceptacion"],
    ["DELETE", "/api/gestiones/1/riesgos/10/aceptacion"],
    ["POST", "/api/gestiones/1/riesgos/10/aceptacion/visar"],
    ["POST", "/api/gestiones/1/riesgos/10/retirada"],
    ["DELETE", "/api/gestiones/1/riesgos/10/retirada"],
    ["POST", "/api/gestiones/1/riesgos/10/retirada/visar"],
  ] as const;

  const RUTAS_MUTACION_BIBLIOTECA = [
    ["POST", "/api/biblioteca"],
    ["PUT", "/api/biblioteca/1"],
    ["DELETE", "/api/biblioteca/1"],
  ] as const;

  const TODAS_MUTACIONES = [...RUTAS_MUTACION_ESTADOS, ...RUTAS_MUTACION_BIBLIOTECA] as const;

  const RUTAS_SOLO_CALIDAD = [
    ["POST", "/api/gestiones/1/riesgos/10/aceptacion/visar", ERROR_SOLO_CALIDAD_VISADO],
    ["POST", "/api/gestiones/1/riesgos/10/retirada/visar", ERROR_SOLO_CALIDAD_VISADO],
    ["GET", "/api/biblioteca/1/uso", SOLO_CALIDAD_BIBLIOTECA],
    ["POST", "/api/biblioteca", SOLO_CALIDAD_BIBLIOTECA],
    ["PUT", "/api/biblioteca/1", SOLO_CALIDAD_BIBLIOTECA],
    ["DELETE", "/api/biblioteca/1", SOLO_CALIDAD_BIBLIOTECA],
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

  it("devuelve 503 sin base de datos para Calidad en todas las rutas de Fase 4A", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const [method, url] of [["GET", "/api/biblioteca/1/uso"], ...TODAS_MUTACIONES] as const) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "GET" ? undefined : {},
      });
      expect(res.statusCode).toBe(503);
    }
  });

  it.each(TODAS_MUTACIONES)(
    "rechaza 403 CSRF si %s %s llega con sec-fetch-site cross-site",
    async (method, url) => {
      const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          "sec-fetch-site": "cross-site",
        },
        payload: method === "DELETE" ? undefined : {},
      });
      expect(res.statusCode).toBe(403);
    },
  );

  it.each(RUTAS_SOLO_CALIDAD)(
    "rechaza 403 a Técnico en %s %s ANTES de consultar BD",
    async (method, url, expectedError) => {
      const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: paseTecnico,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "GET" || method === "DELETE" ? undefined : {},
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe(expectedError);
    },
  );

  it.each(RUTAS_MUTACION_ESTADOS)(
    "rechaza «Ver como» con 403 codigo: suplantacion en %s %s ANTES de tocar BD",
    async (method, url) => {
      const mini = Fastify();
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
      registrarRutasEstadosRiesgoEscritura(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: method === "DELETE" ? undefined : {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_ESTADO,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it.each(RUTAS_MUTACION_BIBLIOTECA)(
    "rechaza «Ver como» con 403 codigo: suplantacion en %s %s ANTES de tocar BD",
    async (method, url) => {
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
      registrarRutasBiblioteca(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: method === "DELETE" ? undefined : {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_BIBLIOTECA,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it("valida 400 cuando los parámetros de ruta son inválidos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const casos: readonly ["GET" | "POST" | "PUT" | "DELETE", string][] = [
      ["POST", "/api/gestiones/abc/riesgos/1/aceptacion"],
      ["DELETE", "/api/gestiones/1/riesgos/0/aceptacion"],
      ["POST", "/api/gestiones/1/riesgos/xyz/aceptacion/visar"],
      ["POST", "/api/gestiones/0/riesgos/1/retirada"],
      ["DELETE", "/api/gestiones/1/riesgos/abc/retirada"],
      ["POST", "/api/gestiones/1/riesgos/0/retirada/visar"],
      ["GET", "/api/biblioteca/abc/uso"],
      ["PUT", "/api/biblioteca/0"],
      ["DELETE", "/api/biblioteca/abc"],
    ];
    for (const [method, url] of casos) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "GET" || method === "DELETE" ? undefined : {},
      });
      expect(res.statusCode).toBe(400);
    }
  });
});
