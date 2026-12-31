import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { RUTA_RESUMEN, resumenSchema } from "../../src/shared/resumen.js";
import {
  contadorSchema,
  inicialSeguimientoSchema,
  paginaRevisionSchema,
  paginaTareasSchema,
} from "../../src/shared/seguimiento.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son de constructor.bas, del código del Access.
const HOY = hoyEnMadrid();
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  // Además de la semilla: una NC registrada sin expediente, que no sale, y una en ejecución que ya tiene una tarea
  // terminada y fecha prevista de control, que el Access da por pendiente de él.
  await sql`INSERT INTO noconformidades_legacy.tbnoconformidades
    (idnoconformidad, codigonoconformidad, expediente) VALUES (301, 'NC0301', '')`.execute(bd.db);
  await sql`UPDATE noconformidades_legacy.tbnoconformidades
    SET fechaprevistacontroleficacia = ${dia(90)} WHERE idnoconformidad = 4`.execute(bd.db);
  await sql`UPDATE noconformidades_legacy.tbncauditoriaaccionesrealizadas SET fechainicio = NULL
    WHERE idaccionrealizada = 112`.execute(bd.db);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

type Pase = [permisos: object, cambios: Record<string, unknown>];
const CALIDAD: Pase = [{ EsUsuarioCalidad: true }, { sub: "3", nombre: "Persona Prueba03" }];
const ADMINISTRADOR: Pase = [
  { EsUsuarioAdministrador: true },
  { sub: "5", nombre: "Persona Prueba05" },
];
const TECNICO: Pase = [{ EsUsuarioTecnico: true }, { sub: "1", nombre: "Persona Prueba01" }];
const pedir = async (ruta: string, pase: Pase = CALIDAD) =>
  app.inject({
    url: `/api/seguimiento/${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, ...pase) },
  });
const leer = async (ruta: string, pase?: Pase) => {
  const res = await pedir(ruta, pase);
  expect([res.statusCode, res.json()]).toEqual([200, expect.anything()]);
  return res.json();
};
const tareas = async (ruta: string) => paginaTareasSchema.strict().parse(await leer(ruta));
const revision = async (ruta: string) => paginaRevisionSchema.strict().parse(await leer(ruta));
const ids = (items: { id: number }[]) => items.map((i) => i.id).sort((a, b) => a - b);

describe("tareas", () => {
  it.each<[string, string, number[]]>([
    // La 511 vence hoy: aún está activa, pero el Access ya la cuenta (6477). La de una NC borrada, no.
    ["pendientes de proyecto", "proyecto/tareas?estado=PENDIENTES", [511, 711, 1611]],
    ["por replanificar: las mismas", "proyecto/tareas?estado=PTEREPLANIFICAR", [511, 711, 1611]],
    [
      "activas, también las de NC borradas (3655)",
      "proyecto/tareas?estado=ACTIVA",
      [412, 421, 511, 611, 711, 1511, 1611],
    ],
    ["de una persona", "proyecto/tareas?estado=PENDIENTES&responsable=1", [511, 711, 1611]],
    ["por Calidad de su NC", "proyecto/tareas?estado=PENDIENTES&calidad=4", [1611]],
    ["por expediente", "proyecto/tareas?estado=PENDIENTES&expediente=1", [511, 711]],
    ["pendientes de auditoría", "auditoria/tareas?estado=PENDIENTES", [511]],
    ["irregulares de auditoría (3960)", "auditoria/tareas?estado=IRREGULAR", [112]],
    ["por auditoría", "auditoria/tareas?auditoria=1", [111, 112]],
    ["por el responsable de su NC", "auditoria/tareas?responsable=3", []],
  ])("%s", async (_regla, ruta, esperadas) => {
    const { items, total } = await tareas(ruta);
    expect([ids(items), total]).toEqual([esperadas, esperadas.length]);
  });

  // Form_FormNCProyectoSeguimientoTareas.cls:532-538 y Form_FormNCAuditoriaSeguimientoTareas.cls:253-263.
  it.each(["proyecto", "auditoria"])(
    "la de %s que vence hoy solo sale como pendiente con ese filtro",
    async (ambito) => {
      const estadoCon = async (filtro: string) =>
        (await tareas(`${ambito}/tareas?size=200${filtro}`)).items.find((t) => t.id === 511);
      // La de auditoría de la semilla venció ayer.
      const vence = (fecha: string) =>
        sql`UPDATE noconformidades_legacy.tbncauditoriaaccionesrealizadas
          SET fechafinprevista = ${fecha}::date WHERE idaccionrealizada = 511`.execute(bd.db);
      await vence(HOY);
      try {
        const activa = { prevista: HOY, estado: "ACTIVA" };
        expect(await estadoCon("")).toMatchObject(activa);
        expect(await estadoCon("&estado=ACTIVA")).toMatchObject(activa);
        for (const filtro of ["PENDIENTES", "PTEREPLANIFICAR"]) {
          const pendiente = { prevista: HOY, estado: "PTEREPLANIFICAR" };
          expect(await estadoCon(`&estado=${filtro}`)).toMatchObject(pendiente);
        }
      } finally {
        await vence(dia(-1));
      }
    },
  );

  it("sin filtro salen todas, también las de NC borradas (3502), por su fin previsto y con lo que enseña la lista", async () => {
    const { total, items } = await tareas("proyecto/tareas?size=200");
    const { rows } = await sql`SELECT count(*)::int AS n
      FROM noconformidades_legacy.tbncaccionesrealizadas`.execute(bd.db);
    // La de una NC borrada lo dice en su estado; entre las pendientes no está.
    expect(items.find((t) => t.id === 1511)).toMatchObject({ nc: "NC0015", estadoNc: "BORRADA" });
    expect(rows).toEqual([{ n: total }]);
    const fechas = items.map((t) => t.prevista ?? "9999");
    expect(fechas).toEqual([...fechas].sort());
    expect(items.find((t) => t.id === 711)).toEqual({
      id: 711,
      ncId: 7,
      nc: "NC0007",
      expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
      numeroAccion: 1,
      numero: 1,
      texto: "Tarea de prueba 1",
      tipo: "Tipo de prueba 1",
      responsable: "Persona Prueba01",
      calidad: "Persona Prueba03",
      estado: "PTEREPLANIFICAR",
      estadoNc: "ENEJECUCIONFUERADEPLAZO",
      prevista: dia(-1),
    });
    const [auditoria] = (await tareas("auditoria/tareas?estado=PENDIENTES")).items;
    expect(auditoria).toMatchObject({
      ncId: 5,
      nc: `${dia(-100).slice(0, 4)}_Externa · 1`,
      expediente: "",
      tipo: "OB",
      responsable: "Persona Prueba02",
      calidad: "",
    });
  });
});

describe("revisión de estados", () => {
  it.each<[string, string, number[]]>([
    ["registradas (4057)", "proyecto/revision?estado=REGISTRADA", [1]],
    ["acciones sin tareas (4190)", "proyecto/revision?estado=ACSSINTAREAS", [2]],
    [
      "pendientes de control: con una tarea terminada y fecha prevista (4383)",
      "proyecto/revision?estado=CERRADAPTECE",
      [4, 10, 11, 13],
    ],
    [
      "control caducado: hoy o antes (6505)",
      "proyecto/revision?estado=CERRADAPTECECADUCADA",
      [10, 13],
    ],
    ["no conformes (4257)", "proyecto/revision?estado=CERRADACENOCONFORME", [14]],
    [
      "pendientes: cada una, una vez",
      "proyecto/revision?estado=PENDIENTES",
      [1, 2, 4, 10, 11, 13, 14],
    ],
    ["por el jefe de proyecto", "proyecto/revision?estado=PENDIENTES&responsable=2", [13]],
    ["por Calidad", "proyecto/revision?estado=PENDIENTES&calidad=4", [13]],
    ["registradas de auditoría (4450)", "auditoria/revision?estado=REGISTRADA", [3]],
    ["pendientes de auditoría", "auditoria/revision?estado=PENDIENTES", [3]],
  ])("%s", async (_regla, ruta, esperadas) => {
    const { items, total } = await revision(ruta);
    expect([ids(items), total]).toEqual([esperadas, esperadas.length]);
  });

  it("sin filtro, todas las que no están borradas y tienen expediente (4123)", async () => {
    const { items } = await revision("proyecto/revision");
    expect(ids(items)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16]);
    expect(items.find((n) => n.id === 4)).toEqual({
      id: 4,
      ncId: 4,
      nc: "NC0004",
      expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
      descripcion: "Descripción de prueba de la NC 4.",
      responsable: "Persona Prueba01",
      calidad: "Persona Prueba03",
      estado: "ENEJECUCION",
    });
  });
});

describe("el contador", () => {
  const contar = async (pase: Pase) => contadorSchema.strict().parse(await leer("contador", pase));

  it("suma tareas y NC pendientes; a Calidad, las suyas y todas", async () => {
    // De las 3 tareas y 7 NC, la 1611 y la 13 son de otra persona de Calidad.
    expect(await contar(CALIDAD)).toEqual({
      proyecto: { propios: 8, total: 10 },
      auditoria: { propios: 0, total: 2 },
    });
  });

  it("un administrador las sigue todas; un técnico no lo tiene", async () => {
    expect(await contar(ADMINISTRADOR)).toEqual({
      proyecto: { propios: 10, total: 10 },
      auditoria: { propios: 2, total: 2 },
    });
    expect((await pedir("contador", TECNICO)).statusCode).toBe(403);
  });

  it("es lo que sale en las dos listas pendientes", async () => {
    const { proyecto } = await contar(CALIDAD);
    const suyas =
      (await tareas("proyecto/tareas?estado=PENDIENTES&calidad=3")).total +
      (await revision("proyecto/revision?estado=PENDIENTES&calidad=3")).total;
    expect(suyas).toBe(proyecto.propios);
  });
});

it("cada uno empieza por lo suyo; un administrador que no es de Calidad, por todo", async () => {
  const inicial = async (ambito: string, pase: Pase) =>
    inicialSeguimientoSchema.strict().parse(await leer(`${ambito}/inicial`, pase));
  expect(await inicial("proyecto", TECNICO)).toEqual({ responsable: 1 });
  expect(await inicial("proyecto", CALIDAD)).toEqual({ calidad: 3 });
  expect(await inicial("auditoria", CALIDAD)).toEqual({ responsable: 3 });
  expect(await inicial("proyecto", ADMINISTRADOR)).toEqual({});
});

describe("los totales para la portada de la Lanzadera", () => {
  const pedirResumen = async (pase: Pase) =>
    app.inject({
      url: RUTA_RESUMEN,
      headers: { [CABECERA_PASE]: await firmarPase(claves, ...pase) },
    });

  it.each<[string, Pase, string[], string]>([
    [
      "un técnico, solo de proyecto",
      TECNICO,
      ["proyecto"],
      "Las tareas y no conformidades de proyecto a su cargo.",
    ],
    [
      "Calidad, lo suyo",
      CALIDAD,
      ["proyecto", "auditoria"],
      "Lo que tiene a su cargo en proyecto y en auditorías.",
    ],
    [
      "un administrador que no es de Calidad, todo",
      ADMINISTRADOR,
      ["proyecto", "auditoria"],
      "Lo de todo el equipo en proyecto y en auditorías.",
    ],
  ])("es lo que enseña «Inicio»: %s", async (_quien, pase, ambitos, deQue) => {
    let porReplanificar = 0;
    let porRevisar = 0;
    for (const ambito of ambitos) {
      const suyo = inicialSeguimientoSchema.parse(await leer(`${ambito}/inicial`, pase));
      const consulta = Object.entries({ ...suyo, estado: "PENDIENTES" })
        .map(([clave, valor]) => `${clave}=${valor}`)
        .join("&");
      porReplanificar += (await leer(`${ambito}/tareas?${consulta}`, pase)).total;
      porRevisar += (await leer(`${ambito}/revision?${consulta}`, pase)).total;
    }
    const res = await pedirResumen(pase);
    expect([res.statusCode, res.headers["cache-control"]]).toEqual([200, "no-store"]);
    const resumen = resumenSchema.strict().parse(res.json());
    expect(resumen).toEqual({
      pendientes: porReplanificar + porRevisar,
      urgentes: porReplanificar,
      detalle: `${deQue} Son urgentes las tareas que vencen hoy o ya han vencido.`,
    });
    expect(resumen.pendientes).toBeGreaterThan(0);
    expect(resumen.urgentes).toBeLessThanOrEqual(resumen.pendientes);
  });

  it("quien no tiene nada, ni consta en la base, ve 0 y 0; sin permiso, 403", async () => {
    const nueva: Pase = [{ EsUsuarioTecnico: true }, { sub: "987654", nombre: "Persona Prueba98" }];
    expect((await pedirResumen(nueva)).json()).toMatchObject({ pendientes: 0, urgentes: 0 });
    expect((await pedirResumen([{}, {}])).statusCode).toBe(403);
    expect((await app.inject(RUTA_RESUMEN)).statusCode).toBe(401);
  });
});

it("permisos y parámetros", async () => {
  for (const lista of ["tareas", "revision", "inicial"]) {
    expect((await app.inject(`/api/seguimiento/proyecto/${lista}`)).statusCode).toBe(401);
    expect((await pedir(`proyecto/${lista}`, TECNICO)).statusCode).toBe(200);
    expect((await pedir(`auditoria/${lista}`, TECNICO)).statusCode).toBe(403);
    expect((await pedir(`auditoria/${lista}`)).statusCode).toBe(200);
  }
  expect((await pedir("proyecto/tareas?estado=OTRO")).statusCode).toBe(400);
  expect((await pedir("proyecto/revision?orden=1")).statusCode).toBe(400);
});

describe("el Excel de las tareas de proyecto", () => {
  const RUTA = "proyecto/tareas/exportar.xlsx";
  const hojaDe = async (consulta: string, pase?: Pase) => {
    const res = await pedir(`${RUTA}${consulta}`, pase);
    expect(res.statusCode).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0];
    if (!hoja) throw new Error("sin hoja");
    const filas = Array.from({ length: hoja.rowCount }, (_, i) =>
      Array.from({ length: 9 }, (_, j) => hoja.getCell(i + 1, j + 1).value),
    );
    return { res, hoja, filas };
  };

  it("lleva las nueve columnas del Access (FuncionesGenerales.bas:3965-4043)", async () => {
    const { res, hoja, filas } = await hojaDe("?estado=PENDIENTES&calidad=3", TECNICO);
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="Tareas_Filtradas_${HOY.replaceAll("-", "_")}.xlsx"`,
    );
    expect(hoja.name).toBe(HOY.split("-").reverse().join("_"));
    const fecha = (d: string) => new Date(`${d}T00:00:00Z`);
    const comunes = ["PRUEBA UNO", "01", "Tarea de prueba 1", "Persona Prueba01"];
    expect(filas[0]).toEqual([
      "Nemotécnico",
      "NC",
      "Nº Tarea",
      "Tarea",
      "Responsable",
      "Estado",
      "Fecha inicio",
      "Fecha prev. cierre",
      "Tipo NC",
    ]);
    expect(filas.slice(1).map((f) => [f[0], f[2], f[3], f[4]])).toEqual([comunes, comunes]);
    expect(filas.slice(1).map((f) => [f[1], f[5], f[7]])).toEqual([
      ["NC0007", "Pendiente de replanificar", fecha(dia(-1))],
      // Vence hoy: en el Excel sigue activa (FuncionesGenerales.bas:4033 y ARProyecto.cls:143).
      ["NC0005", "Activa", fecha(dia(0))],
    ]);
    expect(filas[1]?.[8]).toBe("Tipo de prueba 1");
  });

  it("lleva todas las de la lista, no solo una página", async () => {
    const { filas } = await hojaDe("");
    expect(filas.length - 1).toBe((await tareas("proyecto/tareas?size=1")).total);
  });

  it("rechaza lo que no conoce, y las de auditoría no se exportan", async () => {
    expect((await pedir(`${RUTA}?page=2`)).statusCode).toBe(400);
    expect((await pedir("auditoria/tareas/exportar.xlsx")).statusCode).toBe(404);
    expect((await app.inject(`/api/seguimiento/${RUTA}`)).statusCode).toBe(401);
  });
});
