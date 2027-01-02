import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { HistorialSolicitud } from "../../src/shared/historial.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const config = () => loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });
const DIA = 24 * 60;

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeEach(async () => {
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await buildApp(config(), { logger, db: createDb<Database>(bd.url, logger) });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await app.close();
  await bd.cerrar();
});

const pedir = async (id: number | string, permisos = { EsUsuarioTecnico: true }, servidor = app) =>
  servidor.inject({
    url: `/api/solicitudes/${id}/historial`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003" }) },
  });

async function historial(id: number): Promise<HistorialSolicitud> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

it("[CON-009/tiempo-por-estado] de una aprobada suma las visitas repetidas y da todos los estados", async () => {
  const { tiempoCiclo, estados } = await historial(1005);
  expect(tiempoCiclo).toEqual({ minutos: 86 * DIA, enCurso: false });
  const dias = [1, 2, 20, 10, 3, 35, 15, 0, 0];
  expect(estados.map((e) => e.minutos)).toEqual(dias.map((n) => n * DIA));
  expect(estados.at(-1)?.nombre).toBe("Rechazado");
  expect(estados.slice(3, 5).map((e) => e.detalle?.vueltas)).toEqual([null, 2]);
});

it("[CON-009/tiempo-de-ciclo] de una abierta cuenta hasta ahora en Madrid, con el servidor en otra zona", async () => {
  vi.stubEnv("TZ", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T08:30:00Z") });
  const abierta = await historial(1001);
  expect(abierta.tiempoCiclo).toEqual({ minutos: 41 * DIA + 30, enCurso: true });
});

it("[CON-009/historial-de-estados] ordena los cambios por fecha y, en el mismo segundo, por número", async () => {
  await ejecutarSql("DELETE FROM condor_legacy.tblogestados WHERE idsolicitud = 1003");
  await ejecutarSql(`INSERT INTO condor_legacy.tblogestados
    (idsolicitud, idestadoanterior, idestadonuevo, fechatransicion, usuariotransicion) VALUES
    (1003, 2, 3, '2026-12-22 09:00', 'Persona Prueba08'),
    (1003, 1, 2, '2026-12-21 09:00', 'Persona Prueba09'),
    (1003, 3, 2, '2026-12-22 09:00', 'Persona Prueba08'),
    (1003, 2, 3, '2026-12-22 09:00', 'Persona Prueba07'), (1003, 2, 3, NULL, 'Sin fecha')`);
  const { estados } = await historial(1003);
  expect(estados.slice(0, 2).map((e) => e.minutos)).toEqual([DIA, DIA]);
  const fecha = "2026-12-22T09:00:00";
  expect(estados[1]?.detalle).toMatchObject({ inicio: fecha, cerradoPor: "Persona Prueba07" });
});

it("[CON-009/historial-de-estados] las vueltas cuentan los rechazos activos o no, y la última con el RAC", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 7");
  await ejecutarSql(`INSERT INTO condor_legacy.tbrechazos (idsolicitud, esactivo)
    VALUES (1004, 0), (1002, 0)`);
  // The Access does not read this table.
  await ejecutarSql("INSERT INTO condor_legacy.tbhistorialrechazos (idsolicitud) VALUES (1004)");
  await ejecutarSql(`INSERT INTO condor_legacy.tbvalidacionrevision (idsolicitud, ordinal)
    VALUES (1004, 4), (1004, 3), (1004, NULL)`);
  const { estados } = await historial(1004);
  expect(estados.slice(0, 6).map((e) => e.detalle?.vueltas)).toEqual([null, null, 2, 2, 4, 4]);
});

