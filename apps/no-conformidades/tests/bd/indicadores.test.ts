import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, string | number | null>;
type Caso = {
  apertura: string | null;
  /** El fin real de su única tarea, prevista para el 15/02/2020; `null`, sin terminar. */
  cierre?: string | null;
  /** Con esa tarea: fecha, máximo de antes, máximo de después y si lo aumenta. */
  replanificaciones?: [fecha: string, antes: string, despues: string, aumento: boolean][];
  /** Las fechas de decisión de sus riesgos. */
  riesgos?: (string | null)[];
  otros?: Fila;
};

const AUMENTA = ["2020-02-15", "2020-03-01", true] as const;
/** Todas anteriores a las de la semilla. El periodo que se mira es el primer semestre de 2020. */
const CASOS: Record<string, Caso> = {
  "abierta el primer día": { apertura: "2020-01-01" },
  "abierta el último día, con hora": {
    apertura: "2020-06-30T10:30:00",
    otros: { descripcion: "=1+1", detectadopor: "Provedor", nemotecnico: "PRUEBA", idtipo: 1 },
  },
  "abierta el día siguiente": { apertura: "2020-07-01" },
  "abierta el día anterior, con hora": { apertura: "2019-12-31T23:59:59" },
  "sin fecha de apertura": { apertura: null },
  "borrada, con todo dentro": {
    apertura: "2020-03-01",
    cierre: null,
    replanificaciones: [["2020-03-10", ...AUMENTA]],
    riesgos: ["2020-03-10"],
    otros: { borrado: -1 },
  },
  "abierta antes y cerrada el primer día": { apertura: "2019-11-01", cierre: "2020-01-01" },
  "abierta antes y cerrada dentro": { apertura: "2019-11-01", cierre: "2020-03-10" },
  // El cierre guardado, que está atrasado, diría lo contrario en las dos.
  "cerrada el día anterior": { apertura: "2019-11-01", cierre: "2019-12-31" },
  "sin cerrar, con un cierre guardado": {
    apertura: "2019-11-01",
    cierre: null,
    otros: { fechacierre: "2019-12-01" },
  },
  "replanificada varias veces": {
    apertura: "2019-05-01",
    cierre: null,
    replanificaciones: [
      ["2019-12-31", "2020-01-10", "2020-01-20", true],
      ["2020-01-01", "2020-01-20", "2020-02-01", true],
      ["2020-03-01", "2020-02-01", "2020-02-01", false],
      ["2020-06-30T15:00:00", "2020-02-01", "2020-03-02", true],
      ["2020-07-01", "2020-03-02", "2020-09-01", true],
    ],
    otros: { responsablecalidad: "Persona Prueba03" },
  },
  "replanificada sin aumentar el máximo": {
    apertura: "2020-07-02",
    cierre: null,
    replanificaciones: [["2020-03-01", "2020-02-15", "2020-02-15", false]],
  },
  "replanificada fuera por los dos lados": {
    apertura: "2020-07-02",
    cierre: null,
    replanificaciones: [
      ["2019-12-31", ...AUMENTA],
      ["2020-07-01", ...AUMENTA],
    ],
  },
  "último riesgo el primer día": { apertura: "2020-07-02", riesgos: ["2019-06-01", "2020-01-01"] },
  "último riesgo el último día, con hora": {
    apertura: "2020-07-02",
    riesgos: ["2020-06-30T09:00:00"],
  },
  "último riesgo después": { apertura: "2020-07-02", riesgos: ["2020-03-01", "2020-07-01"] },
  "último riesgo antes": { apertura: "2020-07-02", riesgos: ["2019-12-31"] },
  "riesgo sin decidir": { apertura: "2020-07-02", riesgos: [null] },
};
const codigoDe = (caso: string) =>
  `P${String(Object.keys(CASOS).indexOf(caso) + 1).padStart(2, "0")}`;

