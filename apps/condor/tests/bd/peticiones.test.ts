import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { FichaPeticion, RespuestaPeticiones } from "../../src/shared/peticiones.js";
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

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

it("[CON-015/filtros-solo-con-valores-en-uso] ofrece a cualquier perfil los que tienen alguna petición, por orden de texto, y los responsables de Calidad activos", async () => {
  await insertar(10, "2026-12-28", { expediente: 398, suministrador: 998 });
  await insertar(11, "2026-12-28", { expediente: 999 });
  await insertar(12, "2026-12-28", { expediente: 305 });
  await insertar(13, "2026-12-28", { expediente: 0, suministrador: 0 });
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores
    SET nemotecnico = ' ', nombre = ' sub-b ' WHERE idsuministrador = 4`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes SET
    codexp = CASE WHEN idexpediente IN (210, 305) THEN ' ' ELSE codexp END,
    nemotecnico = CASE WHEN idexpediente IN (398, 305) THEN NULL ELSE nemotecnico END`);
  await ejecutarSql(`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = '2026-01-01'
    WHERE id = 900002`);
  for (const pase of [admin, calidad, tecnico]) {
    const res = await pedir("/opciones", pase());
    expect([res.statusCode, res.json()]).toEqual([
      200,
      {
        // Left out: 1 and 2, without petitions.
        subsuministradores: [
          { id: 4, nombre: "sub-b" },
          { id: 3, nombre: "SUB-C" },
          { id: 998, nombre: "Sub-suministrador 998" },
        ],
        expedientes: [
          { id: 398, nombre: "EXP-2026-0398" },
          { id: 412, nombre: "EXP-2026-0412 - NEMO-PRUEBA-412" },
          { id: 305, nombre: "Expediente 305" },
          { id: 999, nombre: "Expediente 999" },
          { id: 210, nombre: "NEMO-PRUEBA-210" },
        ],
        responsablesCalidad: [{ id: 900004, nombre: "Persona Prueba04" }],
      },
    ]);
  }
});

async function ficha(id: number, pase = admin()): Promise<FichaPeticion> {
  const res = await pedir(`/${id}`, pase);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

it("[CON-016/ficha-en-consulta] cualquier perfil, también un Técnico ajeno al expediente, lee solo lo que enseña el Access", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores SET consorciopropio = 'Sí'
    WHERE idsuministrador = 1`);
  for (const pase of [admin, calidad, tecnico]) {
    expect(await ficha(1, pase())).toEqual({
      id: 1,
      idExpediente: 412,
      codigoExpediente: "EXP-2026-0412",
      nemotecnico: "NEMO-PRUEBA-412",
      cadenaContratacion: [["SUM-A"]],
      idSubsuministrador: 3,
      subsuministrador: "SUB-C",
      tipo: "PCSUB",
      resultado: "APROBADA",
      documento: { id: 1, nombre: "peticion-1-original.pdf" },
      idSolicitud: 1003,
    });
    // Without document, solicitud or any company of the group in the expediente.
    expect(await ficha(2, pase())).toMatchObject({
      idExpediente: 210,
      documento: null,
      idSolicitud: null,
      cadenaContratacion: [],
    });
  }
});

it("[CON-016/abrir-documento] un documento guardado sin nombre no se ofrece, igual que no se descarga", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbpeticionessubadjuntos SET nombrearchivo = ''");
  expect((await ficha(1)).documento).toBeNull();
  const descarga = await pedir("/1/documento");
  const error = "La petición no tiene documento original registrado.";
  expect([descarga.statusCode, descarga.json()]).toEqual([404, { error }]);
});

it("[CON-016/ficha-en-consulta] la cadena llega de la raíz a cada empresa del grupo más alta de su rama", async () => {
  // Own companies: 2 and 4, the latter without nemotécnico: the Access shows its number, not its name.
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores SET consorciopropio = 'Sí'
    WHERE idsuministrador = 2`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores
    SET consorciopropio = 'SÍ', nemotecnico = ' ' WHERE idsuministrador = 4`);
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpedientesuministrador, idexpediente, idsuministrador, idpadre) VALUES
    (31, 412, 2, 1), (32, 412, 4, 31), (33, 412, 3, 31), (34, 412, 2, 1),
    (35, 412, 4, 777), (36, 412, 4, 37), (37, 412, 1, 38), (38, 412, 3, 37)`);
  // Not in it: 32, under an own company; 33, not own; 34, a repeated route. 37 and 38 are a cycle.
  const cadena = [["SUM-A", "SUM-B"], ["4"], ["SUB-C", "SUM-A", "4"]];
  expect((await ficha(1)).cadenaContratacion).toEqual(cadena);
});

it("[CON-016/ficha-en-consulta] se abre sin sub-suministrador, pero no sin expediente, como en el Access", async () => {
  await insertar(10, "2026-12-28", { suministrador: 998 });
  await insertar(11, "2026-12-28", { expediente: 999 });
  expect(await ficha(10)).toMatchObject({ idSubsuministrador: 998, subsuministrador: null });
  const respuestas = [await pedir("/11"), await pedir("/9999")];
  expect(respuestas.map((r) => [r.statusCode, r.json().error])).toEqual([
    [404, "No se ha encontrado el expediente de la petición."],
    [404, "No se ha encontrado la petición."],
  ]);
});

it.each(["0", "-1", "1e3", "abc", "2147483648"])("rechaza la petición «%s» con 400", async (id) => {
  const res = await pedir(`/${id}`);
  const error = "El número de petición no es válido.";
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

const RUTAS = ["", "/opciones", "/2"];

it("al ver como un Técnico, cada consulta se atiende y queda anotada con las dos personas", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const pase = firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003", suplantacion });
  for (const ruta of RUTAS) expect((await pedir(ruta, pase)).statusCode).toBe(200);
  const { rows } = await sql`SELECT actor_id, sujeto_id, modo, ruta
    FROM condor.auditoria ORDER BY id`.execute(bd.db);
  expect(rows).toEqual(
    RUTAS.map((ruta) => ({
      actor_id: 900001,
      sujeto_id: 900003,
      modo: "ver",
      ruta: `/api/peticiones${ruta}`,
    })),
  );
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
  for (const ruta of RUTAS) {
    expect((await app.inject({ url: `/api/peticiones${ruta}` })).statusCode).toBe(401);
    expect((await pedir(ruta, firmarPase(claves, {}))).statusCode).toBe(403);
    const res = await pedir(ruta, admin(), sinBd);
    expect([res.statusCode, res.json()]).toEqual([503, { error }]);
  }
  await sinBd.close();
});

it("[CON-015/filtro-resultado] encuentra el resultado aunque esté guardado con otras mayúsculas, como el Access", async () => {
  await insertar(10, "2026-12-28");
  await sql`UPDATE condor_legacy.tbpeticionessub SET resultadoevaluacion = 'Aprobada'
    WHERE idpeticionsub = 10`.execute(bd.db);
  const { filas } = await listar("?resultado=APROBADA");
  expect(filas.map((f) => [f.id, f.resultado])).toEqual([
    [10, "Aprobada"],
    [2, "APROBADA"],
    [1, "APROBADA"],
  ]);
});