it("[CON-009/rechazos-de-calidad] da todos los rechazos, activos o no, del más reciente al más antiguo", async () => {
  await ejecutarSql(`INSERT INTO condor_legacy.tbrechazos
    (idsolicitud, fecharechazo, motivoprincipal, comentarios, usuariorechazo, esactivo) VALUES
    (1004, NULL, NULL, NULL, NULL, 0),
    (1004, '2026-12-10 09:00', 'Antiguo', '', 'Persona Prueba09', 0),
    (1004, '2026-12-20 18:30:15', 'Último', ' <b>Falta</b> & "plano"\r\nHoja 2\n', 'Persona Prueba08', 0),
    (1004, '2026-12-18 09:00', 'Misma fecha', 'Otro', 'Persona Prueba09', 0),
    (1004, NULL, 'Sin fecha', NULL, NULL, 0),
    (1002, '2026-12-19 09:00', 'De otra solicitud', NULL, NULL, -1)`);
  expect((await historial(1004)).rechazos).toEqual([
    {
      fecha: "2026-12-20T18:30:15",
      autor: "Persona Prueba08",
      motivo: "Último",
      comentarios: ' <b>Falta</b> & "plano"\r\nHoja 2\n',
      cambios: null,
    },
    // On the same date, the last one recorded goes first.
    {
      fecha: "2026-12-18T09:00:00",
      autor: "Persona Prueba09",
      motivo: "Misma fecha",
      comentarios: "Otro",
      cambios: null,
    },
    {
      fecha: "2026-12-18T09:00:00",
      autor: "Persona Prueba02",
      motivo: "Falta actualizar el plano de la placa",
      comentarios: "Se pide adjuntar el plano actualizado (datos inventados).",
      cambios: null,
    },
    {
      fecha: "2026-12-10T09:00:00",
      autor: "Persona Prueba09",
      motivo: "Antiguo",
      comentarios: "",
      cambios: null,
    },
    { fecha: null, autor: null, motivo: "Sin fecha", comentarios: null, cambios: null },
    { fecha: null, autor: null, motivo: null, comentarios: null, cambios: null },
  ]);
  expect((await historial(1001)).rechazos).toEqual([]);
});

it("[CON-056/cambios-tras-el-rechazo] cada rechazo lleva sus propios cambios, nulo si no se guardó ninguno y sin ocultar los que no se pueden leer", async () => {
  const registro = (valor_final: string) =>
    JSON.stringify({
      CDCASUB_Propuesta: {
        causaNC: {
          valor_inicial: "<i>A</i>\r\n",
          valor_final,
          fecha_ult_mod: "2026-12-20 10:30:05",
          usuario_mod: "Persona Prueba09",
        },
      },
    });
  const guardados = ["{", "{}", "", registro("B"), registro("<i>a</i>\r\n")];
  for (const [i, json] of guardados.entries())
    await sql`INSERT INTO condor_legacy.tbrechazos (idsolicitud, esactivo, fecharechazo, cambiostecnico)
      VALUES (1004, 0, ${`2026-12-2${9 - i}`}, ${json})`.execute(bd.db);
  const autor = { modificadoPor: "Persona Prueba09", fecha: "2026-12-20T10:30:05" };
  const conCampos = (campos: unknown[]) => [
    { nombre: "DETALLE Y DESCRIPCIÓN", campos },
    { nombre: "MOTIVOS", campos: [] },
  ];
  const vacio = { modificadoPor: null, fecha: null, bloques: conCampos([]), ilegible: false };
  const campo = { campo: "causaNC", antes: "<i>A</i>\r\n", despues: "B", ...autor };
  // The last one is the rejection of the seed, without a record.
  expect((await historial(1004)).rechazos.map((r) => r.cambios)).toEqual([
    { ...vacio, ilegible: true },
    null,
    null,
    { ...autor, bloques: conCampos([campo]), ilegible: false },
    vacio,
    null,
  ]);
});

it("[CON-009/historial-de-estados] cada estado, pasado, actual o futuro, lleva su descripción del catálogo, o nulo", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbestados SET descripcion = NULL");
  await ejecutarSql(`UPDATE condor_legacy.tbestados SET descripcion = '<b>Catálogo</b> ' || idestado
    WHERE idestado <> 7`);
  const descripciones = (await historial(1004)).estados.map((e) => e.descripcion);
  const esperadas = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
    n === 7 ? null : `<b>Catálogo</b> ${n}`,
  );
  expect(descripciones).toEqual(esperadas);
});

