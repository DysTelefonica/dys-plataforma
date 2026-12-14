import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;

/** Ruta solo de pruebas: devuelve lo que el resto de la aplicación ve del puerto. */
const rutaIdentidad: FastifyPluginAsync = async (instancia) => {
  instancia.get("/api/pruebas/identidad", async (request) => ({ identidad: request.identidad }));
};

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd, { plugins: [rutaIdentidad] });
});
afterEach(async () => {
  await app.close();
});

const identidad = async (email: string) => {
  const headers = await sesionDe(app, email);
  return (await app.inject({ method: "GET", url: "/api/pruebas/identidad", headers })).json()
    .identidad;
};

describe("puerto de identidad", () => {
  it("expone usuarioId opaco, nombre, perfil y esAdmin, sin suplantación", async () => {
    expect(await identidad(TRAMITADORA)).toEqual({
      usuarioId: expect.any(String),
      nombre: "Persona Prueba06",
      perfil: "Tramitación",
      esAdmin: false,
    });
  });

  it("una persona administradora lo es también para el puerto", async () => {
    expect(await identidad(MARTA)).toMatchObject({ nombre: "Persona Prueba01", esAdmin: true });
  });

  it("sin sesión no hay identidad: la petición ni llega a la ruta", async () => {
    const res = await app.inject({ method: "GET", url: "/api/pruebas/identidad" });
    expect(res.statusCode).toBe(401);
  });
});
