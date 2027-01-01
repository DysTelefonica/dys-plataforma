import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { FichaExpediente, RespuestaExpedientes } from "../../src/shared/expedientes.js";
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

const pedir = async (consulta: string, pase = admin(), servidor = app) =>
  servidor.inject({
    url: `/api/expedientes${consulta}`,
    headers: { [CABECERA_PASE]: await pase },
  });

async function listar(consulta: string): Promise<RespuestaExpedientes> {
  const res = await pedir(consulta);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const ids = async (consulta: string) => (await listar(consulta)).filas.map((f) => f.id);

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);
const insertarResponsables = (filas: string) =>
  ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientesresponsables
    (idexpediente, idusuario, esjefeproyecto) VALUES ${filas}`);

it("[CON-019/solo-expedientes-con-pecal] lista los que tienen «Sí», en mayúsculas o minúsculas y con tilde, como el Access", async () => {
  // The seed has 210 with «No».
  expect(await ids("")).toEqual([412, 398, 305]);
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal)
    VALUES (501, 'SÍ'), (502, 'sí'), (503, 'Si'), (504, ''), (505, NULL)`);
  expect(await ids("")).toEqual([502, 501, 412, 398, 305]);
});

it("[CON-019/mas-recientes-primero] ordena por número de expediente descendente, pagina e informa del total", async () => {
  const { filas, total } = await listar("?porPagina=2&pagina=2");
  expect([filas.map((f) => f.id), total]).toEqual([[305], 3]);
});

it("devuelve los datos de las columnas del Access tal como están guardados, y nulo lo que falta", async () => {
  await ejecutarSql("INSERT INTO expedientes_legacy.tbexpedientes (pecal) VALUES ('Sí')");
  const { filas } = await listar("");
  expect(filas.slice(0, 2)).toEqual([
    {
      id: 413,
      codigo: null,
      nemotecnico: null,
      fechaInicio: null,
      fechaFin: null,
      responsableTecnico: null,
      rac: null,
    },
    {
      id: 412,
      codigo: "EXP-2026-0412",
      nemotecnico: "NEMO-PRUEBA-412",
      fechaInicio: "2026-01-15T00:00:00",
      fechaFin: "2027-12-31T00:00:00",
      responsableTecnico: "Persona Prueba03",
      rac: "RAC-PRUEBA-A",
    },
  ]);
});

it("[CON-019/texto-en-nemotecnico-o-codigo] busca todas las palabras en los dos campos, sin tildes ni mayúsculas", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = 'Órbita'
    WHERE idexpediente = 305`);
  const buscar = (q: string) => ids(`?q=${encodeURIComponent(q)}`);
  expect(await buscar("prueba-398")).toEqual([398]);
  expect(await buscar("exp-2026-0412")).toEqual([412]);
  expect(await buscar("0305 orbita")).toEqual([305]);
  // Only in the title.
  expect(await buscar("conectores")).toEqual([]);
});

it("[CON-019/filtro-responsable-calidad] solo los de ese responsable de calidad", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = 900004
    WHERE idexpediente = 398`);
  expect(await ids("?responsableCalidad=900004")).toEqual([398]);
  expect(await ids("?responsableCalidad=900002")).toEqual([412, 305]);
});

it("[CON-019/filtro-jefe-de-proyecto] vale cualquier jefe de proyecto, pero no otro responsable, y se muestra el de menor número", async () => {
  await insertarResponsables("(412, 900004, 'SÍ'), (398, 900004, 'No'), (398, 900001, NULL)");
  const { filas } = await listar("?jefeProyecto=900004");
  expect(filas.map((f) => [f.id, f.responsableTecnico])).toEqual([
    [412, "Persona Prueba03"],
    [305, "Persona Prueba04"],
  ]);
  expect(await ids("?jefeProyecto=900001")).toEqual([]);
});

it("[CON-019/rac-asignado] muestra el RAC de menor número que exista, o nulo", async () => {
  // RAC 1 has no row in the catalog; no foreign key forbids it.
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
    VALUES (398, 1), (398, 12)`);
  await ejecutarSql("INSERT INTO expedientes_legacy.tbracs (idrac, rac) VALUES (12, 'RAC-0')");
  const { filas } = await listar("");
  expect(filas.map((f) => [f.id, f.rac])).toEqual([
    [412, "RAC-PRUEBA-A"],
    [398, "RAC-PRUEBA-B"],
    [305, null],
  ]);
});

it("combina todos los filtros y cuenta solo lo filtrado", async () => {
  const filtros = "responsableCalidad=900002&jefeProyecto=900003";
  expect(await ids(`?${filtros}`)).toEqual([412, 398]);
  const { filas, total } = await listar(`?${filtros}&q=0398`);
  expect([filas.map((f) => f.id), total]).toEqual([[398], 1]);
});

it("[CON-019/consulta-solo-administrador] la niega a Calidad y al Técnico, también a un administrador que ve como Técnico, y lo anota", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  const error = "La consulta de expedientes solo está disponible para el perfil Administrador.";
  for (const pase of [calidad(), tecnico(), tecnico({ suplantacion })]) {
    const res = await pedir("", pase);
    expect([res.statusCode, res.json()]).toEqual([403, { error }]);
  }
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria`.execute(bd.db);
  expect(rows).toEqual([{ actor_id: 900001, sujeto_id: 900003, ruta: "/api/expedientes" }]);
});