it("[CON-066/documento-de-cada-estado] cada estado anterior lleva el último documento guardado con su nombre, o nulo", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 7");
  // A number, an old name or a name without its accent do not count, as in the Access.
  await ejecutarSql(`INSERT INTO condor_legacy.tbadjuntos
    (idadjunto, idsolicitud, etapawf, nombrearchivo, fechasubida, usuariosubida) VALUES
    (101, 1003, 'PREREGISTRO', 'a', '2026-12-03', 'x'), (102, 1003, 'PREREGISTRO', 'b', '2026-12-02', 'x'),
    (103, 1003, 'REGISTRO', 'c', '2026-12-02', 'x'), (104, 1003, 'REGISTRO', 'd', '2026-12-02', 'x'),
    (105, 1003, 'modificación', 'e', '2026-12-02', 'x'), (106, 1003, '5', 'f', '2026-12-02', 'x'),
    (107, 1003, 'VALIDACION', 'g', '2026-12-02', 'x'), (108, 1003, 'Cierre', 'h', '2026-12-02', 'x'),
    (109, 1003, NULL, 'i', '2026-12-02', 'x'), (110, 1003, 'FORMALIZACIÓN', 'j', '2026-12-02', 'x'),
    (111, 1002, 'REVISIÓN', 'k', '2026-12-02', 'x')`);
  const { estados } = await historial(1003);
  const documentos = estados.slice(0, 6).map((e) => e.detalle?.idAdjunto);
  expect(documentos).toEqual([101, 104, null, 105, null, null]);
  // The current state and the later ones have no detail.
  expect(estados.slice(6).map((e) => e.detalle)).toEqual([null, null, null]);
});

it("[CON-066/documento-de-cada-envio-rac] conserva el número aunque el adjunto ya no exista, como el Access", async () => {
  await ejecutarSql("DELETE FROM condor_legacy.tbadjuntos WHERE idadjunto = 5");
  expect((await historial(1005)).enviosRac.map((e) => e.idAdjunto)).toEqual([null, 5]);
});

it("[CON-009/hitos-del-rac] el resultado es el que enseña el Access: APROBADO, COMENTARIOS o PENDIENTE", async () => {
  await ejecutarSql(`INSERT INTO condor_legacy.tbvalidacionrevision (idsolicitud, ordinal, resultado)
    VALUES (1004, 9, 'APROBADO'), (1004, 8, 'COMENTARIOS'), (1004, 7, 'PENDIENTE'),
    (1004, 6, 'aprobado'), (1004, 5, 'Comentarios'), (1004, 4, NULL), (1004, 3, ''),
    (1004, 2, 'RECHAZADO'), (1004, 1, 'APROBADO ')`);
  expect((await historial(1004)).enviosRac.map((e) => e.resultado)).toEqual([
    "APROBADO",
    "COMENTARIOS",
    "PENDIENTE",
    "APROBADO",
    "COMENTARIOS",
    ...Array(4).fill("PENDIENTE"),
  ]);
});

it("[CON-009/hitos-del-rac] ordena los envíos por vuelta, no por fecha, y da los datos como están guardados", async () => {
  await ejecutarSql(`INSERT INTO condor_legacy.tbvalidacionrevision
    (idsolicitud, ordinal, fechaenvio, fecharecepcion, comentarios, usuario, idadjunto) VALUES
    (1004, NULL, '2026-12-30 09:00', NULL, NULL, NULL, NULL),
    (1004, 1, '2026-12-29 09:00', NULL, '', 'Persona Prueba09', 0),
    (1004, 2, '2026-12-03 10:20:30', '2026-12-04 09:00', '<i>Vea</i>\r\nel plano', 'Persona Prueba08', 4),
    (1004, 2, NULL, NULL, NULL, 'Persona Prueba07', -1)`);
  const pendiente = { envio: null, recepcion: null, resultado: "PENDIENTE", idAdjunto: null };
  expect((await historial(1004)).enviosRac).toEqual([
    { ...pendiente, vuelta: 2, usuario: "Persona Prueba07", observaciones: null },
    {
      vuelta: 2,
      envio: "2026-12-03T10:20:30",
      recepcion: "2026-12-04T09:00:00",
      usuario: "Persona Prueba08",
      resultado: "PENDIENTE",
      observaciones: "<i>Vea</i>\r\nel plano",
      idAdjunto: 4,
    },
    {
      ...pendiente,
      vuelta: 1,
      envio: "2026-12-29T09:00:00",
      usuario: "Persona Prueba09",
      observaciones: "",
    },
    {
      ...pendiente,
      vuelta: null,
      envio: "2026-12-30T09:00:00",
      usuario: null,
      observaciones: null,
    },
  ]);
});

