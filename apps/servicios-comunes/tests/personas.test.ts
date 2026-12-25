import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { type Abierto, abrirBanco, foto } from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
const salida: string[] = [];

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "DEBUG",
    stdout: { write: (l: string) => salida.push(l) },
    stderr: { write: (l: string) => salida.push(l) },
  });
  a = await abrirBanco(bd, { logger });
});
afterAll(async () => {
  await a.cerrar();
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  salida.length = 0;
});

const pedir = (
  quien: Parameters<typeof a.banco.pedir>[0],
  metodo: "POST" | "PUT",
  url: string,
  cuerpo: object,
) => a.banco.pedir(quien, metodo, url, cuerpo);
const ALTA = { aplicacion: "alfa", titulo: "Un cambio", descripcion: "Quiero un cambio." };
const personas = (
  id: number,
  cuerpo: object,
  quien: Parameters<typeof a.banco.pedir>[0] = "admin",
) => pedir(quien, "PUT", `/api/tareas/${id}/personas`, cuerpo);
const detalle = (id: number) => atajos(a.banco).detalle(id);
const nombres = (n: number, largo = 5) =>
  Array.from({ length: n }, (_, i) => `${String(i).padStart(largo - 1, "x")}P`.slice(0, 100));

describe("al crear: solicitantes", () => {
  it("sin solicitantes, el solicitante es quien da de alta (el nombre de su identidad) y no hay resolutores", async () => {
    const res = await pedir("alfa", "POST", "/api/tareas", ALTA);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      autor: "Persona Prueba03",
      solicitantes: ["Persona Prueba03"],
      resolutores: [],
    });
    const lista = (await a.banco.pedir("alfa", "GET", "/api/tareas")).json();
    expect(lista[0]).toMatchObject({ solicitantes: ["Persona Prueba03"], resolutores: [] });
  });

  it("puede cambiarlo o añadir más, en orden, y `autor` sigue siendo la identidad", async () => {
    const res = await pedir("alfa", "POST", "/api/tareas", {
      ...ALTA,
      solicitantes: ["  Ana Ruiz  ", "Luis Gómez", "Persona Prueba03"],
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      autor: "Persona Prueba03",
      solicitantes: ["Ana Ruiz", "Luis Gómez", "Persona Prueba03"],
    });
  });

  it("admite hasta 10 solicitantes de hasta 100 caracteres", async () => {
    const diez = Array.from({ length: 10 }, (_, i) => `${i}${"x".repeat(99)}`);
    const res = await pedir("alfa", "POST", "/api/tareas", { ...ALTA, solicitantes: diez });
    expect(res.statusCode).toBe(201);
    expect(res.json().solicitantes).toEqual(diez);
  });

  it.each([
    ["una lista vacía", []],
    ["más de 10", Array.from({ length: 11 }, (_, i) => `Persona ${i}`)],
    ["un nombre vacío", ["Ana", "   "]],
    ["un nombre de más de 100 caracteres", ["x".repeat(101)]],
    ["repetidos tal cual", ["Ana", "Ana"]],
    ["repetidos con otras mayúsculas", ["Ana Ruiz", "ANA RUIZ"]],
    ["repetidos con acentos en otras mayúsculas", ["Ángel", "ÁNGEL", "ángel"]],
    ["repetidos tras recortar", ["Ana", "  Ana "]],
    ["algo que no es una lista", "Ana"],
  ])("rechaza con 400 solicitantes con %s y no crea nada", async (_caso, solicitantes) => {
    const antes = await foto(a.banco);
    const res = await pedir("admin", "POST", "/api/tareas", { ...ALTA, solicitantes });
    expect(res.statusCode).toBe(400);
    expect(await foto(a.banco)).toBe(antes);
  });
});

