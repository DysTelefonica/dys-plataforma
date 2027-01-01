import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { RespuestaCambios, RespuestaErrores } from "../../src/shared/registros.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const config = () => loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });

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
  await app.close();
  await bd.cerrar();
});

const admin = () => firmarPase(claves, { EsUsuarioAdministrador: true }, { sub: "900001" });
const calidad = () => firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
const tecnico = (cambios = {}) =>
  firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", ...cambios });

const RUTAS = ["/cambios", "/cambios/opciones", "/errores", "/errores/opciones"];
const pedir = async (ruta: string, pase = admin(), servidor = app) =>
  servidor.inject({ url: `/api/registros${ruta}`, headers: { [CABECERA_PASE]: await pase } });

async function listar(filtros: Record<string, string> = {}): Promise<RespuestaCambios> {
  const res = await pedir(`/cambios?${new URLSearchParams(filtros)}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const ids = async (filtros: Record<string, string>) =>
  (await listar(filtros)).filas.map((f) => f.id);

async function listarErrores(filtros: Record<string, string> = {}): Promise<RespuestaErrores> {
  const res = await pedir(`/errores?${new URLSearchParams(filtros)}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const idsErrores = async (filtros: Record<string, string>) =>
  (await listarErrores(filtros)).filas.map((f) => f.id);

const insertarEn = (tabla: string, fila: Record<string, string | number | null>) =>
  sql`INSERT INTO ${sql.table(`condor_legacy.${tabla}`)}
    (${sql.join(Object.keys(fila).map((c) => sql.ref(c)))})
    VALUES (${sql.join(Object.values(fila))})`.execute(bd.db);
const insertar = (idlogcambio: number, cambios = {}) =>
  insertarEn("tblogcambios", {
    idlogcambio,
    fechahora: "2026-12-30 09:00:00",
    usuario: "Persona Prueba08",
    tabla: "tbDatosPC",
    registro: 7,
    tipooperacion: "EDICION_TECNICA",
    ...cambios,
  });
const insertarError = (idlogerror: number, cambios = {}) =>
  insertarEn("tblogerrores", {
    idlogerror,
    fechahora: "2026-12-30 09:00:00",
    modulo: "Entorno",
    numeroerror: -2147220991,
    descripcionerror: "Error inventado",
    ...cambios,
  });

it("[CON-020/consulta-en-lectura] da cada cambio con todo su detalle y quién suplantaba, tal como está guardado", async () => {
  const largo = `<b>Texto</b> & «prueba»;\r\n${"x".repeat(100_000)}`;
  await insertar(10, { valoranterior: largo, valornuevo: "" });
  const { filas, total } = await listar();
  expect(total).toBe(5);
  expect(filas[0]).toEqual({
    id: 10,
    fecha: "2026-12-30T09:00:00",
    usuario: "Persona Prueba08",
    suplantadoPor: null,
    tabla: "tbDatosPC",
    registro: 7,
    campo: null,
    valorAnterior: largo,
    valorNuevo: "",
    operacion: "EDICION_TECNICA",
  });
  expect(filas.find((f) => f.id === 2)).toMatchObject({
    usuario: "Persona Prueba02",
    suplantadoPor: "Persona Prueba01",
  });
});

it("[CON-020/consulta-en-lectura] filtra por usuario, tabla y número de registro exactos, sin distinguir mayúsculas pero sí tildes", async () => {
  await insertar(10, { usuario: "Persona Ñandú_1" });
  await insertar(11, { usuario: "persona ñandú_1", registro: 77 });
  await insertar(12, { usuario: "Persona Ñandu_1" });
  await insertar(13, { usuario: "Persona ÑandúX1", tabla: "TBDATOSPC" });
  expect(await ids({ usuario: "PERSONA ÑANDÚ_1" })).toEqual([11, 10]);
  expect(await ids({ usuario: "Persona" })).toEqual([]);
  expect(await ids({ usuario: "%" })).toEqual([]);
  expect(await ids({ tabla: "tbDatosPC" })).toEqual([13, 12, 11, 10]);
  expect(await ids({ registro: "7" })).toEqual([13, 12, 10]);
  const todos = { usuario: "Persona Ñandú_1", tabla: "tbDatosPC", registro: "77" };
  expect(await ids(todos)).toEqual([11]);
  expect(await ids({ usuario: "", tabla: "" })).toHaveLength(8);
});

it("[CON-020/consulta-en-lectura] va del más reciente al más antiguo y, si coinciden, por número; pagina y da el total", async () => {
  const usuario = "Persona Prueba07";
  for (const id of [11, 10, 12]) await insertar(id, { usuario });
  await insertar(13, { usuario, fechahora: "2026-01-01 09:00:00" });
  expect(await ids({ usuario })).toEqual([12, 11, 10, 13]);
  const { filas, total } = await listar({ usuario, porPagina: "3", pagina: "2" });
  expect([filas.map((f) => f.id), total]).toEqual([[13], 4]);
  expect(await listar({ usuario: "Nadie" })).toEqual({ filas: [], total: 0 });
});

it("[CON-020/consulta-en-lectura] las opciones son los valores guardados, sin repetir, en orden y sin los vacíos", async () => {
  await insertar(10);
  await insertar(11, { usuario: "" });
  const res = await pedir("/cambios/opciones");
  expect([res.statusCode, res.json()]).toEqual([
    200,
    {
      usuarios: ["02", "03", "08", "09"].map((n) => `Persona Prueba${n}`),
      tablas: ["tbDatosCDCA", "tbDatosCDCASUB", "tbDatosPC", "tbSolicitudes"],
    },
  ]);
});

it("[CON-021/consulta-en-lectura] da cada error con todo su detalle, tal como está guardado", async () => {
  const largo = `<b>Texto</b> & «prueba»;\r\n${"x".repeat(100_000)}`;
  await insertarError(10, { descripcionerror: largo });
  const { filas, total } = await listarErrores();
  expect(total).toBe(4);
  expect(filas[0]).toEqual({
    id: 10,
    fecha: "2026-12-30T09:00:00",
    usuario: null,
    suplantadoPor: null,
    modulo: "Entorno",
    procedimiento: null,
    numeroError: -2147220991,
    descripcionError: largo,
    contexto: null,
  });
  expect(filas.find((f) => f.id === 2)).toMatchObject({
    usuario: "Persona Prueba02",
    suplantadoPor: "Persona Prueba01",
    procedimiento: "GenerarHTML_VisualizadorDeEstado",
    contexto: "",
  });
});

it("[CON-021/consulta-en-lectura] filtra por usuario y módulo exactos y por parte del procedimiento, sin distinguir mayúsculas pero sí tildes, y con los comodines como texto", async () => {
  const usuario = "Persona Prueba08";
  await insertarError(10, { usuario, procedimiento: "Leer_Año%" });
  await insertarError(11, { usuario, modulo: "ENTORNO", procedimiento: "LeerXAño" });
  await insertarError(12, { modulo: "Entorno.Leer", procedimiento: "Leer\\Ano" });
  const porProcedimiento = (procedimiento: string) => idsErrores({ procedimiento });
  expect(await idsErrores({ usuario: "persona prueba08" })).toEqual([11, 10]);
  expect(await idsErrores({ modulo: "entorno" })).toEqual([11, 10]);
  expect(await porProcedimiento("AÑO")).toEqual([11, 10]);
  expect(await porProcedimiento("leer_")).toEqual([10]);
  expect(await porProcedimiento("%")).toEqual([10]);
  expect(await porProcedimiento("\\")).toEqual([12]);
  expect(await porProcedimiento("*")).toEqual([]);
  expect(await idsErrores({ usuario, modulo: "Entorno", procedimiento: "xa" })).toEqual([11]);
  expect(await idsErrores({ usuario: "", modulo: "", procedimiento: "" })).toHaveLength(6);
});

it("[CON-021/consulta-en-lectura] va del más reciente al más antiguo y, si coinciden, por número; pagina y da el total", async () => {
  for (const id of [11, 10, 12]) await insertarError(id);
  await insertarError(13, { fechahora: "2026-01-01 09:00:00" });
  const modulo = "Entorno";
  expect(await idsErrores({ modulo })).toEqual([12, 11, 10, 13]);
  const { filas, total } = await listarErrores({ modulo, porPagina: "3", pagina: "2" });
  expect([filas.map((f) => f.id), total]).toEqual([[13], 4]);
  expect(await listarErrores({ modulo: "Nada" })).toEqual({ filas: [], total: 0 });
});

it("[CON-021/consulta-en-lectura] las opciones son los valores guardados, sin repetir, en orden y sin los vacíos ni los nulos", async () => {
  await insertarError(10, { usuario: "" });
  await insertarError(11);
  const res = await pedir("/errores/opciones");
  expect([res.statusCode, res.json()]).toEqual([
    200,
    {
      usuarios: ["02", "03", "09"].map((n) => `Persona Prueba${n}`),
      modulos: [
        "AdjuntosServicio.GuardarAdjuntoDesdeArchivo",
        "Entorno",
        "SolicitudRepositorio.GuardarSolicitud",
        "WorkflowServicio",
      ],
    },
  ]);
});

it("ninguna de las consultas escribe nada", async () => {
  const contar = async () =>
    (
      await sql`SELECT (SELECT count(*)::int FROM condor_legacy.tblogcambios) AS cambios,
        (SELECT count(*)::int FROM condor_legacy.tblogerrores) AS errores,
        (SELECT count(*)::int FROM condor.auditoria) AS auditoria`.execute(bd.db)
    ).rows;
  for (const ruta of RUTAS) expect((await pedir(ruta)).statusCode).toBe(200);
  expect(await contar()).toEqual([{ cambios: 4, errores: 3, auditoria: 0 }]);
});

it.each([
  ["/cambios?registro=7,5", "registro"],
  ["/cambios?registro=0&otro=x", "registro, otro"],
  ["/cambios?usuario=%00", "usuario"],
  ["/cambios?tabla=a&tabla=b&porPagina=101", "tabla, porPagina"],
  ["/errores?procedimiento=a&procedimiento=b", "procedimiento"],
  ["/errores?modulo=%00&tabla=x", "modulo, tabla"],
])("rechaza «%s» con 400 y dice qué parámetro no es válido", async (ruta, parametros) => {
  const res = await pedir(ruta);
  const error = `Parámetros no válidos: ${parametros}. Revíselos y vuelva a intentarlo.`;
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

it("solo los abre Administración: 401 sin pase, 403 a los demás sin consultar la base, y 503 sin ella", async () => {
  const sinBd = await buildApp(config(), { logger });
  for (const ruta of RUTAS) {
    const nombre = `registro de ${ruta.split("/")[1]}`;
    const soloAdmin = `El ${nombre} solo está disponible para el perfil Administrador.`;
    const sinBase = `Ahora no se puede consultar el ${nombre} porque no hay base de datos.`;
    expect((await app.inject({ url: `/api/registros${ruta}` })).statusCode).toBe(401);
    expect((await pedir(ruta, firmarPase(claves, {}))).statusCode).toBe(403);
    for (const pase of [calidad(), tecnico()]) {
      const res = await pedir(ruta, pase, sinBd);
      expect([res.statusCode, res.json()]).toEqual([403, { error: soloAdmin }]);
    }
    const res = await pedir(ruta, admin(), sinBd);
    expect([res.statusCode, res.json()]).toEqual([503, { error: sinBase }]);
  }
  await sinBd.close();
});

it("al ver como un Técnico se niegan, y queda anotado sin los filtros", async () => {
  const actor = { actor_id_lanzadera: "900001", actor_nombre: "Persona Prueba01", modo: "ver" };
  const pase = tecnico({ suplantacion: actor });
  for (const ruta of RUTAS) expect((await pedir(`${ruta}?usuario=x`, pase)).statusCode).toBe(403);
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria
    ORDER BY id`.execute(bd.db);
  const anotada = (ruta: string) => ({
    actor_id: 900001,
    sujeto_id: 900003,
    ruta: `/api/registros${ruta}`,
  });
  expect(rows).toEqual(RUTAS.map(anotada));
});

it.each([
  ["/cambios", "tblogcambios", "registro"],
  ["/errores", "tblogerrores", "numeroerror"],
])(
  "ni los textos guardados ni los filtros de %s llegan a nuestro registro, tampoco con un 500",
  async (ruta, tabla, numero) => {
    await insertar(10, { usuario: "centinela", valoranterior: "centinela" });
    await insertarError(10, { usuario: "centinela", descripcionerror: "centinela" });
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const opciones = { serviceName: "prueba", environment: "test", stdout: sink, stderr: sink };
    const registro = createLogger({ ...opciones, level: "DEBUG" });
    const db = createDb<Database>(bd.url, registro);
    const conRegistro = await buildApp(config(), { logger: registro, db });
    const consulta = `${ruta}?usuario=centinela`;
    const bien = await pedir(consulta, admin(), conRegistro);
    expect([bien.statusCode, bien.json().total]).toEqual([200, 1]);
    // The message of PostgreSQL quotes the text that it cannot convert.
    const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);
    await ejecutarSql(`ALTER TABLE condor_legacy.${tabla} RENAME ${numero} TO original`);
    await ejecutarSql(`ALTER TABLE condor_legacy.${tabla} RENAME TO otra`);
    await ejecutarSql(`CREATE VIEW condor_legacy.${tabla} AS
    SELECT *, usuario::integer AS ${numero} FROM condor_legacy.otra`);
    const leer = `SELECT ${numero} FROM condor_legacy.${tabla} WHERE usuario = 'centinela'`;
    await expect(ejecutarSql(leer)).rejects.toThrow("centinela");
    const mal = await pedir(consulta, admin(), conRegistro);
    await conRegistro.close();
    expect(mal.statusCode).toBe(500);
    expect(lineas.join("")).toContain("Unhandled error");
    expect(lineas.join("") + mal.body).not.toContain("centinela");
  },
);

it("a quien no es Administrador le responde 403 aunque los parámetros no valgan: no llega a validarlos", async () => {
  for (const ruta of ["/cambios?registro=x&otro=1", "/errores?porPagina=0&otro=1"])
    for (const pase of [calidad(), tecnico()]) {
      const res = await pedir(ruta, pase);
      expect([res.statusCode, res.body.includes("Parámetros")]).toEqual([403, false]);
    }
});

it("[CON-020/consulta-en-lectura] [CON-021/consulta-en-lectura] no recorta los espacios al filtrar y da la hora de la tarde en 24 horas", async () => {
  const fila = { usuario: "Persona Prueba08 ", fechahora: "2026-12-30 21:05:09" };
  await insertar(10, fila);
  await insertar(11);
  await insertarError(10, { ...fila, procedimiento: " Leer" });
  await insertarError(11, { usuario: "Persona Prueba08", procedimiento: "Leer" });
  for (const ver of [listar, listarErrores]) {
    const { filas } = await ver({ usuario: "persona prueba08 " });
    expect(filas.map((f) => [f.id, f.fecha])).toEqual([[10, "2026-12-30T21:05:09"]]);
  }
  expect(await ids({ usuario: "Persona Prueba08" })).toEqual([11]);
  expect(await idsErrores({ procedimiento: " leer" })).toEqual([10]);
});
