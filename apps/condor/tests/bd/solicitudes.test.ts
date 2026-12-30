import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;

beforeEach(async () => {
  bd = await crearBd(true);
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const admin = () => firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" });
const calidad = () => firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
const tecnico = () => firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });

const pedir = (url: string, pase: Promise<string>) =>
  pase.then((p) => app.inject({ url, headers: { [CABECERA_PASE]: p } }));

const codigos = (cuerpo: { filas: { codigo: string }[] }) =>
  cuerpo.filas.map((f) => f.codigo).sort();

it("el Administrador ve las 6 solicitudes sembradas en la bandeja de pendientes", async () => {
  const res = await pedir("/api/solicitudes?bandeja=todas", admin());
  expect(res.statusCode).toBe(200);
  const cuerpo = res.json();
  expect(cuerpo.total).toBe(6);
  expect(codigos(cuerpo)).toEqual([
    "CDCA-2026-0074",
    "CDCA-2026-0089",
    "CDCASUB-2026-0019",
    "PC-2026-0118",
    "PC-2026-0142",
    "PCSUB-2026-0031",
  ]);
});

it("la bandeja de pendientes excluye desarrollo técnico y aprobada para Calidad y Administrador", async () => {
  const res = await pedir("/api/solicitudes", calidad());
  const cuerpo = res.json();
  expect(codigos(cuerpo)).toEqual([
    "CDCA-2026-0074",
    "CDCA-2026-0089",
    "CDCASUB-2026-0019",
    "PC-2026-0142",
  ]);
  expect(cuerpo.contadores.pendientesMiPerfil).toBe(4);
  expect(cuerpo.contadores.enRevisionCalidadRac).toBe(2);
  expect(cuerpo.contadores.enDesarrolloModificacion).toBe(2);
  expect(cuerpo.contadores.peticionesSub).toBe(2);
});

it("el Técnico solo ve solicitudes de sus expedientes y sus pendientes son las de desarrollo técnico", async () => {
  const todas = await pedir("/api/solicitudes?bandeja=todas", tecnico());
  expect(codigos(todas.json())).toEqual([
    "CDCA-2026-0074",
    "CDCA-2026-0089",
    "PC-2026-0142",
    "PCSUB-2026-0031",
  ]);

  const pendientes = await pedir("/api/solicitudes", tecnico());
  expect(codigos(pendientes.json())).toEqual(["PCSUB-2026-0031"]);
  expect(pendientes.json().contadores.peticionesSub).toBe(0);
});

it("filtra por tipo, por estado y por texto sin distinguir mayúsculas ni tildes", async () => {
  const porTipo = await pedir("/api/solicitudes?bandeja=todas&tipos=PC_SUB,CD_CA_SUB", admin());
  expect(codigos(porTipo.json())).toEqual(["CDCASUB-2026-0019", "PCSUB-2026-0031"]);

  const porEstado = await pedir("/api/solicitudes?bandeja=todas&estado=8", admin());
  expect(codigos(porEstado.json())).toEqual(["PC-2026-0118"]);

  const porTexto = await pedir("/api/solicitudes?bandeja=todas&q=cdca-2026", admin());
  expect(codigos(porTexto.json())).toEqual(["CDCA-2026-0074", "CDCA-2026-0089"]);

  const porExpediente = await pedir("/api/solicitudes?bandeja=todas&q=EXP-2026-0412", admin());
  expect(codigos(porExpediente.json())).toEqual(["PC-2026-0142", "PCSUB-2026-0031"]);
});

it("rechaza parámetros no válidos con 400", async () => {
  const res = await pedir("/api/solicitudes?estado=99", admin());
  expect(res.statusCode).toBe(400);
  expect(res.json().error).toContain("estado");
});

it("devuelve el detalle con expediente, adjuntos, NC asociada y siguiente hito", async () => {
  const res = await pedir("/api/solicitudes/1001", admin());
  expect(res.statusCode).toBe(200);
  const detalle = res.json();
  expect(detalle.codigo).toBe("PC-2026-0142");
  expect(detalle.tipo).toBe("PC");
  expect(detalle.estado.id).toBe(2);
  expect(detalle.expediente.codExpediente).toBe("EXP-2026-0412");
  expect(detalle.adjuntos).toEqual({ total: 2, etapas: 1 });
  expect(detalle.ncAsociada).toEqual({ id: 41, codigo: "NC-2026-0041" });
  expect(detalle.resumen).toContain("Registro");
});

it("el Técnico no puede abrir una solicitud de un expediente ajeno", async () => {
  const res = await pedir("/api/solicitudes/1005", tecnico());
  expect(res.statusCode).toBe(404);
});

it("sin base de datos responde 503", async () => {
  const sinBd = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
  });
  const res = await sinBd.inject({
    url: "/api/solicitudes",
    headers: { [CABECERA_PASE]: await admin() },
  });
  expect(res.statusCode).toBe(503);
  await sinBd.close();
});

it("exporta a Excel las solicitudes de los filtros actuales", async () => {
  const res = await pedir("/api/solicitudes/exportar.xlsx?bandeja=todas&tipos=PC", admin());
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
  expect(res.headers["content-disposition"]).toContain("solicitudes-condor-");
  expect(res.rawPayload.length).toBeGreaterThan(0);
});

it("devuelve el catálogo de estados ordenado", async () => {
  const res = await pedir("/api/estados", admin());
  expect(res.statusCode).toBe(200);
  const { estados } = res.json();
  expect(estados.map((e: { id: number }) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(estados[0].esInicial).toBe(true);
  expect(estados[8].nombre).toBe("Rechazado");
});