const DENTRO = {
  ABIERTAS: ["abierta el primer día", "abierta el último día, con hora"],
  REPLAN: ["replanificada varias veces"],
  DURANTE: [
    "abierta el primer día",
    "abierta el último día, con hora",
    "abierta el día anterior, con hora",
    "abierta antes y cerrada el primer día",
    "abierta antes y cerrada dentro",
    "sin cerrar, con un cierre guardado",
    "replanificada varias veces",
  ],
  RIESGO: ["último riesgo el primer día", "último riesgo el último día, con hora"],
};
type Clave = keyof typeof DENTRO;
const TITULOS: Record<Clave, string> = {
  ABIERTAS: "ABIERTAS EN EL PERIODO",
  REPLAN: "REPLANIFICADAS",
  DURANTE: "ABIERTAS DURANTE EL PERIODO",
  RIESGO: "CON RIESGO ASOCIADO",
};
const PERIODO = "?anio=2020&semestre=1";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;

const insertar = async (tabla: string, fila: Fila, id: string) => {
  const creada = await db
    .withTables<Record<string, Fila>>()
    .insertInto(tabla)
    .values(fila)
    .returning(id)
    .executeTakeFirstOrThrow();
  return Number(creada[id]);
};
let riesgo = 900;
async function crearCaso(caso: string, { apertura, cierre, ...c }: Caso) {
  const esquema = "noconformidades_legacy";
  const idnoconformidad = await insertar(
    `${esquema}.tbnoconformidades`,
    { codigonoconformidad: codigoDe(caso), expediente: "", fechaapertura: apertura, ...c.otros },
    "idnoconformidad",
  );
  if (cierre !== undefined) {
    const idaccioncorrectiva = await insertar(
      `${esquema}.tbncaccioncorrectivas`,
      { idnoconformidad, naccion: 2, accioncorrectiva: "Acción" },
      "idaccioncorrectiva",
    );
    const idaccionrealizada = await insertar(
      `${esquema}.tbncaccionesrealizadas`,
      {
        idaccioncorrectiva,
        naccion: 3,
        accionrealizada: "Tarea de prueba",
        fechainicio: "2019-11-02",
        fechafinprevista: "2020-02-15",
        fechafinreal: cierre,
      },
      "idaccionrealizada",
    );
    for (const [fecha, antes, despues, aumento] of c.replanificaciones ?? []) {
      await insertar(
        `${esquema}.tbreplanificacionesproyecto`,
        {
          idnoconformidad,
          idaccionrealizada,
          fechareprogramacion: fecha,
          maxglobalantesreplanificacion: antes,
          maxglobaldespuesreplanificacion: despues,
          esaumentomaxglobal: aumento ? -1 : 0,
          observaciones: `Motivo de ${fecha.slice(0, 10)}`,
        },
        "idreplanificacion",
      );
    }
  }
  // De la semilla: el 2 es R001 y el 3, R002.
  for (const [i, fechadecison] of (c.riesgos ?? []).entries()) {
    await insertar(
      "gestion_riesgos_legacy.tbriesgosnc",
      { id: riesgo++, idnc: idnoconformidad, idriesgo: i + 2, fechadecison },
      "id",
    );
  }
}

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  for (const [caso, datos] of Object.entries(CASOS)) await crearCaso(caso, datos);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
});

