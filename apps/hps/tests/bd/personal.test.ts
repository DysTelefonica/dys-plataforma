import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createDb, type Database } from "../../src/server/db.js";
import { consultaPersonal } from "../../src/server/personal.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
/** Already 2030-03-11 in Madrid, so the nine-month limit is 2030-12-11. */
const HOY = new Date("2030-03-10T23:30:00Z");

type Fila = Record<string, unknown>;
type Hps = { fc?: string; fk?: string; fs?: string; fb?: string; ren?: string } & {
  grado?: string | null;
  esp?: string;
};
type Ambitos = Partial<Record<"Nacional" | "OTAN" | "UE" | "ESA", Hps>>;

let bd: BdTemporal;
let datos: Kysely<Record<string, Fila>>;
let db: Kysely<Database>;
beforeAll(async () => {
  bd = await crearBd(true);
  datos = bd.db as unknown as typeof datos;
  db = createDb<Database>(bd.url, logger);
  await insertar("expedientes_legacy.tbexpedientes", [{ idexpediente: 201, codexp: "COD-201" }]);
  await insertar("expedientes_legacy.tbsuministradores", [
    { idsuministrador: 10, nombre: "Empresa Prueba 10", cif: "P10" },
    { idsuministrador: 11, nombre: "Empresa Prueba 11", cif: "P11" },
  ]);
});
beforeEach(async () => {
  await datos.deleteFrom("hpst_legacy.tbusuarios").execute();
});
afterAll(async () => {
  await db.destroy();
  await bd.cerrar();
});

const insertar = (tabla: string, filas: Fila[]) => datos.insertInto(tabla).values(filas).execute();

async function persona(id: number, ambitos: Ambitos = {}, campos: Fila = {}) {
  const base = { nombre: "Persona", apellido_1: `Prueba${String(id).padStart(2, "0")}` };
  await insertar("hpst_legacy.tbusuarios", [{ id, dni: `DNI-${id}`, ...base, ...campos }]);
  for (const [tipohps, h] of Object.entries(ambitos))
    await insertar("hpst_legacy.tbhps", [
      {
        ...{ idusuario: id, tipohps, f_concesion: h.fc, f_caducidad: h.fk, f_solicitud: h.fs },
        ...{ f_baja: h.fb, renovacion: h.ren, especialidad: h.esp },
        grado: h.grado === undefined ? "Secreto" : h.grado,
      },
    ]);
}

const consultar = (params: Record<string, string> = {}) => consultaPersonal(db, params, HOY);
const ids = async (params: Record<string, string>) => (await consultar(params)).map((f) => f.id);

const ESTADOS = [
  ...["Activo", "A punto de Caducar", "Caducada", "Solicitada", "Baja"],
  ...["Sin Orden de Renovación", "No Posee", "Pendiente de Renovación"],
];
const ACTIVA = { fc: "2028-01-01", fk: "2030-12-12" };
const AYER = "2030-03-10 23:59:00";
const FS = "2029-01-01";
const APUNTO = "A punto de Caducar con Renovación";
const CADUCADA = "Caducada con Renovación";

/** Case, scopes, matching state filters, visible Nacional state, person fields. */
const CASOS: [string, Ambitos, string[], string | null, Fila?][] = [
  ["día siguiente al límite", { Nacional: ACTIVA }, ["Activo"], "Activo sin Solicitud"],
  [
    "activa con solicitud",
    { Nacional: { ...ACTIVA, fs: FS } },
    ["Activo", "Solicitada", "Pendiente de Renovación"],
    "Activo con Solicitud",
  ],
  [
    "último día de los nueve meses, con hora",
    { Nacional: { ...ACTIVA, fk: "2030-12-11 18:00:00" } },
    ["Activo", "A punto de Caducar"],
    `${APUNTO}<>No Sin Solicitud`,
  ],
  [
    "caduca hoy, con solicitud",
    { Nacional: { ...ACTIVA, fk: "2030-03-11", fs: FS } },
    ["Activo", "A punto de Caducar", "Solicitada", "Pendiente de Renovación"],
    `${APUNTO}<>No Con Solicitud`,
  ],
  [
    "caduca hoy con renovación No: aún no es baja",
    { Nacional: { ...ACTIVA, fk: "2030-03-11", ren: "NO" } },
    ["Activo", "A punto de Caducar"],
    `${APUNTO} No`,
  ],
  [
    "caducó ayer",
    { Nacional: { ...ACTIVA, fk: AYER } },
    ["Caducada"],
    `${CADUCADA}<>No Sin Solicitud`,
  ],
  [
    "caducó ayer, con solicitud",
    { Nacional: { ...ACTIVA, fk: AYER, fs: FS } },
    ["Caducada", "Solicitada", "Pendiente de Renovación"],
    `${CADUCADA}<>No Con Solicitud`,
  ],
  ["solo solicitud", { Nacional: { fs: FS } }, ["Solicitada"], "Solicitud Nueva"],
  ["renovación No sin fechas", { Nacional: { ren: "No" } }, [], `${CADUCADA} No`],
  [
    "renovación Sí sin fechas",
    { Nacional: { ren: "sí" } },
    ["Sin Orden de Renovación"],
    "Pendiente de Renovación",
  ],
  [
    "baja de la persona",
    { Nacional: { ...ACTIVA, fs: FS, ren: "Sí" } },
    ["Sin Orden de Renovación"],
    null,
    { f_baja: "2030-01-01" },
  ],
  ["baja de otra HPS", { Nacional: ACTIVA, ESA: { fb: "2030-01-01" } }, ["Baja"], null],
  ["otra HPS caducada sin renovar", { Nacional: ACTIVA, ESA: { fk: AYER, ren: "No" } }, [], null],
];

