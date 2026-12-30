import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SUPLANTACION_PLAN,
  registrarRutasPlanesEscritura,
} from "../src/server/planes-escritura.js";
import { SUPLANTACION } from "../src/shared/me.js";
import {
  accionPlanBodySchema,
  actualizarPlanBodySchema,
  crearPlanBodySchema,
  etiquetaDisparadorPlan,
  guardarPriorizacionBodySchema,
  priorizacionRespuestaSchema,
  tipoPlanARuta,
} from "../src/shared/planes-escritura.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de planes, acciones y priorización", () => {
  it("valida cuerpos y respuestas de planes, acciones y priorización", () => {
    const plan = crearPlanBodySchema.parse({
      tipo: "mitigacion",
      disparador: "Seguimiento semanal de entregables",
    });
    expect(plan.fechaActivacion).toBeNull();
    expect(actualizarPlanBodySchema.safeParse({ disparador: "Nuevo disparador" }).success).toBe(
      true,
    );
    expect(crearPlanBodySchema.safeParse({ tipo: "mitigacion", disparador: "   " }).success).toBe(
      false,
    );

    const accion = accionPlanBodySchema.parse({
      accion: "Revisar entregas parciales",
      responsable: "Persona Prueba01",
      fechaInicio: "",
      fechaFinPrevista: "2027-01-15",
      fechaFinReal: null,
    });
    expect(accion.fechaInicio).toBeNull();
    expect(accion.fechaFinPrevista).toBe("2027-01-15");
    expect(
      accionPlanBodySchema.safeParse({
        accion: "Acción inválida",
        responsable: "Persona Prueba01",
        fechaInicio: "15/01/2027",
      }).success,
    ).toBe(false);

    const prioBody = guardarPriorizacionBodySchema.parse({
      priorizaciones: [
        { idRiesgo: 3, priorizacion: 1 },
        { idRiesgo: 5, priorizacion: 2 },
      ],
    });
    expect(prioBody.priorizaciones).toHaveLength(2);

    const prioRes = priorizacionRespuestaSchema.parse({
      proyecto: {
        idProyecto: 1,
        proyecto: "EXP-PRUEBA-01",
        nombreProyecto: "Proyecto Prueba Uno",
        cerrado: false,
      },
      edicion: {
        idEdicion: 2,
        edicion: 3,
        publicada: false,
        esEdicionActiva: true,
        propuestaEsUltimaEdicion: false,
        fechaEdicion: "2026-12-15",
        fechaPublicacion: null,
      },
      puedeEditar: true,
      totalActivos: 1,
      riesgos: [
        {
          idRiesgo: 3,
          codigo: "R001",
          descripcion: "Retraso de componentes",
          causaRaiz: "Dependencia externa",
          valoracion: "Alto",
          estado: "Abierto",
          priorizacion: 1,
          priorizacionEdicionAnterior: 2,
        },
      ],
    });
    expect(prioRes.totalActivos).toBe(1);
    expect(tipoPlanARuta("PM")).toBe("mitigacion");
    expect(tipoPlanARuta("PC")).toBe("contingencia");
    expect(etiquetaDisparadorPlan("PM")).toBe("Denominación");
    expect(etiquetaDisparadorPlan("PC")).toBe("Disparador");
  });
});

describe("guardias de rutas de planes, acciones y priorización sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS_ESCRITURA = [
    ["POST", "/api/gestiones/1/riesgos/10/planes"],
    ["PUT", "/api/gestiones/1/riesgos/10/planes/mitigacion/1"],
    ["DELETE", "/api/gestiones/1/riesgos/10/planes/contingencia/1"],
    ["POST", "/api/gestiones/1/riesgos/10/planes/mitigacion/1/acciones"],
    ["PUT", "/api/gestiones/1/riesgos/10/planes/mitigacion/1/acciones/2"],
    ["DELETE", "/api/gestiones/1/riesgos/10/planes/contingencia/1/acciones/2"],
    ["PUT", "/api/gestiones/1/priorizacion"],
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

  it("devuelve 503 sin base de datos en GET /priorizacion y en todas las rutas de escritura", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const [method, url] of [
      ["GET", "/api/gestiones/1/priorizacion"],
      ...RUTAS_ESCRITURA,
    ] as const) {
      const res = await app.inject({
        method,
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "POST" || method === "PUT" ? {} : undefined,
      });
      expect(res.statusCode).toBe(503);
    }
  });

  it.each(RUTAS_ESCRITURA)(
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

  it.each(RUTAS_ESCRITURA)(
    "rechaza «Ver como» / suplantación con 403 codigo: suplantacion en %s %s ANTES de tocar BD",
    async (method, url) => {
      const mini = Fastify();
      mini.addHook("onRequest", async (request) => {
        request.identidad = {
          usuarioId: "1",
          nombre: "Persona Prueba01",
          tieneAcceso: true,
          rol: "tecnico",
          suplantacion: {
            actor: { id: "7", nombre: "Persona Prueba09" },
            sujeto: { id: "1", nombre: "Persona Prueba01" },
            modo: "ver",
          },
        };
      });
      registrarRutasPlanesEscritura(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: method === "DELETE" ? undefined : {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_PLAN,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it("valida 400 cuando los parámetros de ruta son inválidos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const casos: readonly [string, string][] = [
      ["POST", "/api/gestiones/abc/riesgos/1/planes"],
      ["PUT", "/api/gestiones/1/riesgos/1/planes/otro/1"],
      ["DELETE", "/api/gestiones/1/riesgos/1/planes/mitigacion/0/acciones/1"],
      ["GET", "/api/gestiones/abc/priorizacion"],
      ["PUT", "/api/gestiones/0/priorizacion"],
    ];
    for (const [method, url] of casos) {
      const res = await app.inject({
        method: method as "GET" | "POST" | "PUT" | "DELETE",
        url,
        headers: {
          [CABECERA_PASE]: pase,
          ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
        },
        payload: method === "POST" || method === "PUT" ? {} : undefined,
      });
      expect(res.statusCode).toBe(400);
    }
  });
});
