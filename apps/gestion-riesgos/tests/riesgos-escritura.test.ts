import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  ERROR_SUPLANTACION_RIESGO,
  registrarRutasRiesgosEscritura,
} from "../src/server/riesgos-escritura.js";
import { SUPLANTACION } from "../src/shared/me.js";
import {
  actualizarRiesgoBodySchema,
  crearRiesgoBodySchema,
  opcionesRiesgoRespuestaSchema,
  riesgoEliminadoResponseSchema,
  riesgoMutadoResponseSchema,
} from "../src/shared/riesgos-escritura.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de escritura de riesgos", () => {
  it("admite los valores de lista sin distinguir mayúsculas y los guarda en su forma correcta", () => {
    const valores = {
      entidadDetecta: "Persona",
      origen: "Ejecución",
      plazo: "Muy Bajo",
      coste: "Bajo",
      calidad: "Medio",
      vulnerabilidad: "Muy Alto",
      mitigacion: "Reducir",
    };
    const leer = (cambiar: (v: string) => string) =>
      crearRiesgoBodySchema.safeParse({
        fechaDetectado: "2026-12-20",
        detectadoPor: "Persona Prueba01",
        ...Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, cambiar(v)])),
      });
    for (const cambiar of [(v: string) => v.toLowerCase(), (v: string) => ` ${v.toUpperCase()} `]) {
      expect(leer(cambiar).data).toMatchObject(valores);
    }
    expect(leer((v) => `${v} x`).success).toBe(false);
  });

  it("valida cuerpo de alta/edición y respuestas de mutación y opciones", () => {
    const body = crearRiesgoBodySchema.parse({
      descripcion: "Riesgo sintético de prueba",
      causaRaiz: "Dependencia técnica de componente externo",
      fechaDetectado: "2026-12-28",
      entidadDetecta: "Persona",
      detectadoPor: "Persona Prueba01",
      origen: "Ejecución",
      codRiesgoBiblioteca: "BIB-001",
      idRiesgoPrincipal: "",
      plazo: "Medio",
      coste: "Medio",
      calidad: "Medio",
      vulnerabilidad: "Medio",
      mitigacion: "Reducir",
      priorizacion: "",
    });
    expect(body.idRiesgoPrincipal).toBeNull();
    expect(body.priorizacion).toBeNull();
    expect(actualizarRiesgoBodySchema.safeParse(body).success).toBe(true);

    const mutado = riesgoMutadoResponseSchema.parse({
      idRiesgo: 10,
      idEdicion: 2,
      codigoRiesgo: "R005",
      codigoUnico: "001R005",
      impactoGlobal: "Alto",
      valoracion: "Alto",
      requierePlanContingencia: true,
      riesgoPendienteRetipificacion: false,
      fechaMaxProximaPublicacion: "2027-01-05",
    });
    expect(mutado.codigoUnico).toBe("001R005");

    expect(
      riesgoEliminadoResponseSchema.parse({
        eliminado: true,
        idRiesgo: 10,
        idEdicion: 2,
        fechaMaxProximaPublicacion: "2027-01-05",
      }).eliminado,
    ).toBe(true);

    expect(
      opcionesRiesgoRespuestaSchema.parse({
        idProyecto: 1,
        proyecto: "EXP-PRUEBA-01",
        nombreProyecto: "Proyecto Prueba Uno",
        idEdicionActiva: 2,
        edicionActiva: 3,
        esEdicionActiva: true,
        requiereRiesgoDeBiblioteca: true,
        puedeEditar: true,
        puedeCrearOferta: false,
        responsablesAutorizados: ["Persona Prueba01"],
        suministradoresEdicion: ["Empresa Prueba A"],
        biblioteca: [],
        riesgosMismaEdicion: [],
        matrizValoracion: [],
        areasImpacto: [],
        estrategiasMitigacion: [],
        totalNoRetirados: 2,
        priorizacionesUsadas: [1, 2],
        riesgosEliminablesIds: [],
      }).esEdicionActiva,
    ).toBe(true);
  });
});

describe("guardias de rutas de escritura de riesgos sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS_ESCRITURA: readonly (readonly ["POST" | "PUT" | "DELETE", string])[] = [
    ["POST", "/api/gestiones/1/riesgos"],
    ["PUT", "/api/gestiones/1/riesgos/10"],
  ];

  beforeEach(async () => {
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("devuelve 503 sin base de datos en GET /opciones y en rutas de escritura", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const [method, url] of [
      ["GET", "/api/gestiones/1/riesgos/opciones"],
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
      registrarRutasRiesgosEscritura(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: method === "DELETE" ? undefined : {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({
          error: ERROR_SUPLANTACION_RIESGO,
          codigo: SUPLANTACION,
        });
      } finally {
        await mini.close();
      }
    },
  );

  it("valida 400 cuando el identificador de proyecto o de riesgo no es válido", async () => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const res = await app.inject({
      method: "GET",
      url: "/api/gestiones/no-valido/riesgos/opciones",
      headers: { [CABECERA_PASE]: pase },
    });
    expect(res.statusCode).toBe(400);
  });
});
