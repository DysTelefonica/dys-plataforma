import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { RespuestaSolicitudes } from "../../src/shared/solicitudes.js";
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

it("pagina el resultado e informa del total", async () => {
  const pagina = await listar("?porPagina=4&pagina=2", admin());
  expect(pagina.filas.map((f) => f.id)).toEqual([1006, 1005]);
  expect(await listar("?pagina=9", admin())).toEqual({ total: 6, filas: [] });
});

it.each([
  ["tipo=OTRO", "tipo"],
  ["estado=99", "estado"],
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
  const res = await pedir("", admin(), sinBd);
  await sinBd.close();
  const error = "Ahora no se pueden consultar las solicitudes porque no hay base de datos.";
  expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});
