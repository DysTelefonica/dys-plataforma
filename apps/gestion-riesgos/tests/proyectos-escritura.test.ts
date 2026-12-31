import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  registrarRutasProyectosEscritura,
  SOLO_CALIDAD_PROYECTOS,
  SOLO_VER_COMO,
} from "../src/server/proyectos-escritura.js";
import {
  actualizarGestionBodySchema,
  actualizarRiesgoOfertaBodySchema,
  buscarExpedientesQuerySchema,
  buscarExpedientesResponseSchema,
  crearGestionBodySchema,
  crearRiesgoOfertaBodySchema,
  datosExpedienteSchema,
  gestionMutadaResponseSchema,
  riesgoOfertaMutadoResponseSchema,
} from "../src/shared/proyectos-escritura.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de escritura de proyectos y riesgos de oferta", () => {
  it("valida búsqueda y datos derivados de expedientes", () => {
    expect(buscarExpedientesQuerySchema.parse({ q: "  EXP-01  " })).toEqual({
      q: "EXP-01",
      pagina: 1,
    });
    expect(buscarExpedientesQuerySchema.safeParse({ idResponsableCalidad: "x" }).success).toBe(
      false,
    );

    const candidato = datosExpedienteSchema.parse({
      idExpediente: 10,
      codExp: "EXP-PRUEBA-10",
      codExpLargo: "EXP-PRUEBA-10-2026",
      nemotecnico: "PRUEBA DIEZ",
      titulo: "Expediente sintético de prueba diez",
      codigoActividad: "ACT-01",
      juridicas: "TSOL",
      cliente: "Organismo Prueba",
      correoRac: "prueba-rac1@empresa.test",
      enUteSugerido: false,
      codigoDocumentoSugerido: "IS2610CCCENN",
      nombreProyectoSugerido: "PRUEBA DIEZ",
      responsableCalidad: "Persona Prueba03",
      responsablesCount: 2,
      responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
      fechaInicioContrato: "2026-06-01",
      fechaFinContrato: "2027-06-01",
      fechaFirmaContrato: "2026-05-15",
      yaTieneGestion: false,
      idProyectoExistente: null,
    });

    const resp = buscarExpedientesResponseSchema.parse({
      total: 1,
      expedientes: [candidato],
      tecnicos: ["Persona Prueba01", "Persona Prueba03"],
      responsablesCalidad: [{ id: 3, nombre: "Persona Prueba03" }],
    });
    expect(resp.total).toBe(1);
  });

  it("valida cuerpos y respuestas de alta/edición de gestión y riesgo de oferta", () => {
    const crearGestion = crearGestionBodySchema.parse({
      idExpediente: 10,
      proyecto: "EXP-PRUEBA-10",
      nombreProyecto: "Proyecto Prueba Diez",
      juridica: "TSOL",
      codigoDocumento: "GR-EXP-PRUEBA-10",
      nombreUsuarioCalidad: "Persona Prueba03",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      paraInformeAvisos: "Sí",
      enUte: "No",
    });
    expect(crearGestion.idExpediente).toBe(10);

    expect(actualizarGestionBodySchema.safeParse({ ...crearGestion }).success).toBe(true);
    expect(
      gestionMutadaResponseSchema.parse({
        idProyecto: 5,
        idEdicion: 9,
        nombreProyecto: "Proyecto Prueba Diez",
        fechaMaxProximaPublicacion: "2027-01-05",
      }).idProyecto,
    ).toBe(5);

    const crearOferta = crearRiesgoOfertaBodySchema.parse({
      descripcion: "Riesgo de suministro de prueba.",
      causaRaiz: "Proveedor único.",
      fechaDetectado: "2026-12-20",
      trasladar: "Sí",
      codRiesgoBiblioteca: "BIB-001",
    });
    expect(crearOferta.origen).toBe("Oferta");
    expect(actualizarRiesgoOfertaBodySchema.safeParse(crearOferta).success).toBe(true);
    expect(
      riesgoOfertaMutadoResponseSchema.parse({
        idRiesgoExt: 1,
        codRiesgo: "Re001",
        idEdicion: 9,
        idRiesgoTrasladado: 12,
        codigoRiesgoTrasladado: "R001",
        trasladar: true,
      }).codRiesgo,
    ).toBe("Re001");
  });
});

describe("guardias de rol, Ver como y 503 sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const RUTAS = [
    ["GET", "/api/expedientes/buscar"],
    ["GET", "/api/expedientes/1/datos"],
    ["POST", "/api/gestiones"],
    ["PATCH", "/api/gestiones/1"],
    ["DELETE", "/api/gestiones/1"],
    ["POST", "/api/gestiones/1/riesgos-oferta"],
    ["PATCH", "/api/gestiones/1/riesgos-oferta/1"],
    ["DELETE", "/api/gestiones/1/riesgos-oferta/1"],
  ] as const;

  const RUTAS_ESCRITURA = RUTAS.filter(([metodo]) => metodo !== "GET");

  beforeEach(async () => {
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it.each(RUTAS)(
    "deniega 403 a Técnico en %s %s ANTES de comprobar BD o existencia (HR-2)",
    async (method, url) => {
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
      expect(res.json().error).toBe(SOLO_CALIDAD_PROYECTOS);
    },
  );

  it.each(RUTAS)("devuelve 503 sin base de datos para Calidad en %s %s", async (method, url) => {
    const paseCalidad = await firmarPase(claves, { EsUsuarioCalidad: true });
    const res = await app.inject({
      method,
      url,
      headers: {
        [CABECERA_PASE]: paseCalidad,
        ...(method !== "GET" ? { "sec-fetch-site": "same-origin" } : {}),
      },
      payload: method === "GET" || method === "DELETE" ? undefined : {},
    });
    expect(res.statusCode).toBe(503);
  });

  it("rechaza 403 CSRF si una escritura llega sin cabecera same-origin", async () => {
    const paseCalidad = await firmarPase(claves, { EsUsuarioCalidad: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: { [CABECERA_PASE]: paseCalidad, "sec-fetch-site": "cross-site" },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
  });

  it.each(RUTAS_ESCRITURA)(
    "rechaza modo «Ver como» con 403 en %s %s ANTES de tocar BD",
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
      registrarRutasProyectosEscritura(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload: method === "DELETE" ? undefined : {},
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({ error: SOLO_VER_COMO });
      } finally {
        await mini.close();
      }
    },
  );

  it("rechaza fechas de calendario inexistentes (mes 13 o 31 de febrero)", () => {
    const ofertaMes13 = crearRiesgoOfertaBodySchema.safeParse({
      descripcion: "Riesgo fecha inválida",
      fechaDetectado: "2025-13-01",
    });
    expect(ofertaMes13.success).toBe(false);

    const ofertaFeb31 = crearRiesgoOfertaBodySchema.safeParse({
      descripcion: "Riesgo febrero 31",
      fechaDetectado: "2025-02-31",
    });
    expect(ofertaFeb31.success).toBe(false);

    const gestionFeb31 = crearGestionBodySchema.safeParse({
      idExpediente: 10,
      proyecto: "EXP-01",
      nombreProyecto: "Proyecto Prueba",
      juridica: "J1",
      codigoDocumento: "DOC-01",
      nombreUsuarioCalidad: "Persona Prueba01",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba02",
      aprobado: "Persona Prueba03",
      fechaPrevistaCierre: "2025-02-31",
    });
    expect(gestionFeb31.success).toBe(false);
  });
});
