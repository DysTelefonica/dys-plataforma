import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { OpcionesFiltros, RespuestaSolicitudes } from "../../src/shared/solicitudes.js";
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

const admin = (sub = "900001") => firmarPase(claves, { EsUsuarioAdministrador: true }, { sub });
const calidad = () => firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
const tecnico = (sub = "900003") => firmarPase(claves, { EsUsuarioTecnico: true }, { sub });

const pedir = async (consulta: string, pase: Promise<string>, servidor = app) =>
  servidor.inject({
    url: `/api/solicitudes${consulta}`,
    headers: { [CABECERA_PASE]: await pase },
  });

async function listar(consulta: string, pase: Promise<string>): Promise<RespuestaSolicitudes> {
  const res = await pedir(consulta, pase);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const ids = async (consulta: string, pase: Promise<string>) =>
  (await listar(consulta, pase)).filas.map((f) => f.id);

const insertarSolicitud = (id: number, expediente: number, estado: number, fecha = "2026-09-01") =>
  sql`INSERT INTO condor_legacy.tbsolicitudes
    (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
    VALUES (${id}, ${expediente}, 'PC', ${`PC-PRUEBA-${id}`}, ${estado}, ${fecha}, 'Persona Prueba02')`.execute(
    bd.db,
  );
const insertarResponsable = (expediente: number, usuario: number, jefe: string) =>
  sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario, esjefeproyecto)
    VALUES (${expediente}, ${usuario}, ${jefe})`.execute(bd.db);

it("[CON-008/mas-recientes-primero] lista por fecha de creación descendente y, si coincide, por número", async () => {
  await insertarSolicitud(2001, 412, 1, "2026-12-20 09:00:00");
  expect(await ids("", admin())).toEqual([2001, 1003, 1004, 1001, 1002, 1006, 1005]);
});

it("devuelve las columnas visibles del listado del Access, con el nombre de cada tipo", async () => {
  const { filas } = await listar("", admin());
  expect(filas[0]).toEqual({
    id: 1003,
    idExpediente: 412,
    estado: "DESARROLLO TÉCNICO",
    tipo: "PC_SUB",
    tipoNombre: "Propuesta de Cambio de subcontratista",
    codigo: "PCSUB-2026-0031",
    nemotecnico: "NEMO-PRUEBA-412",
    responsableTecnico: "Persona Prueba03",
    responsableCalidad: "Persona Prueba02",
  });
  expect(Object.fromEntries(filas.map((f) => [f.tipo, f.tipoNombre]))).toEqual({
    PC: "Propuesta de Cambio",
    PC_SUB: "Propuesta de Cambio de subcontratista",
    CD_CA: "Concesión/Desviación",
    CD_CA_SUB: "Concesión/Desviación de subcontratista",
  });
});

it.each([
  ["expediente", 999, 1],
  ["estado", 412, 99],
])("no lista una solicitud cuyo %s no existe, como el Access", async (_que, expediente, estado) => {
  await insertarSolicitud(2001, expediente, estado);
  expect(await ids("", admin())).not.toContain(2001);
});

it("[CON-008/responsable-tecnico-es-el-jefe-de-proyecto] muestra al jefe de proyecto de menor número o nada", async () => {
  await insertarResponsable(412, 900001, "SÍ");
  await sql`UPDATE expedientes_legacy.tbexpedientesresponsables SET esjefeproyecto = 'No'
    WHERE idexpediente = 398`.execute(bd.db);
  const { filas } = await listar("", admin());
  expect(Object.fromEntries(filas.map((f) => [f.idExpediente, f.responsableTecnico]))).toEqual({
    412: "Persona Prueba01",
    398: null,
    210: "Persona Prueba01",
    305: "Persona Prueba04",
  });
});

it("[CON-008/texto-en-codigo-nemotecnico-o-expediente] busca el texto contenido en los tres campos", async () => {
  await sql`UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = 'ÑANDÚ 100%'
    WHERE idexpediente = 305`.execute(bd.db);
  const buscar = (q: string) => ids(`?q=${encodeURIComponent(q)}`, admin());
  expect(await buscar("cdca-2026")).toEqual([1002, 1006]);
  expect(await buscar("prueba-210")).toEqual([1004]);
  expect(await buscar("exp-2026-0412")).toEqual([1003, 1001]);
  expect(await buscar("ñandu")).toEqual([1005]);
  expect(await buscar("nandu")).toEqual([]);
  expect(await buscar("%")).toEqual([1005]);
  expect(await buscar("0412 pcsub")).toEqual([1003]);
  expect(await buscar("conectores")).toEqual([]);
  expect(await buscar("  ")).toHaveLength(6);
});

it("[CON-008/pendientes-segun-perfil] cada perfil tiene pendientes sus estados", async () => {
  await insertarSolicitud(2006, 412, 6);
  await insertarSolicitud(2003, 305, 3);
  await insertarSolicitud(2004, 412, 4);
  const deCalidad = [1004, 1001, 1002, 1006, 2006, 2004];
  expect(await ids("?soloPendientes=true", calidad())).toEqual(deCalidad);
  expect(await ids("?soloPendientes=true", admin())).toEqual(deCalidad);
  expect(await ids("?soloPendientes=true", tecnico())).toEqual([1003]);
});

it("[CON-008/solo-mis-solicitudes] para Calidad y Administración son las de su responsabilidad de calidad", async () => {
  expect(await ids("?soloMias=true", calidad())).toEqual([1003, 1001, 1002, 1006, 1005]);
  expect(await ids("?soloMias=true", admin("900004"))).toEqual([1004]);
  // Project manager of 210, but not its quality manager.
  expect(await ids("?soloMias=true", admin("900001"))).toEqual([]);
});

it("[CON-008/tecnico-solo-ve-las-suyas] ve las de los expedientes de los que es responsable, sin poder ampliarlas", async () => {
  const suyas = [1003, 1001, 1002, 1006];
  expect(await ids("", tecnico())).toEqual(suyas);
  expect(await ids("?soloMias=false&soloPendientes=false&porPagina=100", tecnico())).toEqual(suyas);
  expect((await pedir("?rol=administrador", tecnico())).statusCode).toBe(400);
  expect(await ids("", tecnico("900002"))).toEqual([]);
  // Any responsable counts, not only the project manager.
  await insertarResponsable(305, 900003, "No");
  expect(await ids("", tecnico())).toEqual([...suyas, 1005]);
});

it("un administrador que ve como un Técnico recibe la lista del Técnico", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const pase = firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", suplantacion });
  expect(await ids("?soloMias=false", pase)).toEqual([1003, 1001, 1002, 1006]);
});

it("[CON-008/filtro-tipo] solo lista las del tipo exacto", async () => {
  expect(await ids("?tipo=PC", admin())).toEqual([1001, 1005]);
  expect(await ids("?tipo=PC_SUB", calidad())).toEqual([1003]);
  expect(await ids("?tipo=CD_CA", admin())).toEqual([1002, 1006]);
  expect(await ids("?tipo=CD_CA_SUB", admin())).toEqual([1004]);
});

it("[CON-008/filtro-estado] admite uno o varios estados y no se aplica con «solo pendientes»", async () => {
  expect(await ids("?estado=8", admin())).toEqual([1005]);
  expect(await ids("?estado=3,8", calidad())).toEqual([1003, 1005]);
  expect(await ids("?estado=99", admin())).toEqual([]);
  expect(await ids("?estado=8&soloPendientes=true", admin())).toEqual([1004, 1001, 1002, 1006]);
  expect(await ids("?estado=8&soloPendientes=true", tecnico())).toEqual([1003]);
});

it("[CON-008/filtro-responsable-tecnico] vale cualquier responsable y no se aplica con «solo mis solicitudes»", async () => {
  expect(await ids("?responsableTecnico=900001", admin())).toEqual([1004]);
  await insertarResponsable(305, 900001, "No");
  expect(await ids("?responsableTecnico=900001", calidad())).toEqual([1004, 1005]);
  expect(await ids("?responsableTecnico=999999", admin())).toEqual([]);
  const suyas = [1003, 1001, 1002, 1006, 1005];
  expect(await ids("?responsableTecnico=900001&soloMias=true", calidad())).toEqual(suyas);
});

it("[CON-008/filtro-responsable-calidad] es el del expediente y no se aplica con «solo mis solicitudes»", async () => {
  expect(await ids("?responsableCalidad=900004", admin())).toEqual([1004]);
  expect(await ids("?responsableCalidad=999999", admin())).toEqual([]);
  const suyas = [1003, 1001, 1002, 1006, 1005];
  expect(await ids("?responsableCalidad=900004&soloMias=true", calidad())).toEqual(suyas);
});

it("[CON-008/filtro-suministrador] vale cualquier suministrador del expediente, también con las casillas", async () => {
  expect(await ids("?suministrador=1", admin())).toEqual([1003, 1001, 1005]);
  expect(await ids("?suministrador=3", admin())).toEqual([1003, 1001]);
  expect(await ids("?suministrador=999", admin())).toEqual([]);
  expect(await ids("?suministrador=4&soloMias=true", calidad())).toEqual([]);
  expect(await ids("?suministrador=1&soloPendientes=true", calidad())).toEqual([1001]);
});

it("combina todos los filtros y cuenta solo lo filtrado", async () => {
  const filtros = "tipo=CD_CA&estado=5,8&responsableTecnico=900003&responsableCalidad=900002";
  const { filas, total } = await listar(`?${filtros}&suministrador=2&q=cdca`, admin());
  expect([filas.map((f) => f.id), total]).toEqual([[1002], 1]);
});

it("ningún filtro amplía la lista del Técnico, y los de responsable no se le aplican", async () => {
  const suyas = [1003, 1001, 1002, 1006];
  expect(await ids("?responsableTecnico=900001&soloMias=false", tecnico())).toEqual(suyas);
  expect(await ids("?responsableCalidad=900004&soloMias=false", tecnico())).toEqual(suyas);
  expect(await ids("?suministrador=4", tecnico())).toEqual([]);
  expect(await ids("?tipo=CD_CA_SUB", tecnico())).toEqual([]);
  expect(await ids("?estado=4,8", tecnico())).toEqual([]);
});

const pedirOpciones = (pase: Promise<string>, servidor = app) => pedir("/opciones", pase, servidor);

it("ofrece las opciones de los filtros con el origen y el orden del Access, solo con número y nombre", async () => {
  await sql`UPDATE condor_legacy.tbestados SET orden = 5 WHERE idestado = 9`.execute(bd.db);
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'Persona Prueba09'
    WHERE id = 900003`.execute(bd.db);
  // Left out: no longer active, or not a project manager. 900001 manages only an expediente without PECAL.
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = '2026-01-01'
    WHERE id = 900002`.execute(bd.db);
  await insertarResponsable(412, 900002, "Sí");
  await insertarResponsable(412, 900001, "No");
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nombre = 'Suministrador Prueba Z'
    WHERE idsuministrador = 1`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = ''
    WHERE idsuministrador = 3`.execute(bd.db);
  const res = await pedirOpciones(calidad());
  expect(res.statusCode, res.body).toBe(200);
  const opciones: OpcionesFiltros = res.json();
  expect(opciones.estados.map((e) => e.id)).toEqual([9, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(opciones).toEqual({
    tipos: [
      { id: "PC", nombre: "Propuesta de Cambio" },
      { id: "PC_SUB", nombre: "Propuesta de Cambio de subcontratista" },
      { id: "CD_CA", nombre: "Concesión/Desviación" },
      { id: "CD_CA_SUB", nombre: "Concesión/Desviación de subcontratista" },
    ],
    estados: expect.arrayContaining([{ id: 9, nombre: "Rechazado" }]),
    responsablesTecnicos: [
      { id: 900004, nombre: "Persona Prueba04" },
      { id: 900003, nombre: "Persona Prueba09" },
    ],
    responsablesCalidad: [{ id: 900004, nombre: "Persona Prueba04" }],
    suministradores: [
      { id: 3, nombre: "Subcontratista Prueba C" },
      { id: 4, nombre: "SUB-D" },
      { id: 2, nombre: "SUM-B" },
      { id: 1, nombre: "SUM-A" },
    ],
  });
});

async function responsablesCalidad() {
  const res = await pedirOpciones(admin());
  expect(res.statusCode, res.body).toBe(200);
  expect(res.body).not.toContain("@");
  return (res.json() as OpcionesFiltros).responsablesCalidad;
}

it("ofrece por nombre los responsables de calidad activos de Condor, sin sus correos", async () => {
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'Persona Prueba09'
    WHERE id = 900002`.execute(bd.db);
  // Left out by the seed: 900001 is not Calidad, 900003 only in another application, 900005 is inactive.
  const esperados = [
    { id: 900004, nombre: "Persona Prueba04" },
    { id: 900002, nombre: "Persona Prueba09" },
  ];
  expect(await responsablesCalidad()).toEqual(esperados);
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = NULL
    WHERE id = 900005`.execute(bd.db);
  expect((await responsablesCalidad()).map((r) => r.id)).toEqual([900004, 900005, 900002]);
});

it("reconoce al responsable de calidad sin distinguir mayúsculas y lo ofrece una sola vez", async () => {
  // The certified foreign key already forces the same case; the Access rule does not rely on it.
  await sql`ALTER TABLE lanzadera_legacy.tbusuariosaplicacionespermisos
    DROP CONSTRAINT "fk_{d37b534e-7186-4341-95de-c52bb833445f}"`.execute(bd.db);
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
    (correousuario, idaplicacion, esusuariocalidad)
    VALUES ('PRUEBA01@example.invalid', 23, 'SÍ'), ('PRUEBA02@example.invalid', 23, 'sí')`.execute(
    bd.db,
  );
  expect((await responsablesCalidad()).map((r) => r.id)).toEqual([900001, 900002, 900004]);
});