describe("PUT /api/tareas/:id/personas (administrador)", () => {
  it("cambia los dos, conserva el orden y deja en el historial el antes y el después", async () => {
    const id = await atajos(a.banco).alta();
    const res = await personas(id, {
      solicitantes: ["Ana Ruiz", "Luis Gómez"],
      resolutores: ["IA Uno", "Marta Díaz"],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      solicitantes: ["Ana Ruiz", "Luis Gómez"],
      resolutores: ["IA Uno", "Marta Díaz"],
    });
    const d = await detalle(id);
    expect(d.movimientos.at(-1)).toMatchObject({
      tipo: "personas",
      autor: "Persona Prueba02",
      texto:
        "Solicitantes: Persona Prueba03 → Ana Ruiz, Luis Gómez. Resolutores: nadie → IA Uno, Marta Díaz.",
    });
    // Cambiar solo una lista deja la otra como estaba y solo habla de la que cambia.
    const solo = await personas(id, { resolutores: ["Marta Díaz"] });
    expect(solo.json()).toMatchObject({
      solicitantes: ["Ana Ruiz", "Luis Gómez"],
      resolutores: ["Marta Díaz"],
    });
    expect((await detalle(id)).movimientos.at(-1).texto).toBe(
      "Resolutores: IA Uno, Marta Díaz → Marta Díaz.",
    );
    // Vaciar los resolutores es válido; vaciar los solicitantes no.
    expect((await personas(id, { resolutores: [] })).json().resolutores).toEqual([]);
    expect((await detalle(id)).movimientos.at(-1).texto).toBe("Resolutores: Marta Díaz → nadie.");
  });

  it("reordenar o cambiar solo las mayúsculas es un cambio y consta", async () => {
    const id = await atajos(a.banco).alta();
    await personas(id, { resolutores: ["Ana", "Luis"] });
    await personas(id, { resolutores: ["Luis", "Ana"] });
    expect((await detalle(id)).resolutores).toEqual(["Luis", "Ana"]);
    await personas(id, { resolutores: ["luis", "Ana"] });
    expect((await detalle(id)).resolutores).toEqual(["luis", "Ana"]);
  });

  it("vale en cualquier columna, incluso cerradas", async () => {
    const { en, alta, planificar } = atajos(a.banco);
    const ids: [string, number][] = [
      ["backlog", await en("backlog")],
      ["planificada", await en("planificada")],
      ["desarrollo", await en("desarrollo")],
      ["prueba", await en("prueba")],
      ["rechazada", await en("rechazada")],
      ["aprobada", await en("aprobada")],
    ];
    const descartada = await alta();
    await pedir("admin", "POST", `/api/tareas/${descartada}/descartar`, { motivo: "Duplicada." });
    ids.push(["descartada", descartada]);
    void planificar;
    for (const [columna, id] of ids) {
      const res = await personas(id, { resolutores: [`Quien en ${columna}`] });
      expect(res.statusCode, columna).toBe(200);
      expect((await detalle(id)).columna).toBe(columna);
      expect((await detalle(id)).resolutores).toEqual([`Quien en ${columna}`]);
    }
  });

  it("el peor caso (10 nombres de 100 caracteres antes y después) cabe en el historial", async () => {
    const id = await atajos(a.banco).alta();
    const largos = (c: string) => Array.from({ length: 10 }, (_, i) => `${i}${c.repeat(99)}`);
    expect(
      (await personas(id, { solicitantes: largos("a"), resolutores: largos("b") })).statusCode,
    ).toBe(200);
    expect(
      (await personas(id, { solicitantes: largos("c"), resolutores: largos("d") })).statusCode,
    ).toBe(200);
  });

  it.each([
    ["un cuerpo vacío", {}],
    ["solicitantes vacíos", { solicitantes: [] }],
    ["más de 10 solicitantes", { solicitantes: nombres(11) }],
    ["más de 10 resolutores", { resolutores: nombres(11) }],
    ["resolutores repetidos con otras mayúsculas", { resolutores: ["Luis", "LUIS"] }],
    ["un resolutor vacío", { resolutores: [""] }],
    ["un resolutor de más de 100 caracteres", { resolutores: ["x".repeat(101)] }],
    ["un campo desconocido", { resolutores: ["Luis"], autor: "Otra" }],
    [
      "una lista válida y otra inválida (no se aplica ninguna)",
      { resolutores: ["Luis"], solicitantes: [] },
    ],
  ])("rechaza con 400 %s, sin cambiar nada", async (_caso, cuerpo) => {
    const id = await atajos(a.banco).alta();
    const antes = await foto(a.banco);
    const res = await personas(id, cuerpo);
    expect(res.statusCode).toBe(400);
    expect(await foto(a.banco)).toBe(antes);
  });

  it("una tarea que no existe es 404", async () => {
    expect((await personas(999_999, { resolutores: ["Luis"] })).statusCode).toBe(404);
    expect(
      (await a.banco.pedir("admin", "PUT", "/api/tareas/abc/personas", { resolutores: ["Luis"] }))
        .statusCode,
    ).toBe(404);
  });

  it("la auditoría dice qué listas cambian, no quiénes", async () => {
    const id = await atajos(a.banco).alta();
    salida.length = 0;
    await personas(id, { solicitantes: ["Ana Secreta"], resolutores: ["Luis Reservado"] });
    const todo = salida.join("\n");
    const evento = salida
      .map((l) => JSON.parse(l))
      .find((e) => e.event.action === "tarea.personas");
    expect(evento.details).toMatchObject({
      solicitantes: true,
      resolutores: true,
      aplicacion: "alfa",
    });
    expect(todo).not.toContain("Ana Secreta");
    expect(todo).not.toContain("Luis Reservado");
  });
});