it("[CON-063/historial-del-rac] cada envío lleva su número de vuelta, y sin envíos la lista va vacía", async () => {
  expect((await historial(1005)).enviosRac).toEqual([
    {
      vuelta: 2,
      envio: "2026-11-26T09:00:00",
      recepcion: "2026-12-15T09:00:00",
      usuario: "Persona Prueba02",
      resultado: "APROBADO",
      observaciones: null,
      idAdjunto: null,
    },
    {
      vuelta: 1,
      envio: "2026-11-04T09:00:00",
      recepcion: "2026-11-20T09:00:00",
      usuario: "Persona Prueba02",
      resultado: "COMENTARIOS",
      observaciones: "Falta el ensayo (inventado).",
      idAdjunto: 5,
    },
  ]);
  expect((await historial(1001)).enviosRac).toEqual([]);
});

it("responde a los errores igual que el resumen", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999");
  for (const id of [9999, 1002]) {
    const res = await pedir(id);
    expect([res.statusCode, res.json().error]).toEqual([404, "No se ha encontrado la solicitud."]);
  }
  const noValida = await pedir("abc");
  const error = "El número de solicitud no es válido.";
  expect([noValida.statusCode, noValida.json()]).toEqual([400, { error }]);
  expect((await app.inject({ url: "/api/solicitudes/1001/historial" })).statusCode).toBe(401);
  expect((await pedir(1001, { EsUsuarioTecnico: false })).statusCode).toBe(403);
  const sinBd = await buildApp(config(), { logger });
  expect((await pedir(1001, undefined, sinBd)).statusCode).toBe(503);
  await sinBd.close();
});

it("los textos libres de rechazos y envíos al RAC no llegan al registro, ni siquiera con un 500", async () => {
  await ejecutarSql(`INSERT INTO condor_legacy.tbrechazos
    (idsolicitud, motivoprincipal, comentarios, usuariorechazo, esactivo, cambiostecnico)
    VALUES (1004, 'centinela-1', 'centinela-2', 'centinela-3', -1,
      '{"a":{"b":{"valor_final":"centinela-6"}}}'), (1004, '', '', '', 0, '{"centinela-7')`);
  await ejecutarSql(`INSERT INTO condor_legacy.tbvalidacionrevision
    (idsolicitud, ordinal, comentarios, usuario) VALUES (1004, 1, 'centinela-4', 'centinela-5')`);
  const lineas: string[] = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const registro = createLogger({
    serviceName: "prueba",
    environment: "test",
    level: "DEBUG",
    stdout: sink,
    stderr: sink,
  });
  const db = createDb<Database>(bd.url, registro);
  const conRegistro = await buildApp(config(), { logger: registro, db });
  const bien = await pedir(1004, undefined, conRegistro);
  expect(new Set(bien.body.match(/centinela-\d/g)).size).toBe(6);
  // The message of PostgreSQL quotes the text that it cannot convert.
  await ejecutarSql("ALTER TABLE condor_legacy.tbvalidacionrevision RENAME TO otra");
  await ejecutarSql(`CREATE VIEW condor_legacy.tbvalidacionrevision AS SELECT id, idsolicitud,
    ordinal, fechaenvio, fecharecepcion, resultado, usuario, comentarios,
    comentarios::integer AS idadjunto FROM condor_legacy.otra WHERE idsolicitud = 1004`);
  const leer = ejecutarSql("SELECT idadjunto FROM condor_legacy.tbvalidacionrevision");
  await expect(leer).rejects.toThrow("centinela-4");
  const mal = await pedir(1004, undefined, conRegistro);
  await conRegistro.close();
  expect([bien.statusCode, mal.statusCode]).toEqual([200, 500]);
  expect(lineas.join("")).toContain("Unhandled error");
  expect(lineas.join("") + mal.body).not.toContain("centinela");
});
