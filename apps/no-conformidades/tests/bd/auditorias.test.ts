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
  auditoriasSchema,
  COLUMNAS_NC_AUDITORIA,
  opcionesNcAuditoriaSchema,
  paginaNcAuditoriaSchema,
} from "../../src/shared/auditorias.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son del código del Access; «NG» es Form_FormNCAuditoriaGestion.cls.
const HOY = hoyEnMadrid();
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const anio = (n: number) => Number(dia(n).slice(0, 4));

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  level: "DEBUG",
  stdout: sink,
  stderr: sink,
});

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  // Además de la semilla (auditorías 1 y 2, NC 1 a 5): una auditoría de otro año, sin nada, y una NC con lo mínimo.
  await sql`INSERT INTO noconformidades_legacy.tbauditorias (idauditoria, tipo, fechainicio)
    VALUES (3, 'Interna', '2019-03-04')`.execute(bd.db);
  await sql`INSERT INTO noconformidades_legacy.tbnoconformidadesauditoria
    (id, idauditoria, tipo, numero, causaraiz, requierecontroleficacia, borrado, descripcion, estado)
    VALUES (10, 1, 'NC', '10', 'Origen único', '', -1, 'Válvula 100%', 'REGISTRADA')`.execute(
    bd.db,
  );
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

const CALIDAD = { EsUsuarioCalidad: true };
const pedir = async (url: string, permisos: object = CALIDAD, cambios = {}) =>
  app.inject({ url, headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, cambios) } });

describe("las auditorías", () => {
  const leer = async (consulta = "") => {
    const res = await pedir(`/api/auditorias${consulta}`);
    expect(res.statusCode).toBe(200);
    return auditoriasSchema.strict().parse(res.json());
  };

  it("salen de la más reciente a la más antigua, con lo que tiene cada una", async () => {
    const { anios, items } = await leer();
    expect(anios).toEqual([...new Set([anio(-100), anio(-200), 2019])].sort((a, b) => b - a));
    expect(items).toEqual([
      {
        id: 3,
        nombre: "2019_Interna",
        tipo: "Interna",
        inicio: "2019-03-04",
        fin: null,
        noConformidades: 0,
        documentos: [],
      },
      {
        id: 2,
        nombre: `${anio(-100)}_Externa`,
        tipo: "Externa",
        inicio: dia(-100),
        fin: dia(-97),
        noConformidades: 2,
        documentos: [],
      },
      // De sus tres documentos, uno es de la auditoría: los otros son de una NC y de una tarea.
      expect.objectContaining({
        id: 1,
        noConformidades: 4,
        // Los suyos, no los de sus NC ni los de sus tareas.
        documentos: [{ id: 1, titulo: "Documento de prueba 1", archivo: "AU_01.pdf" }],
      }),
    ]);
  });

  it.each<[string, number[]]>([
    ["?tipo=Interna", [3, 1]],
    ["?tipo=Externa", [2]],
    ["?anio=2019", [3]],
    ["?anio=2019&tipo=Externa", []],
  ])("con %s", async (consulta, ids) => {
    expect((await leer(consulta)).items.map((a) => a.id)).toEqual(ids);
  });
});

