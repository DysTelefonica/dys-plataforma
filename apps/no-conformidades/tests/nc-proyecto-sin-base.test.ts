import { createLogger } from "@dys/registro";
import { expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "./ayudas.js";

it("sin base de datos, la búsqueda responde 503 y lo dice; lo demás sigue funcionando", async () => {
  const claves = await crearClaves();
  const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger: createLogger({ serviceName: "prueba", environment: "test", enabled: false }),
  });
  const pedir = async (url: string, permisos?: object) => {
    const headers = { [CABECERA_PASE]: await firmarPase(claves, permisos) };
    return app.inject({ url, headers });
  };
  for (const url of [
    "/api/nc-proyecto?q=algo",
    "/api/nc-proyecto/opciones",
    "/api/nc-proyecto/exportar.xlsx",
  ]) {
    const res = await pedir(url);
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "La búsqueda no está disponible: esta instalación no tiene base de datos." },
    ]);
    expect((await pedir(url, {})).statusCode).toBe(403);
    expect((await app.inject({ url })).statusCode).toBe(401);
  }
  for (const url of ["", "/historial", "/riesgos"].map((r) => `/api/nc-proyecto/4${r}`)) {
    const res = await pedir(url);
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "La ficha no está disponible: esta instalación no tiene base de datos." },
    ]);
  }
  for (const url of [
    "/api/auditorias",
    "/api/nc-auditoria",
    "/api/nc-auditoria/opciones",
    "/api/nc-auditoria/1",
  ]) {
    const res = await pedir(url, { EsUsuarioCalidad: true });
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "Las auditorías no están disponibles: esta instalación no tiene base de datos." },
    ]);
    expect((await pedir(url)).statusCode).toBe(403);
  }
  // La portada de la Lanzadera dice que no se ha podido leer, y no un 0.
  expect((await pedir("/api/resumen")).statusCode).toBe(503);
  for (const url of ["/api/indicadores", "/api/indicadores/ABIERTAS/excel"]) {
    const res = await pedir(url, { EsUsuarioCalidad: true });
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "Los indicadores no están disponibles: esta instalación no tiene base de datos." },
    ]);
  }
  for (const [method, url, que] of [
    ["GET", "/api/tipos", "La edición"],
    ["POST", "/api/tipos", "La edición"],
    ["PUT", "/api/tipos/1", "La edición"],
    ["DELETE", "/api/tipos/1", "La edición"],
    ["GET", "/api/nc-proyecto/alta/opciones", "El alta"],
    ["GET", "/api/expedientes", "El alta"],
    ["POST", "/api/nc-proyecto", "El alta"],
    ["GET", "/api/nc-proyecto/4/vinculada", "El alta"],
    ["POST", "/api/nc-proyecto/4/vinculada", "El alta"],
    ["GET", "/api/nc-proyecto/4/edicion", "La edición"],
    ["PUT", "/api/nc-proyecto/4", "La edición"],
    ["PUT", "/api/nc-proyecto/4/control-eficacia", "El control de eficacia"],
    ["PUT", "/api/nc-proyecto/4/nota", "La edición"],
    ["DELETE", "/api/nc-proyecto/4/nota", "La edición"],
    ["POST", "/api/nc-proyecto/4/borrado", "La edición"],
    ["DELETE", "/api/nc-proyecto/4/borrado", "La edición"],
    ["GET", "/api/nc-proyecto/4/vinculadas", "La edición"],
    ["POST", "/api/nc-proyecto/4/acciones", "La edición"],
    ["PUT", "/api/nc-proyecto/4/acciones/1", "La edición"],
    ["GET", "/api/nc-proyecto/4/acciones/1/edicion", "La edición"],
    ["POST", "/api/nc-proyecto/4/acciones/1/tareas", "La edición"],
    ["PUT", "/api/nc-proyecto/4/tareas/1", "La edición"],
    ["GET", "/api/nc-proyecto/4/tareas/1/edicion", "La edición"],
    ["DELETE", "/api/nc-proyecto/4/acciones/1", "La edición"],
    ["DELETE", "/api/nc-proyecto/4/tareas/1", "La edición"],
    ["GET", "/api/nc-auditoria/alta/opciones", "El alta"],
    ["POST", "/api/auditorias/4/nc", "El alta"],
    ["GET", "/api/nc-auditoria/4/edicion", "La edición"],
    ["PUT", "/api/nc-auditoria/4", "La edición"],
    ["PUT", "/api/nc-auditoria/4/control-eficacia", "El control de eficacia"],
    ["PUT", "/api/nc-auditoria/4/nota", "La edición"],
    ["DELETE", "/api/nc-auditoria/4/nota", "La edición"],
    ["POST", "/api/nc-auditoria/4/borrado", "La edición"],
    ["DELETE", "/api/nc-auditoria/4/borrado", "La edición"],
    ["POST", "/api/nc-auditoria/4/acciones", "La edición"],
    ["PUT", "/api/nc-auditoria/4/acciones/1", "La edición"],
    ["GET", "/api/nc-auditoria/4/acciones/1/edicion", "La edición"],
    ["POST", "/api/nc-auditoria/4/acciones/1/tareas", "La edición"],
    ["PUT", "/api/nc-auditoria/4/tareas/1", "La edición"],
    ["GET", "/api/nc-auditoria/4/tareas/1/edicion", "La edición"],
    ["DELETE", "/api/nc-auditoria/4/acciones/1", "La edición"],
    ["DELETE", "/api/nc-auditoria/4/tareas/1", "La edición"],
    ["POST", "/api/nc-auditoria/4/documentos", "La edición"],
    ["POST", "/api/nc-auditoria/4/tareas/1/documentos", "La edición"],
    ["PUT", "/api/nc-auditoria/4/documentos/1", "La edición"],
    ["DELETE", "/api/nc-auditoria/4/documentos/1", "La edición"],
  ] as const) {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
    const headers = { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" };
    const res = await app.inject({ method, url, headers });
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: `${que} no está disponible: esta instalación no tiene base de datos.` },
    ]);
  }
  expect((await pedir("/api/me")).statusCode).toBe(200);
  await app.close();
});
