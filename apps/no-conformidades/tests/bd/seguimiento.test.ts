import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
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
    ["activas (3655)", "proyecto/tareas?estado=ACTIVA", [412, 421, 511, 611, 711, 1611]],
    [
      "sin terminar, también las que no han empezado",
      "proyecto/tareas?estado=SINTERMINAR",
      [311, 312, 412, 421, 422, 511, 611, 711, 1611],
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

  it("sin filtro salen todas menos las de NC borradas, por su fin previsto y con lo que enseña la lista", async () => {
    const { total, items } = await tareas("proyecto/tareas?size=200");
    // La 1511 es la única de una NC borrada.
    const { rows } = await sql`SELECT count(*)::int AS n
      FROM noconformidades_legacy.tbncaccionesrealizadas WHERE idaccionrealizada <> 1511`.execute(
      bd.db,
    );
    expect(ids(items)).not.toContain(1511);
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
      // El de la tarea; el Access enseña ahí el de su NC.
      estado: "PTEREPLANIFICAR",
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