const pedir = async (ruta: string, permisos: object = { EsUsuarioCalidad: true }) =>
  app.inject({
    url: `/api/indicadores${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
  });
const totales = async (consulta = PERIODO) => {
  const res = await pedir(consulta);
  expect(res.statusCode).toBe(200);
  return res.json();
};

const dia = (fecha: string) => new Date(`${fecha}T00:00:00Z`);
/** Todas las celdas de cada hoja, desde la fila 1; las filas 1 y 2 solo tienen una. */
async function excelDe(clave: Clave, columnas: number, consulta = PERIODO) {
  const res = await pedir(`/${clave}/excel${consulta}`);
  expect(res.statusCode).toBe(200);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  const hojas = libro.worksheets.map((hoja) => ({
    hoja,
    filas: Array.from({ length: hoja.rowCount }, (_, f) =>
      Array.from({ length: columnas }, (_, c) => hoja.getCell(f + 1, c + 1).value),
    ),
  }));
  return { res, hojas, filas: hojas[0]?.filas ?? [] };
}

const CABECERAS = [
  "Código NC",
  "Descripción",
  "Expediente",
  "Resp. Calidad",
  "Estado",
  "F. Apertura",
  "F. Prev. Cierre",
  "F. Cierre",
  "Tipología",
  "Detectado Por",
];
const vacias = (n: number) => Array.from({ length: n }, () => null);

it("los cuatro recuentos, con los títulos y el orden del Access", async () => {
  expect(await totales()).toEqual({
    anio: 2020,
    semestre: 1,
    desde: "2020-01-01",
    hasta: "2020-06-30",
    indicadores: (["ABIERTAS", "REPLAN", "DURANTE", "RIESGO"] as const).map((clave) => ({
      clave,
      titulo: TITULOS[clave],
      total: DENTRO[clave].length,
    })),
  });
});

it("sin periodo, el semestre de hoy en Madrid", async () => {
  const [anio, mes] = hoyEnMadrid().split("-").map(Number);
  expect(await totales("")).toMatchObject({ anio, semestre: (mes ?? 0) <= 6 ? 1 : 2 });
});

it.each(["ABIERTAS", "REPLAN", "DURANTE", "RIESGO"] as const)(
  "el Excel de %s lleva justo las que cuenta, una fila cada una",
  async (clave) => {
    const { res, filas } = await excelDe(clave, 1);
    expect(res.headers["content-disposition"]).toMatch(
      new RegExp(
        `^attachment; filename="Informe_${clave}_${hoyEnMadrid().replaceAll("-", "_")}_\\d{6}\\.xlsx"$`,
      ),
    );
    expect(filas[0]).toEqual([`Informe de Indicador: ${TITULOS[clave]}`]);
    expect(filas[1]?.[0]).toMatch(
      `Indicador: ${TITULOS[clave]}. Periodo: del 01/01/2020 al 30/06/2020. Criterio: `,
    );
    const codigos = filas.slice(3).map(([codigo]) => codigo);
    expect(codigos).toEqual(DENTRO[clave].map(codigoDe));
    const { indicadores } = await totales();
    const contado = indicadores.find((i: { clave: string }) => i.clave === clave).total;
    expect(codigos).toHaveLength(contado);
  },
);

it("ABIERTAS, celda a celda: lo calculado, «Proveedor» bien escrito y ningún texto como fórmula", async () => {
  const { hojas, filas } = await excelDe("ABIERTAS", 11);
  expect(hojas).toHaveLength(1);
  expect(filas.slice(2)).toEqual([
    [...CABECERAS, null],
    [
      codigoDe("abierta el primer día"),
      ...vacias(3),
      "REGISTRADA",
      dia("2020-01-01"),
      ...vacias(5),
    ],
    [
      codigoDe("abierta el último día, con hora"),
      "=1+1",
      "PRUEBA",
      null,
      "REGISTRADA",
      dia("2020-06-30"),
      null,
      null,
      "Tipo de prueba 1",
      "Proveedor",
      null,
    ],
  ]);
  expect(hojas[0]?.hoja.getCell("B5").type).toBe(ExcelJS.ValueType.String);
  expect(hojas[0]?.hoja.getCell("F5").numFmt).toBe("dd/mm/yyyy");
});

it("DURANTE lleva el cierre calculado, no el guardado", async () => {
  const { filas } = await excelDe("DURANTE", 10);
  const de = (caso: string) => filas.find(([codigo]) => codigo === codigoDe(caso));
  expect(de("abierta antes y cerrada dentro")?.slice(4, 8)).toEqual([
    "Cerrada",
    dia("2019-11-01"),
    dia("2020-02-15"),
    dia("2020-03-10"),
  ]);
  expect(de("sin cerrar, con un cierre guardado")?.slice(4, 8)).toEqual([
    "ENEJECUCIONFUERADEPLAZO",
    dia("2019-11-01"),
    dia("2020-02-15"),
    null,
  ]);
});

it("REPLAN, celda a celda: las cinco columnas suyas y la hoja del detalle, solo con lo del periodo", async () => {
  const { hojas, filas } = await excelDe("REPLAN", 16);
  const codigo = codigoDe("replanificada varias veces");
  expect(filas.slice(2)).toEqual([
    [
      ...CABECERAS,
      "Nº Replanif.",
      "Nº Replanif. con aumento",
      "MaxGlobalAntes última",
      "MaxGlobalDespues última",
      "Δ días",
      null,
    ],
    [
      codigo,
      ...vacias(2),
      "Persona Prueba03",
      "ENEJECUCIONFUERADEPLAZO",
      dia("2019-05-01"),
      dia("2020-02-15"),
      ...vacias(3),
      3,
      2,
      dia("2020-02-01"),
      dia("2020-03-02"),
      30,
      null,
    ],
  ]);
  expect(hojas.map(({ hoja }) => hoja.name)).toEqual([
    "No conformidades de proyecto",
    "Detalle Replanificaciones",
  ]);
  expect(hojas[1]?.filas.map((fila) => fila.slice(0, 12))).toEqual([
    ["Detalle de Replanificaciones del indicador: REPLANIFICADAS", ...vacias(11)],
    [
      "Indicador: REPLANIFICADAS. Periodo: del 01/01/2020 al 30/06/2020. Criterio: una fila por cada replanificación que aumenta la fecha máxima global de las tareas de la NC (aumento de fecha general) y cuya fecha de reprogramación está dentro del periodo, de las NC de la hoja 1: cada fila es una replanificación que hace contar a su NC en el indicador. Las replanificaciones de fuera del periodo no se listan.",
      ...vacias(11),
    ],
    [
      "Código NC",
      "Nº Replanif.",
      "Fecha Replanif.",
      "Nº AC",
      "Nº AR",
      "Tarea",
      "MaxGlobalAntes",
      "MaxGlobalDespues",
      "EsAumentoMaxGlobal",
      "Δ días",
      "Observaciones",
      null,
    ],
    // El número es su orden entre todas las de la NC, también las de fuera del periodo.
    [
      ...[codigo, 2, dia("2020-01-01"), 2, 3, "Tarea de prueba"],
      ...[dia("2020-01-20"), dia("2020-02-01"), "Sí", 12, "Motivo de 2020-01-01", null],
    ],
    [
      ...[codigo, 4, dia("2020-06-30"), 2, 3, "Tarea de prueba"],
      ...[dia("2020-02-01"), dia("2020-03-02"), "Sí", 30, "Motivo de 2020-06-30", null],
    ],
  ]);
});

it("RIESGO lleva además los códigos de sus riesgos", async () => {
  const { filas } = await excelDe("RIESGO", 12);
  expect(filas[2]).toEqual([...CABECERAS, "Riesgos Asociados", null]);
  expect(filas.slice(3).map((fila) => fila[10])).toEqual(["R001|R002", "R001"]);
});

it("sin ninguna, 400 y no hay fichero", async () => {
  for (const clave of ["ABIERTAS", "REPLAN", "DURANTE", "RIESGO"]) {
    const res = await pedir(`/${clave}/excel?anio=2010&semestre=1`);
    expect([res.statusCode, res.json()]).toEqual([400, { error: "No hay datos." }]);
  }
});

it("403 a un técnico y 400 si el periodo o el indicador no valen", async () => {
  for (const ruta of [PERIODO, `/ABIERTAS/excel${PERIODO}`]) {
    const res = await pedir(ruta, { EsUsuarioTecnico: true });
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "Los indicadores solo los ven Calidad y los administradores." },
    ]);
  }
  const mal = await pedir("?semestre=3");
  expect([mal.statusCode, mal.json()]).toEqual([
    400,
    { error: "Parámetros no válidos: semestre." },
  ]);
  const otro = await pedir(`/STOCK/excel${PERIODO}`);
  expect([otro.statusCode, otro.json()]).toEqual([400, { error: "Parámetros no válidos: clave." }]);
});
