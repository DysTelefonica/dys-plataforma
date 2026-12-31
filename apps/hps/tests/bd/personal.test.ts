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
  await insertar("hpst_legacy.tbhpsgrado", [
    { tipohps: "Nacional", grado: "Secreto" },
    { tipohps: "OTAN", grado: "Confidencial" },
  ]);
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
  ...["Sin Orden de Renovación", "No Posee", "Pendiente de Renovación", "Irregular"],
];
const ACTIVA = { fc: "2028-01-01", fk: "2030-12-12" };
const AYER = "2030-03-10 23:59:00";
const FS = "2029-01-01";
const FS_PREVIA = "2027-01-01";
const APUNTO = "A punto de Caducar con Renovación";
const CADUCADA = "Caducada con Renovación";

/** Case, scopes, matching state filters, visible Nacional state, irregular reason, person fields. */
const CASOS: [string, Ambitos, string[], string | null, string | null, Fila?][] = [
  ["día siguiente al límite", { Nacional: ACTIVA }, ["Activo"], "Activo sin Solicitud", null],
  [
    "activa con solicitud",
    { Nacional: { ...ACTIVA, fs: FS } },
    ["Activo", "Solicitada", "Pendiente de Renovación"],
    "Activo con Solicitud",
    null,
  ],
  [
    "último día de los nueve meses, con hora",
    { Nacional: { ...ACTIVA, fk: "2030-12-11 18:00:00" } },
    ["Activo", "A punto de Caducar"],
    `${APUNTO}<>No Sin Solicitud`,
    null,
  ],
  [
    "caduca hoy, con solicitud",
    { Nacional: { ...ACTIVA, fk: "2030-03-11", fs: FS } },
    ["Activo", "A punto de Caducar", "Solicitada", "Pendiente de Renovación"],
    `${APUNTO}<>No Con Solicitud`,
    null,
  ],
  [
    "caduca hoy con renovación No: aún no es baja",
    { Nacional: { ...ACTIVA, fk: "2030-03-11", ren: "NO" } },
    ["Activo", "A punto de Caducar"],
    `${APUNTO} No`,
    null,
  ],
  [
    "caducó ayer",
    { Nacional: { ...ACTIVA, fk: AYER } },
    ["Caducada"],
    `${CADUCADA}<>No Sin Solicitud`,
    null,
  ],
  [
    "caducó ayer, con solicitud",
    { Nacional: { ...ACTIVA, fk: AYER, fs: FS } },
    ["Caducada", "Solicitada", "Pendiente de Renovación"],
    `${CADUCADA}<>No Con Solicitud`,
    null,
  ],
  ["solo solicitud", { Nacional: { fs: FS } }, ["Solicitada"], "Solicitud Nueva", null],
  ["renovación No sin fechas", { Nacional: { ren: "No" } }, [], `${CADUCADA} No`, null],
  [
    "renovación Sí sin fechas",
    { Nacional: { ren: "sí" } },
    ["Sin Orden de Renovación"],
    "Pendiente de Renovación",
    null,
  ],
  [
    "baja de la persona",
    { Nacional: { ...ACTIVA, fs: FS_PREVIA, ren: "Sí" } },
    ["Sin Orden de Renovación"],
    null,
    null,
    { f_baja: "2030-01-01" },
  ],
  ["baja de otra HPS", { Nacional: ACTIVA, ESA: { fb: "2030-01-01" } }, ["Baja"], null, null],
  [
    "otra HPS caducada sin renovar",
    { Nacional: ACTIVA, ESA: { fk: AYER, ren: "No" } },
    [],
    null,
    null,
  ],
  [
    "motivo 1 antes que 5 y 6",
    { Nacional: { ...ACTIVA, fs: FS_PREVIA, ren: "No", grado: null } },
    ["Activo", "Solicitada", "Irregular"],
    "Activo con Solicitud",
    "HPS Solicitada con Renovación No",
  ],
  [
    "motivo 1 antes que 2",
    { Nacional: { fc: ACTIVA.fc, fs: FS, ren: "No" } },
    ["Solicitada", "Irregular"],
    `${CADUCADA} No`,
    "HPS Solicitada con Renovación No",
  ],
  [
    "motivo 2 antes que 7",
    { Nacional: { fc: ACTIVA.fc, fs: FS, grado: null } },
    ["Solicitada", "Irregular"],
    "Solicitud Nueva",
    "HPS Con Fecha de Concesión y no de Caducidad",
  ],
  [
    "motivo 3 antes que 7, sin exigir concesión para estar a punto de caducar",
    { Nacional: { fk: "2030-06-01", fs: FS, grado: null } },
    ["A punto de Caducar", "Solicitada", "Pendiente de Renovación", "Irregular"],
    `${APUNTO}<>No Con Solicitud`,
    "HPS Con Fecha de Caducidad y no de Concesión",
  ],
  [
    "motivo 4 antes que 5 y 6",
    { Nacional: { fc: "2031-06-01", fk: "2031-01-01", fs: FS, grado: "" } },
    ["Activo", "Solicitada", "Pendiente de Renovación", "Irregular"],
    "Activo con Solicitud",
    "HPS Con Fecha de Caducidad anterior a la de Concesión",
  ],
  [
    "motivo 5 antes que 6 y 7: el grado solo existe en otro ámbito",
    { Nacional: { ...ACTIVA, fs: FS_PREVIA, grado: "Confidencial" } },
    ["Activo", "Solicitada", "Pendiente de Renovación", "Irregular"],
    "Activo con Solicitud",
    "HPS Con Fecha de Concesión y de Caducidad sin Grado reconocido",
  ],
  [
    "motivo 6, grado en mayúsculas",
    { Nacional: { ...ACTIVA, fs: FS_PREVIA, grado: "SECRETO" } },
    ["Activo", "Solicitada", "Pendiente de Renovación", "Irregular"],
    "Activo con Solicitud",
    "HPS Activo con Fecha de solicitud anterior a la de concesión",
  ],
  [
    "motivo 7",
    { Nacional: { fs: FS, grado: "" } },
    ["Solicitada", "Irregular"],
    "Solicitud Nueva",
    "HPS Con Fecha de Solicitud sin Grado reconocido",
  ],
];

