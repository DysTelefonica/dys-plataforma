import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { contarIndicadores, listarIndicador } from "../../src/server/indicadores.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
/** Already 2030-03-11 in Madrid: nine months end on 2030-12-11, fifteen days back is 2030-02-24. */
const HOY = new Date("2030-03-10T23:30:00Z");
const INDICADORES = [
  ...["pendientes-curso", "a-punto-de-caducar", "caducados", "en-solicitud"],
  ...["primera-convocatoria", "segunda-convocatoria", "correo-jefe-seguridad"],
];

type Fila = Record<string, unknown>;

let bd: BdTemporal;
let datos: Kysely<Record<string, Fila>>;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  datos = bd.db as unknown as typeof datos;
  db = createDb<Database>(bd.url, logger);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger, db });
});
beforeEach(async () => {
  await datos.deleteFrom("hpst_legacy.tbusuarios").execute();
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

const insertar = (tabla: string, filas: Fila[]) => datos.insertInto(tabla).values(filas).execute();

async function persona(id: number, campos: Fila = {}, habilitaciones: Record<string, Fila> = {}) {
  const base = { nombre: "Persona", apellido_1: `Prueba${String(id).padStart(2, "0")}` };
  await insertar("hpst_legacy.tbusuarios", [{ id, dni: `DNI-${id}`, ...base, ...campos }]);
  for (const [tipohps, h] of Object.entries(habilitaciones))
    await insertar("hpst_legacy.tbhps", [{ idusuario: id, tipohps, ...h }]);
}

const listar = (indicador: string) => listarIndicador(db, indicador, HOY);
const ids = async (indicador: string) => (await listar(indicador)).filas.map((f) => f.id);

const CURSO = { requiere_curso: "Sí" };
const [PENDIENTE, A_PUNTO, CADUCADO, SOLICITUD, PRIMERA, SEGUNDA, CORREO] = INDICADORES as [
  ...[string, string, string, string, string, string, string],
];

/** Case, person fields, habilitations and the indicators that must include the person. */
const CASOS: [string, Fila, Record<string, Fila>, string[]][] = [
  ["sin nada", {}, {}, []],
  ["caducó ayer a última hora", {}, { UE: { f_caducidad: "2030-03-10 23:59:59" } }, [CADUCADO]],
  ["caduca hoy", {}, { Nacional: { f_caducidad: "2030-03-11" } }, [A_PUNTO]],
  ["último día, con hora", {}, { OTAN: { f_caducidad: "2030-12-11 18:00:00" } }, [A_PUNTO]],
  ["día siguiente al límite", {}, { ESA: { f_caducidad: "2030-12-12" } }, []],
  [
    "habilitaciones de baja: solo cuenta la solicitud",
    {},
    {
      Nacional: { f_caducidad: "2030-03-10", f_baja: "2030-01-01" },
      OTAN: { f_caducidad: "2030-06-01", f_baja: "2030-01-01", f_solicitud: "2029-01-01" },
    },
    [SOLICITUD],
  ],
  [
    "persona de baja con dos habilitaciones en cada caso",
    { f_baja: "2030-01-01" },
    {
      Nacional: { f_caducidad: "2030-03-10", f_solicitud: "2029-01-01" },
      OTAN: { f_caducidad: "2030-03-09", f_solicitud: "2029-01-01" },
      UE: { f_caducidad: "2030-06-01" },
      ESA: { f_caducidad: "2030-07-01" },
    },
    [A_PUNTO, CADUCADO, SOLICITUD],
  ],
  ["requiere curso, en mayúsculas", { requiere_curso: "SÍ" }, {}, [PENDIENTE]],
  [
    "no requiere curso, con todas las fechas pasadas",
    {
      ...{ requiere_curso: "No", fechaprimeraconvocatoria: "2029-01-01" },
      ...{ fechasegundaconvocatoria: "2029-01-01", fechacorreonocurso: "2029-01-01" },
    },
    {},
    [],
  ],
  [
    "1ª convocatoria ayer",
    { ...CURSO, fechaprimeraconvocatoria: "2030-03-10 23:59:59" },
    {},
    [PENDIENTE, PRIMERA],
  ],
  ["1ª convocatoria hoy", { ...CURSO, fechaprimeraconvocatoria: "2030-03-11" }, {}, [PENDIENTE]],
  [
    "2ª convocatoria ayer",
    { ...CURSO, fechasegundaconvocatoria: "2030-03-10" },
    {},
    [PENDIENTE, SEGUNDA],
  ],
  ["2ª convocatoria hoy", { ...CURSO, fechasegundaconvocatoria: "2030-03-11" }, {}, [PENDIENTE]],
  [
    "correo hace dieciséis días, de baja",
    { ...CURSO, fechacorreonocurso: "2030-02-23 23:59:59", f_baja: "2030-01-01" },
    {},
    [PENDIENTE, CORREO],
  ],
  ["correo hace quince días", { ...CURSO, fechacorreonocurso: "2030-02-24" }, {}, [PENDIENTE]],
];

it("cada indicador incluye a quien cumple su regla, una vez, y el contador coincide", async () => {
  for (const [i, [, campos, habilitaciones]] of CASOS.entries())
    await persona(i + 1, campos, habilitaciones);
  const listas = new Map<string, number[]>();
  for (const indicador of INDICADORES) listas.set(indicador, await ids(indicador));
  expect(
    CASOS.map(([caso], i) => [
      caso,
      INDICADORES.filter((k) => listas.get(k)?.filter((id) => id === i + 1).length === 1),
    ]),
  ).toEqual(CASOS.map(([caso, , , esperados]) => [caso, esperados]));
  const contadores = await contarIndicadores(db, HOY);
  expect(contadores.map((c) => [c.indicador, c.total])).toEqual(
    INDICADORES.map((k) => [k, listas.get(k)?.length]),
  );
  expect(contadores.map((c) => c.total)).toEqual([7, 3, 2, 2, 1, 1, 1]);
});

it("sin personas, los siete contadores valen cero", async () => {
  expect((await contarIndicadores(db, HOY)).map((c) => c.total)).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it("ordena por apellidos, nombre e ID y devuelve nombre completo y correo con arroba", async () => {
  const correos = [" uno@ejemplo.invalid ", "sin correo", null, "", "cinco@ejemplo.invalid"];
  const nombres = ["A A A", "A A A", "A A B", "A B A", "B A A"];
  for (const [i, clave] of [...nombres.entries()].reverse()) {
    const [apellido_1, apellido_2, nombre] = clave.split(" ");
    const orden = { apellido_1, apellido_2, nombre, correo_e: correos[i] };
    await persona(i + 1, { ...CURSO, ...orden });
  }
  await persona(6, { ...CURSO, apellido_1: " Prueba06 ", apellido_2: null });
  const { titulo, columnas, filas } = await listar(PENDIENTE);
  expect(titulo).toBe("Pendientes de curso");
  expect(columnas.map((c) => c.id)).toEqual(["id", "nombre", "dni"]);
  // The space before «Prueba06» is ignored or sorted first depending on the database collation.
  expect(filas.filter((f) => f.id !== 6)).toEqual([
    { id: 1, nombre: "A A A", dni: "DNI-1", correo: "uno@ejemplo.invalid" },
    { id: 2, nombre: "A A A", dni: "DNI-2", correo: null },
    { id: 3, nombre: "B A A", dni: "DNI-3", correo: null },
    { id: 4, nombre: "A A B", dni: "DNI-4", correo: null },
    { id: 5, nombre: "A B A", dni: "DNI-5", correo: "cinco@ejemplo.invalid" },
  ]);
  expect(filas.find((f) => f.id === 6)?.nombre).toBe("Persona Prueba06");
});

const pedir = async (ruta: string, permisos?: Record<string, boolean>) => {
  const headers = permisos ? { [CABECERA_PASE]: await firmarPase(claves, permisos) } : {};
  const res = await app.inject({ url: `/api/indicadores${ruta}`, headers });
  return { estado: res.statusCode, cuerpo: res.json() };
};

it("Administrador y Calidad consultan igual; sin pase, 401; Técnico, 403", async () => {
  await persona(1, CURSO);
  await persona(2);
  const lista = `/${PENDIENTE}`;
  const contadores = await pedir("", { EsUsuarioAdministrador: true });
  expect(contadores.estado).toBe(200);
  expect(contadores.cuerpo.indicadores).toHaveLength(7);
  expect(contadores.cuerpo.indicadores[0]).toEqual({
    ...{ indicador: PENDIENTE, etiqueta: "Pendientes de curso", total: 1 },
  });
  const admin = await pedir(lista, { EsUsuarioAdministrador: true });
  expect(admin).toMatchObject({ estado: 200, cuerpo: { filas: [{ id: 1 }] } });
  for (const [ruta, esperado] of [
    ["", contadores],
    [lista, admin],
  ] as const) {
    expect(await pedir(ruta, { EsUsuarioCalidad: true })).toEqual(esperado);
    expect((await pedir(ruta)).estado).toBe(401);
    expect((await pedir(ruta, { EsUsuarioTecnico: true })).estado).toBe(403);
  }
});

it.each(["inexistente", "constructor"])("rechaza el indicador %s", async (indicador) => {
  expect(await pedir(`/${indicador}`, { EsUsuarioCalidad: true })).toMatchObject({
    estado: 400,
    cuerpo: { error: "Indicador no válido." },
  });
});

it("sin base de datos no se registran las rutas", async () => {
  const sinBd = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
  });
  const headers = { [CABECERA_PASE]: await firmarPase(claves) };
  for (const url of ["/api/indicadores", `/api/indicadores/${PENDIENTE}`])
    expect((await sinBd.inject({ url, headers })).statusCode).toBe(404);
  await sinBd.close();
});
