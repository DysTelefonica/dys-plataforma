import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { registrarRutasEdicionesEscritura } from "../src/server/ediciones-escritura.js";
import {
  SOLO_CALIDAD_ELIMINAR_EDICION,
  SOLO_CALIDAD_REABRIR,
  SOLO_VER_COMO_EDICION,
  ULTIMA_MARCA_SOLO_TECNICO,
} from "../src/server/ediciones-escritura-logica.js";
import {
  actualizarEdicionBodySchema,
  edicionActualizadaResponseSchema,
  edicionEliminadaResponseSchema,
  edicionReabiertaResponseSchema,
  marcarUltimaPublicacionBodySchema,
  ultimaPublicacionResponseSchema,
} from "../src/shared/ediciones-escritura.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("esquemas Zod compartidos de ciclo de vida de ediciones (Fase 2B)", () => {
  it("valida cuerpos y respuestas de metadatos, última publicación, reapertura y borrado", () => {
    const metadatos = actualizarEdicionBodySchema.parse({
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      entregadoACliente: true,
      comentarios: "Observación de prueba.",
      fechaMaxProximaPublicacion: "2027-03-15",
    });
    expect(metadatos.entregadoACliente).toBe(true);

    expect(marcarUltimaPublicacionBodySchema.parse({ propuestaEsUltimaEdicion: true })).toEqual({
      propuestaEsUltimaEdicion: true,
    });

    expect(
      edicionActualizadaResponseSchema.parse({
        idProyecto: 1,
        idEdicion: 2,
        edicion: 3,
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
        entregadoACliente: false,
        comentarios: null,
        fechaMaxProximaPublicacion: "2027-03-15",
        propuestaEsUltimaEdicion: false,
      }).edicion,
    ).toBe(3);

    expect(
      ultimaPublicacionResponseSchema.parse({
        idProyecto: 1,
        idEdicion: 2,
        edicion: 3,
        propuestaEsUltimaEdicion: true,
      }).propuestaEsUltimaEdicion,
    ).toBe(true);

    expect(
      edicionReabiertaResponseSchema.parse({
        reabierta: true,
        idProyecto: 1,
        idEdicion: 2,
        edicion: 3,
        accionesPmRestauradas: 1,
        accionesPcRestauradas: 1,
        reversasPmEliminadas: 1,
        reversasPcEliminadas: 1,
        fechaCierreLimpiada: true,
        fechaMaxProximaPublicacion: "2027-03-01",
      }).reabierta,
    ).toBe(true);

    expect(
      edicionEliminadaResponseSchema.parse({
        eliminada: true,
        idProyecto: 1,
        idEdicionEliminada: 2,
        edicionEliminada: 3,
        idEdicionActivaSiguiente: 1,
        edicionActivaSiguiente: 2,
        fechaMaxProximaPublicacion: "2027-03-01",
      }).edicionActivaSiguiente,
    ).toBe(2);
  });
});

describe("guardias de seguridad de Fase 2B sin base de datos", () => {
  let claves: Claves;
  let app: FastifyInstance;

  const TODAS_LAS_RUTAS = [
    ["PATCH", "/api/gestiones/1/ediciones/2", { elaborado: "A", revisado: "B", aprobado: "C" }],
    [
      "PATCH",
      "/api/gestiones/1/ediciones/2/ultima-publicacion",
      { propuestaEsUltimaEdicion: true },
    ],
    ["POST", "/api/gestiones/1/ediciones/2/reabrir", undefined],
    ["DELETE", "/api/gestiones/1/ediciones/2", undefined],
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

  it.each(TODAS_LAS_RUTAS)(
    "rechaza con 403 peticiones cross-site (CSRF) en %s %s",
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

  it.each(TODAS_LAS_RUTAS)(
    "rechaza con 403 el modo «Ver como» en %s %s antes de consultar la BD",
    async (method, url, payload) => {
      const mini = Fastify();
      mini.addHook("onRequest", async (request) => {
        request.identidad = {
          usuarioId: "1",
          nombre: "Persona Prueba01",
          tieneAcceso: true,
          rol: "tecnico",
          suplantacion: {
            actor: { id: "99", nombre: "Persona Prueba09" },
            sujeto: { id: "1", nombre: "Persona Prueba01" },
            modo: "ver",
          },
        };
      });
      registrarRutasEdicionesEscritura(mini);
      try {
        const res = await mini.inject({
          method,
          url,
          payload,
        });
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual({ error: SOLO_VER_COMO_EDICION });
      } finally {
        await mini.close();
      }
    },
  );

  it("deniega 403 a Técnico en GR-062 (reabrir) y GR-063 (eliminar) ANTES de consultar BD", async () => {
    const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });

    const resReabrir = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/ediciones/2/reabrir",
      headers: { [CABECERA_PASE]: paseTecnico, "sec-fetch-site": "same-origin" },
    });
    expect(resReabrir.statusCode).toBe(403);
    expect(resReabrir.json().error).toBe(SOLO_CALIDAD_REABRIR);

    const resEliminar = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/2",
      headers: { [CABECERA_PASE]: paseTecnico, "sec-fetch-site": "same-origin" },
    });
    expect(resEliminar.statusCode).toBe(403);
    expect(resEliminar.json().error).toBe(SOLO_CALIDAD_ELIMINAR_EDICION);
  });

  it("deniega 403 a Calidad y Administrador en E04-7 (propuestaEsUltimaEdicion) ANTES de consultar BD", async () => {
    for (const permisos of [{ EsUsuarioCalidad: true }, { EsUsuarioAdministrador: true }]) {
      const pase = await firmarPase(claves, permisos);

      const resDedicated = await app.inject({
        method: "PATCH",
        url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
        headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
        payload: { propuestaEsUltimaEdicion: true },
      });
      expect(resDedicated.statusCode).toBe(403);
      expect(resDedicated.json().error).toBe(ULTIMA_MARCA_SOLO_TECNICO);

      const resMetadatosConMarca = await app.inject({
        method: "PATCH",
        url: "/api/gestiones/1/ediciones/2",
        headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
        payload: {
          elaborado: "Persona Prueba01",
          revisado: "Persona Prueba03",
          aprobado: "Persona Prueba04",
          propuestaEsUltimaEdicion: true,
        },
      });
      expect(resMetadatosConMarca.statusCode).toBe(403);
      expect(resMetadatosConMarca.json().error).toBe(ULTIMA_MARCA_SOLO_TECNICO);
    }
  });

  it("devuelve 503 sin base de datos cuando el perfil está autorizado", async () => {
    const paseTecnico = await firmarPase(claves, { EsUsuarioTecnico: true });
    const paseCalidad = await firmarPase(claves, { EsUsuarioCalidad: true });

    const resMarca = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: { [CABECERA_PASE]: paseTecnico, "sec-fetch-site": "same-origin" },
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(resMarca.statusCode).toBe(503);

    const resMeta = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2",
      headers: { [CABECERA_PASE]: paseCalidad, "sec-fetch-site": "same-origin" },
      payload: {
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      },
    });
    expect(resMeta.statusCode).toBe(503);

    const resReabrir = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/ediciones/2/reabrir",
      headers: { [CABECERA_PASE]: paseCalidad, "sec-fetch-site": "same-origin" },
    });
    expect(resReabrir.statusCode).toBe(503);

    const resEliminar = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/2",
      headers: { [CABECERA_PASE]: paseCalidad, "sec-fetch-site": "same-origin" },
    });
    expect(resEliminar.statusCode).toBe(503);
  });
});