it("no da las opciones al Técnico, que en el Access no tiene filtros avanzados", async () => {
  const res = await pedirOpciones(tecnico());
  const error = "Los filtros avanzados no están disponibles para el perfil Técnico.";
  expect([res.statusCode, res.json()]).toEqual([403, { error }]);
});

it("pagina el resultado e informa del total", async () => {
  const pagina = await listar("?porPagina=4&pagina=2", admin());
  expect(pagina.filas.map((f) => f.id)).toEqual([1006, 1005]);
  expect(await listar("?pagina=9", admin())).toEqual({ total: 6, filas: [] });
});

it.each([
  ["tipo=OTRO", "tipo"],
  ["tipo=pc", "tipo"],
  ["estado=3,x", "estado"],
  ["estado=", "estado"],
  ["estado=1,2,3,4,5,6,7,8,9,10", "estado"],
  ["responsableTecnico=1e3", "responsableTecnico"],
  ["responsableCalidad=-1", "responsableCalidad"],
  ["suministrador=2147483648", "suministrador"],
  ["otro=1", "otro"],
  ["soloPendientes=quizas", "soloPendientes"],
  ["pagina=0", "pagina"],
  ["porPagina=101", "porPagina"],
  ["q=%00", "q"],
  [`q=${"a".repeat(121)}`, "q"],
])("rechaza «%s» con 400 y dice qué parámetro no es válido", async (consulta, parametro) => {
  const res = await pedir(`?${consulta}`, admin());
  const error = `Parámetros no válidos: ${parametro}. Revíselos y vuelva a intentarlo.`;
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

it("sin pase responde 401, y sin acceso a Condor, 403", async () => {
  expect((await app.inject({ url: "/api/solicitudes" })).statusCode).toBe(401);
  expect((await pedir("", firmarPase(claves, {}))).statusCode).toBe(403);
});

it("sin base de datos responde 503", async () => {
  const sinBd = await buildApp(config(), { logger });
  const respuestas = [await pedir("", admin(), sinBd), await pedirOpciones(admin(), sinBd)];
  await sinBd.close();
  const error = "Ahora no se pueden consultar las solicitudes porque no hay base de datos.";
  for (const res of respuestas) expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});
