import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let carpeta: string;
let app: FastifyInstance;
const crear = (raiz?: string) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ANEXOS_FS_RAIZ: raiz }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
const pedir = async (id: string | number, permisos?: object, en = app) =>
  en.inject({
    url: `/api/nc-proyecto/documentos/${id}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
  });

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, hoyEnMadrid());
  // Además de los de la semilla (1 a 3): nombres que no deben sacar nada de la carpeta.
  await sql`INSERT INTO noconformidades_legacy.tbncdocumentos (iddocumento, documento, nombreanexo)
    VALUES (11, 'Vacío', NULL), (12, 'Fuera', '../fuera.txt'), (13, 'Carpeta', 'dentro'),
      (14, 'Con tilde', 'Año 1.txt')`.execute(bd.db);
  const base = await mkdtemp(join(tmpdir(), "nc-documentos-"));
  carpeta = join(base, "Anexos");
  await mkdir(join(carpeta, "dentro"), { recursive: true });
  await writeFile(join(base, "fuera.txt"), "no debe salir");
  await writeFile(join(carpeta, "NC0004_01.pdf"), "de la NC");
  await writeFile(join(carpeta, "NC0004_AR0411_01.pdf"), "de la tarea");
  await writeFile(join(carpeta, "Año 1.txt"), "tilde");
  claves = await crearClaves();
  app = await crear(carpeta);
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
  await rm(join(carpeta, ".."), { recursive: true });
});

describe("descargar un documento", () => {
  it.each([
    [1, "de la NC", "NC0004_01.pdf"],
    [2, "de la tarea", "NC0004_AR0411_01.pdf"],
    [14, "tilde", "A%C3%B1o%201.txt"],
  ])("el %i, por su identificador, también a un técnico", async (id, contenido, nombre) => {
    const res = await pedir(id, { EsUsuarioTecnico: true });
    expect([res.statusCode, res.body]).toEqual([200, contenido]);
    expect(res.headers).toMatchObject({
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${nombre}`,
      "x-content-type-options": "nosniff",
      "content-length": String(Buffer.byteLength(contenido)),
    });
  });

  it.each([
    ["falta en la carpeta", 3],
    ["no tiene nombre", 11],
    ["su nombre sale de la carpeta", 12],
    ["es una carpeta", 13],
  ])("si %s, 404 y lo dice", async (_caso, id) => {
    const res = await pedir(id);
    expect([res.statusCode, res.json()]).toEqual([
      404,
      { error: "El fichero de este documento no está en la carpeta de anexos." },
    ]);
  });

  it("400, 401, 403 y 404 según la petición", async () => {
    expect((await app.inject({ url: "/api/nc-proyecto/documentos/1" })).statusCode).toBe(401);
    expect((await pedir(1, {})).statusCode).toBe(403);
    expect((await pedir("NC0004_01.pdf")).statusCode).toBe(400);
    expect((await pedir("..%2Ffuera.txt")).statusCode).toBe(400);
    const res = await pedir(999);
    expect([res.statusCode, res.json()]).toEqual([
      404,
      { error: "El documento no existe o ya no está." },
    ]);
  });

  it.each<[string, () => string | undefined]>([
    ["sin carpeta configurada", () => undefined],
    ["con una carpeta que no está montada", () => join(carpeta, "no-montada")],
  ])("%s, 503 y no la crea", async (_caso, raiz) => {
    const otra = await crear(raiz());
    const res = await pedir(1, undefined, otra);
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "Los documentos no están disponibles en esta instalación." },
    ]);
    await otra.close();
    expect((await readdir(carpeta)).sort()).toEqual(
      ["Año 1.txt", "NC0004_01.pdf", "NC0004_AR0411_01.pdf", "dentro"].sort(),
    );
  });
});

describe("descargar un documento de auditoría", () => {
  // La auditoría 1 de la semilla empezó hace 200 días.
  const anio = new Date(
    Date.parse(`${hoyEnMadrid()}T00:00:00Z`) - 200 * 86_400_000,
  ).getUTCFullYear();
  let raiz: string;
  let conAuditorias: FastifyInstance;
  beforeAll(async () => {
    raiz = join(carpeta, "..", "Auditorias");
    const nc = join(raiz, `${anio}_Interna`, "NC01");
    await mkdir(join(nc, "AR01"), { recursive: true });
    await writeFile(join(raiz, `${anio}_Interna`, "AU_01.pdf"), "de la auditoría");
    await writeFile(join(nc, "NC01_01.pdf"), "de la NC");
    await writeFile(join(nc, "AR01", "AR01_01.pdf"), "de la tarea");
    // Los de la semilla son 1 a 3. Estos no deben sacar nada de la carpeta ni dar error.
    await sql`INSERT INTO noconformidades_legacy.tbauditorias (idauditoria, tipo, fechainicio)
      VALUES (90, '../..', '2020-01-01'), (91, NULL, NULL)`.execute(bd.db);
    await sql`INSERT INTO noconformidades_legacy.tbdocumentosauditorias
      (iddocumento, idauditoria, documento, nombreanexo) VALUES
      (90, 90, 'Por el tipo', 'fuera.txt'), (91, 91, 'Sin nombre de carpeta', 'fuera.txt'),
      (92, 1, 'Por el fichero', '../../fuera.txt'), (93, 1, 'Falta', 'nada.pdf')`.execute(bd.db);
    conAuditorias = await buildApp(
      loadConfig({
        LANZADERA_JWKS: JSON.stringify(claves.jwks),
        ANEXOS_AUDITORIAS_FS_RAIZ: raiz,
      }),
      { logger, db: createDb<Database>(bd.url, logger) },
    );
  });
  afterAll(() => conAuditorias.close());
  const pedirAuditoria = async (id: string | number, permisos: object, en = conAuditorias) =>
    en.inject({
      url: `/api/nc-auditoria/documentos/${id}`,
      headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
    });
  const CALIDAD = { EsUsuarioCalidad: true };

  it.each([
    ["de la auditoría", 1],
    ["de la NC", 2],
    ["de la tarea", 3],
  ])("el %s, en la carpeta en que lo guarda el Access", async (contenido, id) => {
    const res = await pedirAuditoria(id, CALIDAD);
    expect([res.statusCode, res.body]).toEqual([200, contenido]);
  });

  it.each([90, 91, 92, 93])("el %i no sale de la carpeta: 404 y lo dice", async (id) => {
    const res = await pedirAuditoria(id, CALIDAD);
    expect([res.statusCode, res.json()]).toEqual([
      404,
      { error: "El fichero de este documento no está en la carpeta de anexos." },
    ]);
  });

  it("un técnico recibe 403, también si el documento no existe; sin carpeta, 503", async () => {
    for (const id of [3, 999]) {
      expect((await pedirAuditoria(id, { EsUsuarioTecnico: true })).statusCode).toBe(403);
    }
    expect((await pedirAuditoria(999, CALIDAD)).statusCode).toBe(404);
    expect((await pedirAuditoria("..%2F1", CALIDAD)).statusCode).toBe(400);
    // La de proyecto no vale para estos.
    expect((await pedirAuditoria(3, CALIDAD, app)).statusCode).toBe(503);
  });
});
