import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  cambiosGlobalRespuestaSchema,
  datosProyectoRespuestaSchema,
} from "../src/shared/proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas compartidos de datos del proyecto y control de cambios global", () => {
  it("valida una respuesta completa de GET /api/gestiones/:id/proyecto", () => {
    const parsed = datosProyectoRespuestaSchema.parse({
      datosGenerales: {
        idProyecto: 1,
        idExpediente: 1,
        codExp: "EXP-PRUEBA-01",
        nombreProyecto: "Proyecto Prueba Uno",
        titulo: "Expediente sintético de prueba uno",
        juridica: "Jurídica Prueba A",
        cliente: "Cliente Prueba",
        responsableCalidad: "Persona Prueba03",
        fechaInicioContrato: "2026-07-02",
        fechaFinContrato: "2027-06-27",
        fechaCierre: null,
        fechaMaxProximaPublicacion: "2027-01-13",
        paraInformeAvisos: true,
        enUte: true,
        codigoDocumento: "GR-EXP-PRUEBA-01",
        correoRac: "prueba-rac@empresa.test",
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      },
      responsables: [
        {
          nombre: "Persona Prueba01",
          correoSiempre: true,
          esJefeProyecto: true,
          esPreventa: false,
        },
      ],
      riesgosOferta: [
        {
          idRiesgoExt: 10,
          codRiesgo: "OF-01",
          idEdicion: 2,
          edicion: 3,
          origen: "Oferta",
          descripcion: "Desviación potencial en plazos de entrega del suministrador.",
          causaRaiz: "Dependencia de componente de terceros.",
          fechaDetectado: "2026-09-15",
          motivoNoIntegrado: null,
          trasladar: true,
          codRiesgoBiblioteca: "BIB-001",
          idRiesgoTrasladado: 3,
          codigoRiesgoTrasladado: "R001",
        },
      ],
      suministradores: [
        {
          id: 1,
          idEdicion: 2,
          edicion: 3,
          idSuministrador: 1,
          nombre: "Empresa Prueba A",
          cif: "B00000001",
          idAnexo: 1,
          anexoTitulo: "Evidencia suministrador Ed. 3",
          anexoArchivo: "evidencia-sum.pdf",
          evidenciaUte: false,
          evidenciaSuministrador: true,
        },
      ],
    });

    expect(parsed.datosGenerales.codExp).toBe("EXP-PRUEBA-01");
    expect(parsed.responsables).toHaveLength(1);
    expect(parsed.riesgosOferta[0]?.idRiesgoTrasladado).toBe(3);
    expect(parsed.suministradores[0]?.evidenciaSuministrador).toBe(true);
  });

  it("valida una respuesta de GET /api/cambios", () => {
    const parsed = cambiosGlobalRespuestaSchema.parse({
      total: 1,
      elementos: [
        {
          idCambio: 1,
          idProyecto: 1,
          proyecto: "EXP-PRUEBA-01",
          nombreProyecto: "Proyecto Prueba Uno",
          edicionInicial: 2,
          edicionFinal: 3,
          riesgo: "R001",
          nombreCampo: "valoracion",
          descripcion: "Cambio de valoración de Medio a Alto.",
          fechaRegistro: "2026-12-22 10:15",
        },
      ],
    });

    expect(parsed.total).toBe(1);
    expect(parsed.elementos[0]?.proyecto).toBe("EXP-PRUEBA-01");
  });
});

describe("guardias de rol y errores sin base de datos en proyecto y cambios global", () => {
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

  it("deniega 403 a Técnico en GET /api/gestiones/1/proyecto ANTES de comprobar BD o existencia (HR-2)", async () => {
    const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
    const res = await app.inject({
      url: "/api/gestiones/1/proyecto",
      headers: { [CABECERA_PASE]: paseTecnico },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toContain("Calidad y Administrador");
  });

  it("devuelve 503 sin base de datos para Calidad en /api/gestiones/1/proyecto, /api/cambios y /api/versiones", async () => {
    const paseCalidad = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const url of ["/api/gestiones/1/proyecto", "/api/cambios", "/api/versiones"]) {
      const res = await app.inject({
        url,
        headers: { [CABECERA_PASE]: paseCalidad },
      });
      expect(res.statusCode).toBe(503);
    }
  });
});
