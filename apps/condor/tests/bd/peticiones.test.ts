import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { RespuestaPeticiones } from "../../src/shared/peticiones.js";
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
const tecnico = () => firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });

const pedir = async (consulta: string, pase = admin(), servidor = app) =>
  servidor.inject({
    url: `/api/peticiones${consulta}`,
    headers: { [CABECERA_PASE]: await pase },
  });

async function listar(consulta: string, pase = admin()): Promise<RespuestaPeticiones> {
  const res = await pedir(consulta, pase);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const ids = async (consulta: string, pase = admin()) =>
  (await listar(consulta, pase)).filas.map((f) => f.id);

const insertar = (
  id: number,
  fecha: string,
  { expediente = 412, suministrador = 3, solicitud = null as number | null } = {},
) =>
  sql`INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, idsolicitud, fechacreacion, usuariocreacion)
    VALUES (${id}, ${expediente}, ${suministrador}, 'PCSUB', 'APROBADA', ${solicitud}, ${fecha},
      'Persona Prueba09')`.execute(bd.db);

it("[CON-015/mas-recientes-primero] ordena por fecha de alta descendente y, si coincide, por número", async () => {
  await insertar(10, "2026-12-26 09:00:00");
  await insertar(11, "2026-12-01 09:00:00");
  expect(await ids("")).toEqual([10, 3, 2, 1, 11]);
});

it("[CON-015/todos-los-perfiles-ven-todas] el Técnico también las ve todas y puede filtrarlas", async () => {
  // Expediente 210: 900003 is not a responsable and 900002 is not its quality manager.
  for (const pase of [admin, calidad, tecnico]) expect(await ids("", pase())).toEqual([3, 2, 1]);
  expect(await ids("?expediente=210", tecnico())).toEqual([2]);
});

it("devuelve los datos de las columnas del Access, tal como están guardados", async () => {
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = ' '
    WHERE idsuministrador = 4`.execute(bd.db);
  const { filas, total } = await listar("");
  expect(total).toBe(3);
  expect(filas[2]).toEqual({
    id: 1,
    codigoExpediente: "EXP-2026-0412",
    nemotecnico: "NEMO-PRUEBA-412",
    subsuministrador: "SUB-C",
    tipo: "PCSUB",
    resultado: "APROBADA",
    idSolicitud: 1003,
    responsableCalidad: "Persona Prueba02",
    fechaCreacion: "2026-12-19T09:00:00",
  });
  // Without nemotécnico, the name; and not linked yet.
  expect(filas[1]).toMatchObject({
    subsuministrador: "Subcontratista Prueba D",
    idSolicitud: null,
  });
});

it("lista también una petición cuyo expediente o sub-suministrador no existe", async () => {
  await insertar(10, "2026-12-28", { expediente: 999, suministrador: 998 });
  expect((await listar("?expediente=999&subsuministrador=998")).filas).toEqual([
    expect.objectContaining({
      id: 10,
      codigoExpediente: null,
      nemotecnico: null,
      subsuministrador: null,
      responsableCalidad: null,
    }),
  ]);
});

it("[CON-015/filtro-subsuministrador] solo las de ese sub-suministrador", async () => {
  expect(await ids("?subsuministrador=3")).toEqual([3, 1]);
  expect(await ids("?subsuministrador=1")).toEqual([]);
});

it("[CON-015/filtro-expediente] solo las de ese expediente", async () => {
  expect(await ids("?expediente=412")).toEqual([3, 1]);
  expect(await ids("?expediente=398")).toEqual([]);
});

it("[CON-015/filtro-fechas-de-alta] incluye enteros los dos días, y cada fecha vale por separado", async () => {
  await insertar(10, "2026-12-22 00:00:00");
  await insertar(11, "2026-12-22 23:59:59");
  await insertar(12, "2026-12-23 00:00:00");
  await insertar(13, "2026-12-21 23:59:59");
  expect(await ids("?fechaDesde=2026-12-22&fechaHasta=2026-12-22")).toEqual([11, 2, 10]);
  expect(await ids("?fechaDesde=2026-12-22")).toEqual([3, 12, 11, 2, 10]);
  expect(await ids("?fechaHasta=2026-12-22")).toEqual([11, 2, 10, 13, 1]);
  expect(await ids("?fechaDesde=&fechaHasta=2026-12-19")).toEqual([1]);
});

const RANGO = "La fecha desde del filtro no puede ser posterior a la fecha hasta.";
const FECHAS = "Las fechas del filtro deben ser fechas válidas o quedar vacías.";
it.each([
  ["fechaDesde=2026-12-23&fechaHasta=2026-12-22", RANGO],
  ["fechaDesde=2026-02-30", FECHAS],
  ["fechaHasta=22/12/2026", FECHAS],
  ["fechaHasta=0000-01-01", FECHAS],
  ["fechaDesde=2026-12-22T10:00:00", FECHAS],
  ["fechaDesde=2026-12-01&fechaDesde=2026-12-02", FECHAS],
])(
  "[CON-015/rango-de-fechas-incorrecto] rechaza «%s» con el aviso del Access",
  async (consulta, error) => {
    const res = await pedir(`?${consulta}`);
    expect([res.statusCode, res.json()]).toEqual([400, { error }]);
  },
);

it("[CON-015/filtro-resultado] aprobadas o rechazadas", async () => {
  expect(await ids("?resultado=APROBADA")).toEqual([2, 1]);
  expect(await ids("?resultado=RECHAZADA")).toEqual([3]);
});

it("[CON-015/filtro-vinculacion] vinculada es tener número de solicitud, aunque esta ya no exista", async () => {
  await insertar(10, "2026-12-28", { solicitud: 9999 });
  expect(await ids("?vinculacion=VINCULADA")).toEqual([10, 1]);
  expect(await ids("?vinculacion=PENDIENTE")).toEqual([3, 2]);
});

it("[CON-015/filtro-responsable-calidad] es el del expediente", async () => {
  await insertar(10, "2026-12-28", { expediente: 999 });
  expect(await ids("?responsableCalidad=900002")).toEqual([3, 1]);
  expect(await ids("?responsableCalidad=900004")).toEqual([2]);
});

it("combina todos los filtros, pagina e informa del total", async () => {
  await insertar(10, "2026-12-20", { solicitud: 1001 });
  const fechas = "fechaDesde=2026-12-19&fechaHasta=2026-12-26";
  const filtros = `expediente=412&subsuministrador=3&responsableCalidad=900002&${fechas}`;
  const consulta = `?${filtros}&resultado=APROBADA&vinculacion=VINCULADA`;
  expect(await ids(consulta)).toEqual([10, 1]);
  const pagina = await listar(`${consulta}&porPagina=1&pagina=2`);
  expect([pagina.filas.map((f) => f.id), pagina.total]).toEqual([[1], 2]);
});

it("al ver como un Técnico, la consulta se atiende y queda anotada con las dos personas", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const pase = firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", suplantacion });
  expect(await ids("", pase)).toEqual([3, 2, 1]);
  const { rows } = await sql`SELECT actor_id, sujeto_id, modo, ruta
    FROM condor.auditoria`.execute(bd.db);
  expect(rows).toEqual([
    { actor_id: 900001, sujeto_id: 900003, modo: "ver", ruta: "/api/peticiones" },
  ]);
});

it.each([
  ["subsuministrador=0", "subsuministrador"],
  ["expediente=1e3", "expediente"],
  ["responsableCalidad=x", "responsableCalidad"],
  ["resultado=aprobada", "resultado"],
  ["vinculacion=OTRA", "vinculacion"],
  ["otro=1", "otro"],
  ["porPagina=101", "porPagina"],
  ["fechaDesde=x&pagina=0", "fechaDesde, pagina"],
])("rechaza «%s» con 400 y dice qué parámetro no es válido", async (consulta, parametro) => {
  const res = await pedir(`?${consulta}`);
  const error = `Parámetros no válidos: ${parametro}. Revíselos y vuelva a intentarlo.`;
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

it("responde 401 sin pase, 403 sin acceso a Condor y 503 sin base de datos", async () => {
  const sinBd = await buildApp(config(), { logger });
  const error = "Ahora no se pueden consultar las peticiones porque no hay base de datos.";
  expect((await app.inject({ url: "/api/peticiones" })).statusCode).toBe(401);
  expect((await pedir("", firmarPase(claves, {}))).statusCode).toBe(403);
  const res = await pedir("", admin(), sinBd);
  await sinBd.close();
  expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});
