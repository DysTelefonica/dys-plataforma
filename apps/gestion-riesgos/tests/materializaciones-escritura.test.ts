import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SOLO_CALIDAD_DECISION_NC,
  ERROR_SUPLANTACION_MATERIALIZACION,
  registrarRutasMaterializaciones,
} from "../src/server/materializaciones-escritura.js";
import {
  decisionNcContextoResponseSchema,
  decisionNcMutadaResponseSchema,
  editarMaterializacionBodySchema,
  guardarDecisionNcBodySchema,
  materializacionMutadaResponseSchema,
  materializarRiesgoBodySchema,
} from "../src/shared/materializaciones.js";
import { SUPLANTACION } from "../src/shared/me.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de Fase 4B (CAP-9)", () => {
  it("valida cuerpos y respuestas de materializaciones y decisión NC", () => {
    expect(
      materializarRiesgoBodySchema.parse({ fecha: "2026-12-28", idPlanContingencia: 1 }),
    ).toEqual({ fecha: "2026-12-28", idPlanContingencia: 1 });
    expect(materializarRiesgoBodySchema.safeParse({ fecha: "  " }).success).toBe(false);

    expect(
      editarMaterializacionBodySchema.parse({ fecha: "2026-12-29", idPlanContingencia: null }),
    ).toEqual({ fecha: "2026-12-29", idPlanContingencia: null });

    expect(guardarDecisionNcBodySchema.parse({ accion: "no-nc" })).toEqual({ accion: "no-nc" });
    expect(guardarDecisionNcBodySchema.parse({ accion: "vincular-nc", idNc: 42 })).toEqual({
      accion: "vincular-nc",
      idNc: 42,
    });
    expect(guardarDecisionNcBodySchema.safeParse({ accion: "vincular-nc" }).success).toBe(false);
    expect(guardarDecisionNcBodySchema.parse({ accion: "revocar" })).toEqual({ accion: "revocar" });

    expect(
      materializacionMutadaResponseSchema.parse({
        idMaterializacion: 1,
        idRiesgo: 3,
        idEdicion: 2,
        codigoRiesgo: "R001",
        estado: "Materializado",
        fechaEstado: "2026-12-28",
        fechaMaterializado: "2026-12-28",
        esMaterializacion: true,
        idPlanContingencia: 1,
        requierePlanContingencia: true,
        fechaMaxProximaPublicacion: "2027-01-05",
      }).idMaterializacion,
    ).toBe(1);

    expect(
      decisionNcMutadaResponseSchema.parse({
        idMaterializacion: 1,
        idRiesgo: 3,
        idNc: 42,
        codigoNc: "NC-PRUEBA-001",
        paraNc: "Sí",
        fechaDecision: "2026-12-30",
        estadoDecision: "vinculada",
      }).estadoDecision,
    ).toBe("vinculada");

    expect(
      decisionNcContextoResponseSchema.parse({
        proyecto: { idProyecto: 1, proyecto: "EXP-PRUEBA-01", nombreProyecto: "Proyecto Prueba" },
        riesgo: { idRiesgo: 3, codigo: "R001", descripcion: "Desc", estado: "Materializado" },
        idInicial: 1,
        materializaciones: [],
        ncsDisponibles: [],
      }).idInicial,
    ).toBe(1);
  });
});

describe("guardias de rutas de Fase 4B (CAP-9) sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS_MUTACION = [
    ["POST", "/api/gestiones/1/riesgos/10/materializaciones"],
    ["PATCH", "/api/gestiones/1/riesgos/10/materializaciones/5"],
    ["POST", "/api/gestiones/1/riesgos/10/materializaciones/quitar"],
    ["PUT", "/api/gestiones/1/riesgos/10/materializaciones/5/decision"],
  ] as const;

  const RUTAS_SOLO_CALIDAD = [
    ["GET", "/api/gestiones/1/riesgos/10/materializaciones/decision"],
    ["PUT", "/api/gestiones/1/riesgos/10/materializaciones/5/decision"],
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

  it("devuelve 503 sin base de datos para Calidad en todas las rutas de Fase 4B", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const [method, url] of [
      ["GET", "/api/gestiones/1/riesgos/10/materializaciones/decision"],
      ...RUTAS_MUTACION,
    ] as const) {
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

  it.each(RUTAS_MUTACION)(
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
        payload: {},
      });
      expect(res.statusCode).toBe(403);
    },
  );

  it.each(RUTAS_SOLO_CALIDAD)(
    "rechaza 403 a Técnico en %s %s ANTES de consultar BD",
    async (method, url) => {
      const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: paseTecnico,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "GET" ? undefined : { accion: "no-nc" },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe(ERROR_SOLO_CALIDAD_DECISION_NC);
    },
  );

  it.each(RUTAS_MUTACION)(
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
      registrarRutasMaterializaciones(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_MATERIALIZACION,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it("valida 400 cuando los parámetros de ruta o consulta son inválidos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const casos: readonly ["GET" | "POST" | "PATCH" | "PUT", string][] = [
      ["POST", "/api/gestiones/abc/riesgos/1/materializaciones"],
      ["PATCH", "/api/gestiones/1/riesgos/1/materializaciones/0"],
      ["POST", "/api/gestiones/1/riesgos/0/materializaciones/quitar"],
      ["GET", "/api/gestiones/1/riesgos/abc/materializaciones/decision"],
      ["GET", "/api/gestiones/1/riesgos/1/materializaciones/decision?idMat=abc"],
      ["PUT", "/api/gestiones/1/riesgos/1/materializaciones/xyz/decision"],
    ];
    for (const [method, url] of casos) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "GET" ? undefined : {},
      });
      expect(res.statusCode).toBe(400);
    }
  });
});
