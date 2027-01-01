import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { AdjuntosSolicitud } from "../../src/shared/adjuntos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const config = () => loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[];
beforeEach(async () => {
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  lineas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    level: "DEBUG",
    stdout: sink,
    stderr: sink,
  });
  app = await buildApp(config(), { logger, db: createDb<Database>(bd.url, logger) });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const pedir = async (
  id: number | string,
  permisos: Record<string, boolean> = { EsUsuarioTecnico: true },
  extra: Record<string, unknown> = {},
  servidor = app,
) =>
  servidor.inject({
    url: `/api/solicitudes/${id}/adjuntos`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003", ...extra }) },
  });

async function adjuntos(id: number): Promise<AdjuntosSolicitud["adjuntos"]> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().adjuntos;
}

type Nuevo = { etapa?: string | null; nombre?: string; fecha?: string; descripcion?: string };
/** On 1003, which has no attachments in the seed. They all have the same date unless given. */
async function insertar(...nuevos: Nuevo[]) {
  for (const { etapa = "Otro", nombre = "a.pdf", fecha = "2026-12-01", descripcion } of nuevos)
    await sql`INSERT INTO condor_legacy.tbadjuntos
      (idsolicitud, etapawf, nombrearchivo, fechasubida, usuariosubida, descripcion) VALUES
      (1003, ${etapa}, ${nombre}, ${fecha}, 'Persona Prueba09', ${descripcion ?? null})`.execute(
      bd.db,
    );
}

it("[CON-014/lista-de-adjuntos] da a cada perfil los de esa solicitud, sin fecha, persona ni ruta", async () => {
  const comun = { tipo: "Adjuntado", etapa: "REGISTRO", etapaNombre: null };
  const descripcion = "Adjunto de la etapa REGISTRO";
  for (const perfil of ["EsUsuarioAdministrador", "EsUsuarioCalidad", "EsUsuarioTecnico"]) {
    const res = await pedir(1001, { [perfil]: true });
    expect([res.statusCode, res.json()]).toEqual([
      200,
      {
        adjuntos: [
          { id: 2, nombre: "pc-0142-plano.pdf", ...comun, descripcion },
          { id: 1, nombre: "pc-0142-propuesta.pdf", ...comun, descripcion },
        ],
      },
    ]);
  }
  expect(await adjuntos(1003)).toEqual([]);
});

it("[CON-014/lista-de-adjuntos] ordena del más reciente al más antiguo y, en el mismo segundo, por número, sin filtrar por estado ni etapa", async () => {
  await insertar(
    { nombre: "1", fecha: "2026-12-02 10:00", etapa: "FORMALIZACIÓN" },
    { nombre: "2", fecha: "2026-12-03 10:00" },
    { nombre: "3", fecha: "2026-12-02 10:00", etapa: "Cierre" },
    { nombre: "4", fecha: "2026-12-01 10:00", etapa: "Cierre" },
  );
  for (const estado of [1, 3, 8, 9]) {
    await sql`UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${estado}`.execute(bd.db);
    expect((await adjuntos(1003)).map((a) => a.nombre)).toEqual(["2", "3", "1", "4"]);
  }
});

it("[CON-014/lista-de-adjuntos] solo traduce la etapa si es el número exacto de un estado; lo demás va como está guardado", async () => {
  const etapas = ["5", "99", "05", "5 ", "Documento Final Firmado", "validación", "", null];
  await insertar(...etapas.map((etapa) => ({ etapa })));
  expect((await adjuntos(1003)).reverse().map((a) => [a.etapa, a.etapaNombre])).toEqual(
    etapas.map((etapa) => [etapa, etapa === "5" ? "VALIDACIÓN" : null]),
  );
});

it("[CON-014/lista-de-adjuntos] sin tipo ni descripción van nulos, y los textos van sin escapar", async () => {
  const texto = `<b>a; "b" & 'c'`;
  await insertar({}, { nombre: `${texto}.pdf`, descripcion: `${texto}\r\n` });
  expect(await adjuntos(1003)).toMatchObject([
    { nombre: `${texto}.pdf`, descripcion: `${texto}\r\n` },
    { nombre: "a.pdf", tipo: null, descripcion: null },
  ]);
});

it("[CON-014/lista-de-adjuntos] de un nombre guardado con ruta solo da el fichero", async () => {
  const rutas = [
    "C:\\carpeta\\uno.pdf",
    "\\\\equipo\\x\\dos.pdf",
    "..\\..\\tres.pdf",
    "/x/cuatro.pdf",
    "C:\\carpeta\r\n\\x\\cinco.pdf",
  ];
  await insertar(...rutas.map((nombre) => ({ nombre })));
  const esperados = ["cinco.pdf", "cuatro.pdf", "tres.pdf", "dos.pdf", "uno.pdf"];
  expect((await adjuntos(1003)).map((a) => a.nombre)).toEqual(esperados);
});

it("responde a los errores igual que el resumen", async () => {
  await sql`UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999`.execute(bd.db);
  for (const id of [9999, 1001]) {
    const res = await pedir(id);
    expect([res.statusCode, res.json().error]).toEqual([404, "No se ha encontrado la solicitud."]);
  }
  const noValida = await pedir("abc");
  const error = "El número de solicitud no es válido.";
  expect([noValida.statusCode, noValida.json()]).toEqual([400, { error }]);
  expect((await app.inject({ url: "/api/solicitudes/1001/adjuntos" })).statusCode).toBe(401);
  expect((await pedir(1001, {})).statusCode).toBe(403);
  const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
  const sinBd = await buildApp(config(), { logger });
  expect((await pedir(1001, undefined, {}, sinBd)).statusCode).toBe(503);
  await sinBd.close();
});

it("viendo como otra persona queda anotado, y los nombres de fichero no llegan al registro, ni con un 500", async () => {
  await insertar({ nombre: "centinela-1", descripcion: "centinela-2" });
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const bien = await pedir(1003, undefined, { suplantacion });
  expect(new Set(bien.body.match(/centinela-\d/g)).size).toBe(2);
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria`.execute(bd.db);
  const ruta = "/api/solicitudes/1003/adjuntos";
  expect(rows).toEqual([{ actor_id: 900001, sujeto_id: 900003, ruta }]);
  // The message of PostgreSQL quotes the text that it cannot convert.
  await sql`ALTER TABLE condor_legacy.tbadjuntos RENAME TO otra`.execute(bd.db);
  await sql`CREATE VIEW condor_legacy.tbadjuntos AS SELECT idadjunto, idsolicitud, etapawf,
    fechasubida, tipoaccion, descripcion, nombrearchivo::integer AS nombrearchivo
    FROM condor_legacy.otra WHERE idsolicitud = 1003`.execute(bd.db);
  const mal = await pedir(1003);
  expect([bien.statusCode, mal.statusCode]).toEqual([200, 500]);
  expect(lineas.join("")).toContain("Unhandled error");
  expect(lineas.join("") + mal.body).not.toContain("centinela");
});