it("calcula filtros de estado y estado visible de cada caso", async () => {
  // Rows without dates in OTAN and UE match no state filter, not even «No Posee».
  for (const [i, [, ambitos, , , campos]] of CASOS.entries())
    await persona(i + 1, { OTAN: {}, UE: {}, ...ambitos }, campos);
  const porEstado = new Map<string, number[]>();
  for (const estado of ESTADOS) porEstado.set(estado, await ids({ estado }));
  const filas = new Map((await consultar()).map((f) => [f.id, f]));
  expect(
    CASOS.map(([caso], i) => [
      caso,
      ESTADOS.filter((e) => porEstado.get(e)?.includes(i + 1)),
      filas.get(i + 1)?.hps.nacional,
    ]),
  ).toEqual(
    CASOS.map(([caso, , estados, estado]) => [
      caso,
      ESTADOS.filter((e) => estados.includes(e)),
      { estado },
    ]),
  );
});

it("No Posee exige que falte Nacional, OTAN o UE; ESA y las bajas no cuentan", async () => {
  await persona(1, { Nacional: {}, OTAN: {}, UE: {} });
  await persona(2, { Nacional: {}, OTAN: {}, ESA: {} });
  await persona(3, {}, { f_baja: "2030-01-01" });
  expect(await ids({ estado: "no posee" })).toEqual([2, 3]);
});

it("devuelve cada columna del listado y tolera empresas y expedientes que no existen", async () => {
  await persona(
    1,
    { Nacional: ACTIVA, OTAN: { fc: "2028-01-01", grado: "Confidencial" }, UE: { fs: FS } },
    {
      ...{ apellido_2: "Uno", idexpediente: 201, idempresausuario: 10, idempresahps: 11 },
      referenciabaja: "REF-1",
    },
  );
  await persona(2, {}, { idexpediente: 999, idempresausuario: 999, idempresahps: 999 });
  const vacio = { estado: null };
  expect(await consultar()).toEqual([
    {
      ...{ id: 1, dni: "DNI-1", usuario: "Persona Prueba01 Uno", expediente: "COD-201" },
      ...{ empresaUsuario: "Empresa Prueba 10", empresaTramitadora: "Empresa Prueba 11" },
      hps: {
        nacional: { estado: "Activo sin Solicitud" },
        otan: {
          estado: "Pendiente de Renovación",
        },
        ue: {
          estado: "Solicitud Nueva",
        },
        esa: vacio,
      },
      referenciaBaja: "REF-1",
    },
    {
      ...{ id: 2, dni: "DNI-2", usuario: "Persona Prueba02", expediente: null },
      ...{ empresaUsuario: null, empresaTramitadora: null },
      hps: { nacional: vacio, otan: vacio, ue: vacio, esa: vacio },
      referenciaBaja: null,
    },
  ]);
});

it("ordena por apellidos, nombre e ID", async () => {
  const orden = { 5: "B A A", 4: "A B A", 3: "A A B", 2: "A A A", 1: "A A A" };
  for (const [id, clave] of Object.entries(orden)) {
    const [apellido_1, apellido_2, nombre] = clave.split(" ");
    await persona(Number(id), {}, { apellido_1, apellido_2, nombre });
  }
  expect(await ids({})).toEqual([1, 2, 3, 4, 5]);
});