describe("quién puede cambiar las personas", () => {
  it("un tramitador no (403 en su aplicación), ni quien no tiene papel, y no cambia nada", async () => {
    const id = await atajos(a.banco).alta();
    const antes = await foto(a.banco);
    for (const quien of ["alfa", "alfa2"] as const) {
      expect((await personas(id, { resolutores: ["Luis"] }, quien)).statusCode, quien).toBe(403);
    }
    expect((await personas(id, { resolutores: ["Luis"] }, "sinPapel")).statusCode).toBe(403);
    expect(await foto(a.banco)).toBe(antes);
  });

  it("entre aplicaciones: el tramitador de otra aplicación ve 404, y los datos de una no pasan a la otra", async () => {
    const { alta } = atajos(a.banco);
    const delAlfa = await alta();
    const delBeta = (
      await pedir("beta", "POST", "/api/tareas", {
        ...ALTA,
        aplicacion: "beta",
        solicitantes: ["Persona de Beta"],
      })
    ).json().id as number;
    await personas(delAlfa, { solicitantes: ["Solo Alfa"], resolutores: ["Resolutor Alfa"] });
    const antes = await foto(a.banco);
    expect((await personas(delAlfa, { resolutores: ["Intruso"] }, "beta")).statusCode).toBe(404);
    expect((await personas(delBeta, { resolutores: ["Intruso"] }, "alfa")).statusCode).toBe(404);
    expect(await foto(a.banco)).toBe(antes);
    // Cambiar una tarea no toca la de la otra aplicación.
    expect((await detalle(delBeta)).solicitantes).toEqual(["Persona de Beta"]);
    expect((await detalle(delBeta)).resolutores).toEqual([]);
    // El tramitador de beta no ve las tareas de alfa, y por tanto tampoco sus nombres.
    const lista = await a.banco.pedir("beta", "GET", "/api/tareas");
    expect(lista.json().map((t: { id: number }) => t.id)).toEqual([delBeta]);
    expect(lista.body).not.toContain("Solo Alfa");
    expect((await a.banco.pedir("beta", "GET", `/api/tareas/${delAlfa}`)).statusCode).toBe(404);
  });
});

describe("máquinas y personas de la tarea", () => {
  it("con `actualizar` cambia los resolutores; con solicitantes, 403 aunque vengan también resolutores", async () => {
    const id = await atajos(a.banco).alta();
    const m = await a.darDeAlta("ia-actualiza", ["leer", "actualizar"]);
    const ok = await a.api(m.token, "PUT", `/api/tareas/${id}/personas`, {
      resolutores: ["IA Uno", "IA Dos"],
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().resolutores).toEqual(["IA Uno", "IA Dos"]);
    const antes = await foto(a.banco);
    for (const cuerpo of [
      { solicitantes: ["Otra Persona"] },
      { solicitantes: ["Otra Persona"], resolutores: ["IA Tres"] },
    ]) {
      expect((await a.api(m.token, "PUT", `/api/tareas/${id}/personas`, cuerpo)).statusCode).toBe(
        403,
      );
    }
    expect(await foto(a.banco)).toBe(antes);
    expect((await detalle(id)).movimientos.at(-1)).toMatchObject({
      tipo: "personas",
      autor: "IA · Cliente ia-actualiza",
    });
  });

  it("con `administrar` cambia las dos", async () => {
    const id = await atajos(a.banco).alta();
    const m = await a.darDeAlta("ia-administra", ["administrar"]);
    const res = await a.api(m.token, "PUT", `/api/tareas/${id}/personas`, {
      solicitantes: ["Otra Persona"],
      resolutores: ["IA Uno"],
    });
    expect(res.statusCode).toBe(200);
    const d = await detalle(id);
    expect(d.solicitantes).toEqual(["Otra Persona"]);
    expect(d.resolutores).toEqual(["IA Uno"]);
  });
});
