import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resumenSchema } from "../src/shared/resumen.js";
import { crearApp, LUCIA, sesionDe } from "./helpers.js";

let app: FastifyInstance;
beforeEach(async () => {
  app = await crearApp(() => new Date("2026-12-14T08:41:00Z"));
});
afterEach(async () => {
  await app.close();
});

async function resumenDe(email: string) {
  const { cookie } = await sesionDe(app, email);
  const res = await app.inject({ method: "GET", url: "/api/resumen", headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return resumenSchema.parse(res.json());
}

describe("GET /api/resumen", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/resumen" });
    expect(res.statusCode).toBe(401);
  });

  it("solo devuelve las aplicaciones del usuario, no Seguridad ni BRASS", async () => {
    const r = await resumenDe(LUCIA);
    expect(r.aplicaciones.map((a) => a.clave)).toEqual([
      "expedientes",
      "hps",
      "nc",
      "solicitudes-hps",
      "condor",
      "apgedys",
      "registros",
      "riesgos",
    ]);
  });

  it("otro usuario recibe solo las suyas", async () => {
    const r = await resumenDe("persona.prueba26@ejemplo.invalid");
    expect(r.aplicaciones.map((a) => a.clave)).toEqual(["expedientes", "condor", "registros"]);
  });

  it("incluye los tres estados: fresco, cache con marca de tiempo y no disponible", async () => {
    const r = await resumenDe(LUCIA);
    const por = (clave: string) => r.aplicaciones.find((a) => a.clave === clave);
    expect(por("expedientes")).toMatchObject({
      estado: "fresco",
      actualizadoEn: "2026-12-14T08:41:00.000Z",
      contadores: { pendientes: 23, urgentes: 9 },
    });
    expect(por("condor")).toMatchObject({
      estado: "cache",
      actualizadoEn: "2026-12-14T08:10:00.000Z",
    });
    expect(por("riesgos")).toMatchObject({ estado: "no_disponible" });
    expect(por("riesgos")).not.toHaveProperty("contadores");
  });

  it("suma 52 pendientes y 15 urgentes sin contar la aplicación caída", async () => {
    const r = await resumenDe(LUCIA);
    let pendientes = 0;
    let urgentes = 0;
    for (const a of r.aplicaciones) {
      if (a.estado !== "no_disponible") {
        pendientes += a.contadores.pendientes;
        urgentes += a.contadores.urgentes;
      }
      expect(a.destacados.length).toBeLessThanOrEqual(3);
    }
    expect({ pendientes, urgentes }).toEqual({ pendientes: 52, urgentes: 15 });
  });
});