describe("las NC de auditoría", () => {
  const buscar = async (consulta = "") => {
    const res = await pedir(`/api/nc-auditoria?${consulta}`);
    expect([res.statusCode, res.json()]).toEqual([200, expect.anything()]);
    return paginaNcAuditoriaSchema.strict().parse(res.json());
  };
  const ids = async (consulta: string) =>
    (await buscar(consulta)).items.map((i) => i.id).sort((a, b) => a - b);

  it.each<[string, string, number[]]>([
    ["sin filtros, todas, también las borradas", "", [1, 2, 3, 4, 5, 10]],
    ["auditoría (NG:831)", "auditoria=2", [4, 5]],
    ["tipo (NG:838)", "tipo=OB", [2, 5]],
    ["descripción (NG:843), sin distinguir mayúsculas", "descripcion=VÁLVULA", [10]],
    ["descripción: las tildes sí se distinguen", "descripcion=valvula", []],
    ["descripción: «%» es un «%»", "descripcion=100%25", [10]],
    ["responsable, por su nombre (NG:848)", "responsable=2", [1, 3, 4, 5]],
    ["responsable que no lo es de ninguna", "responsable=1", []],
    ["requiere control: sí (NG:860)", "requiereControl=si", [4]],
    ["requiere control: no; un vacío no es «No»", "requiereControl=no", [1, 2, 3, 5]],
    ["control relleno: sí (NG:867)", "controlDescrito=si", [4]],
    ["control relleno: no", "controlDescrito=no", [1, 2, 3, 5, 10]],
    ["palabra clave en la causa raíz (constructor.bas:6239)", "q=origen único", [10]],
    ["palabra clave en una acción", "q=acción correctiva de prueba 1", [1, 4, 5]],
    ["palabra clave en una tarea", "q=Tarea de prueba 2", [1]],
    ["abiertas: con alguna tarea sin terminar (constructor.bas:1989)", "estado=Abiertas", [1, 5]],
    [
      "sin acción correctiva está cerrada (modNCAuditoriaEstados.bas:126)",
      "estado=Cerrada",
      [2, 4],
    ],
    ["borrada", "estado=BORRADA", [10]],
    ["todos a la vez", "auditoria=1&tipo=NC&estado=Abiertas&q=prueba&responsable=2", [1]],
  ])("%s", async (_regla, consulta, esperadas) => {
    expect(await ids(consulta)).toEqual(esperadas);
  });

  it("cada fila lleva lo que enseña la lista", async () => {
    const pagina = await buscar("estado=Cerrada&auditoria=1");
    expect(pagina).toEqual({
      total: 1,
      page: 1,
      size: 50,
      paginas: 1,
      enOtrosEstados: 3,
      items: [
        {
          id: 2,
          auditoria: `${anio(-200)}_Interna`,
          numero: "1",
          descripcion: "Descripción de prueba de la NC de auditoría 2.",
          tipo: "OB",
          responsable: "Persona Prueba03",
          estado: "Cerrada",
          apertura: dia(-190),
          // Se cierra el día en que se abre.
          cierre: dia(-190),
        },
      ],
    });
    expect((await buscar("tipo=OB")).enOtrosEstados).toBeNull();
  });

  it("un tipo vacío o desconocido no rompe la lista: sale vacío o como está guardado", async () => {
    await sql`INSERT INTO noconformidades_legacy.tbnoconformidadesauditoria
      (id, tipo, causaraiz, requierecontroleficacia)
      VALUES (11, NULL, '', ''), (12, 'XX', '', '')`.execute(bd.db);
    try {
      const { items } = await buscar("sort=tipo");
      expect(items).toHaveLength(8);
      expect([11, 12].map((id) => items.find((i) => i.id === id)?.tipo)).toEqual(["", "XX"]);
    } finally {
      await sql`DELETE FROM noconformidades_legacy.tbnoconformidadesauditoria
        WHERE id IN (11, 12)`.execute(bd.db);
    }
  });

  it("dentro de una auditoría, el número 10 va detrás del 1", async () => {
    const { items } = await buscar("auditoria=1&tipo=NC&sort=auditoria&dir=asc");
    expect(items.map((i) => i.numero)).toEqual(["1", "10"]);
  });

  it.each(COLUMNAS_NC_AUDITORIA.flatMap((c) => [`sort=${c}&dir=asc`, `sort=${c}&dir=desc`]))(
    "con %s, las páginas no repiten ni pierden ninguna",
    async (orden) => {
      const enteras = (await buscar(orden)).items.map((i) => i.id);
      const paginas = [];
      for (const page of [1, 2, 3])
        paginas.push(...(await buscar(`${orden}&size=2&page=${page}`)).items);
      expect(paginas.map((i) => i.id)).toEqual(enteras);
      expect(new Set(enteras).size).toBe(6);
    },
  );

  it("si no se pide otro orden, por tipo y número (constructor.bas:6176)", async () => {
    // 1 y 4 son NC con el número 1; 10, NC con el 10; 2 y 5, OB; 3, OP.
    expect((await buscar()).items.map((i) => i.id)).toEqual([1, 4, 10, 2, 5, 3]);
  });

  it("los valores de los filtros", async () => {
    const opciones = opcionesNcAuditoriaSchema
      .strict()
      .parse((await pedir("/api/nc-auditoria/opciones")).json());
    expect(opciones.auditorias.map((a) => a.id)).toEqual([3, 2, 1]);
    // Solo los de Calidad: la 2 lo es de alguna NC, y no sale.
    expect(opciones.responsables).toEqual([
      { id: 3, nombre: "Persona Prueba03" },
      { id: 4, nombre: "Persona Prueba04" },
    ]);
  });

  const ACTUAR = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
  it.each<[string, object, object, number]>([
    ["de Calidad", CALIDAD, { sub: "3" }, 3],
    ["que no está en la lista", { EsUsuarioAdministrador: true }, { sub: "5" }, 5],
    ["por la que otra actúa", CALIDAD, { sub: "3", suplantacion: ACTUAR }, 3],
  ])("empieza por las abiertas de la persona %s", async (_caso, permisos, cambios, responsable) => {
    const { inicial, responsables } = (
      await pedir("/api/nc-auditoria/opciones", permisos, cambios)
    ).json();
    expect(inicial).toEqual({ estado: "Abiertas", responsable });
    expect(responsables.map((r: { id: number }) => r.id)).toEqual([3, 4]);
  });
});

it.each(["/api/auditorias", "/api/nc-auditoria", "/api/nc-auditoria/opciones"])(
  "%s: solo Calidad y administradores",
  async (url) => {
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await pedir(url, {})).statusCode).toBe(403);
    const res = await pedir(url, { EsUsuarioTecnico: true });
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "Las auditorías solo las ven Calidad y los administradores." },
    ]);
    expect((await pedir(url, { EsUsuarioAdministrador: true })).statusCode).toBe(200);
  },
);

it.each([
  ["/api/auditorias?tipo=Otra", "tipo"],
  ["/api/auditorias?anio=algo", "anio"],
  ["/api/nc-auditoria?tipo=XX", "tipo"],
  ["/api/nc-auditoria?sort=causaraiz", "sort"],
  ["/api/nc-auditoria?otro=1", "consulta"],
])("%s responde 400 y dice qué parámetro no vale", async (url, cual) => {
  const res = await pedir(url);
  expect([res.statusCode, res.json()]).toEqual([400, { error: `Parámetros no válidos: ${cual}.` }]);
});

it("no escribe nada ni deja en el registro lo que se busca o nombres", async () => {
  const huella = async () =>
    (
      await sql`SELECT md5(string_agg(t::text, '' ORDER BY id)) AS h
        FROM noconformidades_legacy.tbnoconformidadesauditoria t`.execute(bd.db)
    ).rows;
  const antes = await huella();
  lineas = [];
  expect((await pedir("/api/nc-auditoria?q=algunapalabra")).statusCode).toBe(200);
  expect((await pedir("/api/nc-auditoria")).statusCode).toBe(200);
  expect(await huella()).toEqual(antes);
  const registro = lineas.join("");
  expect(registro).toContain("request.end");
  expect(registro).not.toMatch(/algunapalabra|Persona|Descripción/);
});
