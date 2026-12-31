import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { InformeVersion, VersionesRespuesta } from "../../src/shared/versiones.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const HTML = "<b>Texto</b> con <script>alert(1)</script> & marcas";

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29");
  // The seed owns versions 1 and 2; version 90 belongs to another application.
  await sql`INSERT INTO control_cambios_legacy.tbaplicacionesversiones
      (idversion, idaplicacion, version, descripcion, versionprincipal, urlrequisitosprevios)
    VALUES (3, 5, '2026-003', ${HTML}, 'No', '\\\\servidor.invalid\\carpeta\\requisitos-003.zip'),
      (4, 5, '2026-004', NULL, NULL, NULL),
      (90, 8, 'OTRA-001', 'Versión de otra aplicación', 'Sí', NULL)`.execute(bd.db);
  await sql`INSERT INTO control_cambios_legacy.tbversioncambios
      (idcambio, idversion, codcambio, nombrecambio, descripcioncambio, esbug, esmejora, mostrareninformegeneral)
    VALUES (31, 3, 'CC-031', ${HTML}, ${HTML}, 'Sí', 'No', 'No'),
      (30, 3, 'CC-030', 'Ajuste al 100% del listado', NULL, 'No', 'Sí', 'Sí'),
      (90, 90, 'CC-090', 'Ajuste ajeno', NULL, 'Sí', 'No', 'Sí')`.execute(bd.db);
  await sql`INSERT INTO control_cambios_legacy.tbcambiodocumentos (iddoc, idcambio, urldocumento)
    VALUES (32, 31, 'C:/carpeta/prueba-b.pdf'), (31, 31, '\\\\servidor.invalid\\carpeta\\prueba-a.pdf'),
      (33, 31, NULL)`.execute(bd.db);
  claves = await crearClaves();
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger: createLogger({ serviceName: "prueba", environment: "test", enabled: false }),
    db: restringida.db,
  });
});

afterAll(async () => {
  await app.close();
  await restringida.retirarRol();
  await bd.cerrar();
});

const pedir = async (url: string, permisos: Parameters<typeof firmarPase>[1] = undefined) =>
  app.inject({ url, headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) } });

const versionesDe = async (filtros: Record<string, string>) => {
  const res = await pedir(`/api/versiones?${new URLSearchParams(filtros)}`);
  expect(res.statusCode).toBe(200);
  return res.json<VersionesRespuesta>().elementos.map((v) => v.version);
};

describe("versiones de la aplicación", () => {
  it.each(["EsUsuarioTecnico", "EsUsuarioCalidad", "EsUsuarioAdministrador"])(
    "%s consulta la lista y el informe",
    async (permiso) => {
      for (const url of ["/api/versiones", "/api/versiones/3"]) {
        expect((await pedir(url, { [permiso]: true })).statusCode).toBe(200);
      }
    },
  );

  it("quien no tiene acceso a la aplicación recibe 403", async () => {
    for (const url of ["/api/versiones", "/api/versiones/3"]) {
      expect((await pedir(url, {})).statusCode).toBe(403);
    }
  });

  it("lista solo las versiones de esta aplicación, de la más reciente a la más antigua", async () => {
    const lista = (await pedir("/api/versiones")).json<VersionesRespuesta>();
    const esperadas = ["2026-004", "2026-003", "2026-002", "2026-001"];
    expect(lista.elementos.map((v) => v.version)).toEqual(esperadas);
    expect(lista.versiones).toEqual(esperadas);
  });

  it("filtra por versión principal, versión y nombre del cambio, y combina los filtros", async () => {
    expect(await versionesDe({ principal: "Sí" })).toEqual(["2026-001"]);
    expect(await versionesDe({ principal: "No" })).toEqual(["2026-003", "2026-002"]);
    expect(await versionesDe({ version: "2026-003" })).toEqual(["2026-003"]);
    expect(await versionesDe({ cambio: "AJUSTE" })).toEqual(["2026-003"]);
    expect(await versionesDe({ cambio: "0%" })).toEqual(["2026-003"]);
    expect(await versionesDe({ cambio: "%", version: "2026-002" })).toEqual([]);
    expect(await versionesDe({ cambio: "ajuste", principal: "Sí" })).toEqual([]);
  });

  it("sin coincidencias devuelve la lista vacía y conserva las opciones del filtro", async () => {
    const res = await pedir("/api/versiones?cambio=inexistente");
    expect(res.json()).toMatchObject({ elementos: [], versiones: { length: 4 } });
  });

  it("rechaza filtros e identificadores no válidos con 400", async () => {
    for (const url of ["/api/versiones?principal=quizas", "/api/versiones/abc"]) {
      expect((await pedir(url)).statusCode).toBe(400);
    }
  });

  it("el informe trae todos los cambios, los recuentos y solo el nombre de los documentos", async () => {
    const res = await pedir("/api/versiones/3");
    expect(res.json<InformeVersion>()).toEqual({
      idVersion: 3,
      version: "2026-003",
      descripcion: HTML,
      principal: "No",
      fechaInicio: null,
      fechaFin: null,
      requisitosPrevios: "requisitos-003.zip",
      cambiosDeErrores: 1,
      cambiosDeMejoras: 1,
      cambios: [
        {
          idCambio: 30,
          codigo: "CC-030",
          nombre: "Ajuste al 100% del listado",
          descripcion: null,
          esError: "No",
          esMejora: "Sí",
          documentos: [],
        },
        {
          idCambio: 31,
          codigo: "CC-031",
          nombre: HTML,
          descripcion: HTML,
          esError: "Sí",
          esMejora: "No",
          documentos: ["prueba-a.pdf", "prueba-b.pdf"],
        },
      ],
    });
    expect(res.body).not.toContain("carpeta");
  });

  it("una versión sin cambios devuelve el informe sin filas", async () => {
    expect((await pedir("/api/versiones/4")).json()).toMatchObject({
      cambiosDeErrores: 0,
      cambiosDeMejoras: 0,
      cambios: [],
    });
  });

  it("no da el informe de una versión de otra aplicación ni de una inexistente", async () => {
    for (const id of [90, 999]) {
      const res = await pedir(`/api/versiones/${id}`);
      expect([res.statusCode, res.json()]).toEqual([
        404,
        { error: "No se ha encontrado la versión solicitada de la aplicación." },
      ]);
    }
  });
});