it.each([
  ["q=%00", "q"],
  ["responsableCalidad=x", "responsableCalidad"],
  ["jefeProyecto=0", "jefeProyecto"],
  ["pagina=0&otro=1", "pagina, otro"],
])("rechaza «%s» con 400 y dice qué parámetro no es válido", async (consulta, parametro) => {
  const res = await pedir(`?${consulta}`);
  const error = `Parámetros no válidos: ${parametro}. Revíselos y vuelva a intentarlo.`;
  expect([res.statusCode, res.json()]).toEqual([400, { error }]);
});

it("responde 401 sin pase, 403 sin acceso a Condor y 503 sin base de datos", async () => {
  expect((await app.inject({ url: "/api/expedientes" })).statusCode).toBe(401);
  expect((await pedir("", firmarPase(claves, {}))).statusCode).toBe(403);
  const sinBd = await buildApp(config(), { logger });
  const res = await pedir("", admin(), sinBd);
  await sinBd.close();
  const error = "Ahora no se pueden consultar los expedientes porque no hay base de datos.";
  expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});

const pedirFicha = (id: number | string, pase = admin(), servidor = app) =>
  pedir(`/${id}`, pase, servidor);

async function ficha(id: number, pase = admin()): Promise<FichaExpediente> {
  const res = await pedirFicha(id, pase);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const NO_ENCONTRADO = { error: "No se ha encontrado el expediente." };

it("[CON-019/ficha-del-expediente] da los datos de la ficha del Access, y ninguno más", async () => {
  await ejecutarSql(`UPDATE expedientes_legacy.tbexpedientes SET codexplargo = 'EXP-LARGO-0412',
    codigoactividad = 'ACT-PRUEBA-1', fechafingarantia = '2029-12-31 10:30:00'
    WHERE idexpediente = 412`);
  expect(await ficha(412)).toEqual({
    id: 412,
    titulo: "Suministro de conectores de alimentación (datos inventados)",
    nemotecnico: "NEMO-PRUEBA-412",
    codigo: "EXP-2026-0412",
    codigoLargo: "EXP-LARGO-0412",
    codigoActividad: "ACT-PRUEBA-1",
    contratistas: ["SUM-A"],
    subcontratistas: ["SUB-C"],
    responsableCalidad: "Persona Prueba02",
    responsableTecnico: "Persona Prueba03",
    rac: "RAC-PRUEBA-A",
    fechaInicio: "2026-01-15T00:00:00",
    fechaFin: "2027-12-31T00:00:00",
    fechaFinGarantia: "2029-12-31T10:30:00",
  });
});

it("[CON-019/ficha-del-expediente] Administración y Calidad abren los que tienen PECAL o petición; el Técnico, solo con petición; lo demás responde como si no existiera", async () => {
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal)
    VALUES (501, 'No'), (502, NULL)`);
  // PECAL and petition, only PECAL, only petition, neither (two) and missing.
  const ids = [412, 398, 210, 501, 502, 999];
  for (const [pase, abiertos] of [
    [admin, [412, 398, 210]],
    [calidad, [412, 398, 210]],
    [tecnico, [412, 210]],
  ] as const) {
    const cuerpos = new Set<string>();
    const vistos: number[] = [];
    for (const id of ids) {
      const res = await pedirFicha(id, pase());
      if (res.statusCode === 200) vistos.push(res.json().id);
      else cuerpos.add(`${res.statusCode} ${res.body}`);
    }
    expect(vistos).toEqual(abiertos);
    expect([...cuerpos]).toEqual([`404 ${JSON.stringify(NO_ENCONTRADO)}`]);
  }
});

it("[CON-019/ficha-del-expediente] vale «Sí» con cualquier mayúscula, pero no «Si», y cualquier petición, vinculada o no", async () => {
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal)
    VALUES (501, 'SÍ'), (502, 'sí'), (503, 'Si'), (504, 'No'), (505, 'No')`);
  await ejecutarSql(`INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente,
    idsuministrador, tipopeticion, resultadoevaluacion, idsolicitud, fechacreacion, usuariocreacion)
    VALUES (10, 504, 3, 'PCSUB', 'RECHAZADA', NULL, '2026-12-01', 'Persona Prueba09'),
      (11, 505, 3, 'PCSUB', 'APROBADA', 1003, '2026-12-01', 'Persona Prueba09')`);
  const estados = async (pase: () => Promise<string>) => {
    const ids = [501, 502, 503, 504, 505];
    return Promise.all(ids.map(async (id) => (await pedirFicha(id, pase())).statusCode));
  };
  expect(await estados(admin)).toEqual([200, 200, 404, 200, 200]);
  expect(await estados(tecnico)).toEqual([404, 404, 404, 200, 200]);
});

