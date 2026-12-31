import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import {
  anexosRespuestaSchema,
  bibliotecaRespuestaSchema,
  cambiosRespuestaSchema,
} from "../src/shared/biblioteca.js";
import { fichaRiesgoRespuestaSchema } from "../src/shared/ficha-riesgo.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas compartidos de ficha, biblioteca, anexos y cambios", () => {
  it("valida una respuesta completa de biblioteca", () => {
    const parsed = bibliotecaRespuestaSchema.parse({
      total: 1,
      familias: ["Suministro"],
      elementos: [
        {
          idRiesgoTipo: 1,
          codigo: "BIB-001",
          tipo: "Técnico",
          familia: "Suministro",
          descripcion: "Retraso en la entrega de componentes de terceros",
          usuario: "Persona Prueba03",
          fechaAlta: "2026-08-31",
          fechaModificacion: null,
          activo: true,
        },
      ],
    });
    expect(parsed.total).toBe(1);
    expect(parsed.elementos[0]?.codigo).toBe("BIB-001");
  });

  it("valida anexos, cambios y ficha completa del riesgo", () => {
    const anexos = anexosRespuestaSchema.parse({
      proyecto: { idProyecto: 1, proyecto: "EXP-PRUEBA-01", nombreProyecto: "Proyecto Prueba Uno" },
      total: 1,
      anexos: [
        {
          idAnexo: 10,
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          idRiesgo: 3,
          codigoRiesgo: "R001",
          idAccionMitigacion: null,
          idAccionContingencia: null,
          ambito: "riesgo",
          fechaAnexo: "2026-12-20",
          titulo: "Acta de seguimiento",
          nombreArchivo: "acta-seguimiento.pdf",
          evidenciaUte: true,
          evidenciaSuministrador: false,
        },
      ],
    });
    expect(anexos.anexos[0]?.evidenciaUte).toBe(true);

    const cambios = cambiosRespuestaSchema.parse({
      proyecto: { idProyecto: 1, proyecto: "EXP-PRUEBA-01", nombreProyecto: "Proyecto Prueba Uno" },
      total: 1,
      cambios: [
        {
          idCambio: 1,
          idProyecto: 1,
          edicionInicial: 2,
          edicionFinal: 3,
          riesgo: "R001",
          nombreCampo: "valoracion",
          descripcion: "Cambio de valoración de Medio a Alto.",
          fechaRegistro: "2026-12-22 10:15",
        },
      ],
    });
    expect(cambios.cambios[0]?.edicionFinal).toBe(3);

    const ficha = fichaRiesgoRespuestaSchema.parse({
      proyecto: {
        idProyecto: 1,
        proyecto: "EXP-PRUEBA-01",
        nombreProyecto: "Proyecto Prueba Uno",
        codigoDocumento: "GR-EXP-PRUEBA-01",
        cerrado: false,
      },
      edicion: {
        idEdicion: 2,
        edicion: 3,
        publicada: false,
        fechaEdicion: "2026-12-14",
        fechaPublicacion: null,
      },
      riesgo: {
        idRiesgo: 3,
        idEdicion: 2,
        codigo: "R001",
        codigoUnico: "EXP-PRUEBA-01-R001",
        priorizacion: 1,
        origen: "Proyecto",
        codigoBiblioteca: "BIB-001",
        requiereRiesgoBiblioteca: true,
        descripcion: "Retraso en la entrega de módulos del suministrador principal.",
        causaRaiz: "Dependencia de proveedor externo.",
        plazo: "Alto",
        calidad: "Medio",
        coste: "Bajo",
        impactoGlobal: "Alto",
        vulnerabilidad: "Medio",
        valoracion: "Alto",
        mitigacion: "Reducir",
        contingencia: "Definida",
        requierePlanContingencia: true,
        estado: "Detectado",
        fechaEstado: "2026-12-15",
        fechaDetectado: "2026-09-30",
        detectadoPor: "Persona Prueba01",
        entidadDetecta: "Jurídica Prueba A",
        fechaMaterializado: null,
        fechaRetirado: null,
        fechaCerrado: null,
        fechaMitigacionAceptar: null,
        justificacionAceptacion: null,
        fechaJustificacionAceptacion: null,
        fechaAprobacionAceptacion: null,
        fechaRechazoAceptacion: null,
        justificacionRetiro: null,
        fechaJustificacionRetiro: null,
        fechaAprobacionRetiro: null,
        fechaRechazoRetiro: null,
        esPrincipal: false,
        esAlto: true,
        retirado: false,
        retiradoSinVisar: false,
        incompleto: false,
        motivoIncompleto: null,
      },
      planes: [],
      materializaciones: [],
      ncsVinculadas: [],
      anexos: anexos.anexos,
      historico: [{ edicion: 2, fecha: "2026-10-30", estado: "Detectado", valoracion: "Alto" }],
    });
    expect(ficha.riesgo.codigo).toBe("R001");
  });
});

describe("guardias de rol y errores sin base de datos", () => {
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

  it("deniega 403 a Técnico en GET /api/biblioteca", async () => {
    const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
    const res = await app.inject({
      url: "/api/biblioteca",
      headers: { [CABECERA_PASE]: paseTecnico },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toContain("Calidad y Administrador");
  });

  it("devuelve 503 cuando no hay base de datos para Calidad en /api/biblioteca y en rutas de ficha/anexos/cambios", async () => {
    const paseCalidad = await firmarPase(claves, { EsUsuarioCalidad: true });
    for (const url of [
      "/api/biblioteca",
      "/api/gestiones/1/riesgos/3",
      "/api/gestiones/1/anexos",
      "/api/gestiones/1/cambios",
      "/api/gestiones/opciones-filtro",
    ]) {
      const res = await app.inject({
        url,
        headers: { [CABECERA_PASE]: paseCalidad },
      });
      expect(res.statusCode).toBe(503);
    }
  });
});