it("calcula filtros de estado, estado visible y motivo irregular de cada caso", async () => {
  // Rows without dates in OTAN and UE match no state filter, not even «No Posee».
  for (const [i, [, ambitos, , , , campos]] of CASOS.entries())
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
    CASOS.map(([caso, , estados, estado, motivoIrregular]) => [
      caso,
      ESTADOS.filter((e) => estados.includes(e)),
      { estado, motivoIrregular },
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
      ...{ referenciabaja: "REF-1", f_curso: "2029-01-01" },
    },
  );
  await persona(2, {}, { idexpediente: 999, idempresausuario: 999, idempresahps: 999 });
  const vacio = { estado: null, motivoIrregular: null };
  expect(await consultar()).toEqual([
    {
      ...{ id: 1, dni: "DNI-1", usuario: "Persona Prueba01 Uno", expediente: "COD-201" },
      ...{ empresaUsuario: "Empresa Prueba 10", empresaTramitadora: "Empresa Prueba 11" },
      hps: {
        nacional: { estado: "Activo sin Solicitud", motivoIrregular: null },
        otan: {
          estado: "Pendiente de Renovación",
          motivoIrregular: "HPS Con Fecha de Concesión y no de Caducidad",
        },
        ue: {
          estado: "Solicitud Nueva",
          motivoIrregular: "HPS Con Fecha de Solicitud sin Grado reconocido",
        },
        esa: vacio,
      },
      ...{ requiereCurso: false, semaforoVerde: true, referenciaBaja: "REF-1" },
    },
    {
      ...{ id: 2, dni: "DNI-2", usuario: "Persona Prueba02", expediente: null },
      ...{ empresaUsuario: null, empresaTramitadora: null },
      hps: { nacional: vacio, otan: vacio, ue: vacio, esa: vacio },
      ...{ requiereCurso: false, semaforoVerde: false, referenciaBaja: null },
    },
  ]);
});

it("requiere curso con alguna concesión sin fecha de curso; verde si además hay ámbito activo", async () => {
  const curso = { f_curso: "2029-01-01" };
  await persona(1, { ESA: ACTIVA }, curso);
  await persona(2, { ESA: ACTIVA });
  await persona(3, { ESA: { ...ACTIVA, fk: AYER } }, curso);
  await persona(4, { ESA: { fs: FS } });
  await persona(5, { ESA: ACTIVA }, { ...curso, f_baja: "2030-01-01" });
  const filas = await consultar();
  expect(filas.map((f) => [f.id, f.requiereCurso, f.semaforoVerde])).toEqual([
    [1, false, true],
    [2, true, false],
    [3, false, false],
    [4, false, false],
    [5, false, false],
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