it("[CON-019/ficha-del-expediente] uno que no se puede abrir lleva las mismas cabeceras que uno que no existe", async () => {
  const cabeceras = async (id: number) => {
    const { date, "x-correlation-id": _, ...resto } = (await pedirFicha(id, tecnico())).headers;
    return resto;
  };
  expect(await cabeceras(398)).toEqual(await cabeceras(999));
});

it("[CON-019/ficha-del-expediente] al ver como un Técnico, cuenta el perfil de esa persona, y queda anotado", async () => {
  const suplantacion = {
    actor_id_lanzadera: "900001",
    actor_nombre: "Persona Prueba01",
    modo: "ver",
  };
  expect((await pedirFicha(398, tecnico({ suplantacion }))).json()).toEqual(NO_ENCONTRADO);
  expect((await pedirFicha(210, tecnico({ suplantacion }))).statusCode).toBe(200);
  const { rows } = await sql`SELECT actor_id, sujeto_id, ruta FROM condor.auditoria
    ORDER BY ruta`.execute(bd.db);
  expect(rows).toEqual(
    [210, 398].map((id) => ({
      actor_id: 900001,
      sujeto_id: 900003,
      ruta: `/api/expedientes/${id}`,
    })),
  );
});

it("[CON-019/ficha-del-expediente] con varios, da el jefe de proyecto y el RAC de menor número, y todos los suministradores", async () => {
  await insertarResponsables("(398, 900001, 'SÍ'), (398, 900004, 'Sí'), (412, 900001, 'No')");
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
    VALUES (398, 1), (398, 3)`);
  // The same company can have both roles; without nemotécnico, its name is shown.
  await ejecutarSql(`INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpediente, idsuministrador, contratistaprincipal, subcontratista)
    VALUES (398, 1, 'SÍ', 'Sí'), (398, 3, 'No', 'Sí'), (398, 4, NULL, 'No')`);
  await ejecutarSql(`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = ''
    WHERE idsuministrador = 3`);
  expect(await ficha(398)).toMatchObject({
    responsableTecnico: "Persona Prueba01",
    rac: "RAC-PRUEBA-A",
    contratistas: ["SUM-B", "SUM-A"],
    subcontratistas: ["SUM-A", "Subcontratista Prueba C"],
  });
  expect((await ficha(412)).responsableTecnico).toBe("Persona Prueba03");
});

it("[CON-019/ficha-del-expediente] lo que falta va nulo o como lista vacía, y los textos, sin tocar", async () => {
  const titulo = "<b>Título</b> & «prueba»; ";
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal, titulo, codexplargo)
    VALUES (501, 'Sí', NULL, NULL), (502, 'Sí', ${titulo}, '')`.execute(bd.db);
  const vacia = {
    id: 501,
    titulo: null,
    nemotecnico: null,
    codigo: null,
    codigoLargo: null,
    codigoActividad: null,
    contratistas: [],
    subcontratistas: [],
    responsableCalidad: null,
    responsableTecnico: null,
    rac: null,
    fechaInicio: null,
    fechaFin: null,
    fechaFinGarantia: null,
  };
  expect(await ficha(501)).toEqual(vacia);
  expect(await ficha(502)).toEqual({ ...vacia, id: 502, titulo, codigoLargo: "" });
});

it.each(["0", "-1", "1e3", "abc", "2147483648", "%00", "412%20"])(
  "rechaza el número de expediente «%s» con 400",
  async (id) => {
    const res = await pedirFicha(id);
    const error = "El número de expediente no es válido.";
    expect([res.statusCode, res.json()]).toEqual([400, { error }]);
  },
);

it("la ficha responde 401 sin pase, 403 sin acceso a Condor y 503 sin base de datos", async () => {
  expect((await app.inject({ url: "/api/expedientes/412" })).statusCode).toBe(401);
  expect((await pedirFicha(412, firmarPase(claves, {}))).statusCode).toBe(403);
  const sinBd = await buildApp(config(), { logger });
  const res = await pedirFicha(412, admin(), sinBd);
  await sinBd.close();
  const error = "Ahora no se pueden consultar los expedientes porque no hay base de datos.";
  expect([res.statusCode, res.json()]).toEqual([503, { error }]);
});
