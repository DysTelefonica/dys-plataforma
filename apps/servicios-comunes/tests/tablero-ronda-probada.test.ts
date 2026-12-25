import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { atajos, type Banco, crearBanco, crearBaseDeDatos, PNG, vaciar } from "./tablero-ayudas.js";

/*
 * Quien prueba decide sobre la ronda que tiene delante. Si mientras tanto otra persona la cierra y la tarea vuelve a
 * prueba en otra ronda, lo que envíe no puede acabar en la nueva.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(() => bd.cerrar());
beforeEach(async () => {
  await vaciar(bd.db);
  ({ banco: b, cerrar } = await crearBanco(bd));
  a = atajos(b);
});
afterEach(() => cerrar());

/** Una tarea en prueba en su ronda 2: la 1 se rechazó. */
async function enRonda2() {
  const id = await a.en("rechazada");
  await a.issue(id, 101);
  await a.pr(id, 201);
  await a.aPrueba(id);
  return id;
}

/** Todo lo guardado de la tarea: tarea, rondas, historial y pantallazos. */
const guardado = async () => {
  const leer = async (tabla: string) =>
    (await sql`SELECT * FROM ${sql.table(tabla)} ORDER BY 1, 2`.execute(bd.db)).rows;
  return {
    tareas: await leer("desarrollo.tareas"),
    rondas: await leer("desarrollo.rondas"),
    movimientos: await leer("desarrollo.movimientos"),
    pantallazos: await leer("desarrollo.pantallazos"),
  };
};

const ficha = (id: number, cuerpo: object) =>
  b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
    resultado: "aprobada",
    probado: "Probado.",
    ...cuerpo,
  });
const subir = (id: number, ronda?: string) =>
  b.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos${ronda ? `?ronda=${ronda}` : ""}`, PNG, {
    cabeceras: { "content-type": "image/png" },
  });

it("una ficha de una ronda anterior es 409 y no cambia nada", async () => {
  const id = await enRonda2();
  const antes = await guardado();
  const res = await ficha(id, { ronda: 1 });
  expect(res.statusCode).toBe(409);
  expect(res.json().error).toContain("ronda 1");
  expect(res.json().error).toContain("ronda 2");
  expect(await guardado()).toEqual(antes);
  const buena = await ficha(id, { ronda: 2 });
  expect(buena.statusCode).toBe(200);
  expect(buena.json()).toMatchObject({ columna: "aprobada", ronda: 2 });
});

it("la ficha exige la ronda: sin ella, o si no es un número de ronda, 400 y no cambia nada", async () => {
  const id = await a.en("prueba");
  const antes = await guardado();
  for (const cuerpo of [{}, { ronda: 0 }, { ronda: "1" }, { ronda: 1.5 }]) {
    const res = await ficha(id, cuerpo);
    expect(res.statusCode, JSON.stringify(cuerpo)).toBe(400);
    expect(res.json().error).toContain("ronda");
  }
  expect(await guardado()).toEqual(antes);
});

it("un pantallazo para una ronda anterior es 409 y no se guarda; para la actual, sí", async () => {
  const id = await enRonda2();
  const antes = await guardado();
  expect((await subir(id, "1")).statusCode).toBe(409);
  expect((await subir(id, "propuesta")).statusCode).toBe(409);
  expect(await guardado()).toEqual(antes);
  expect((await subir(id, "2")).statusCode).toBe(201);
  expect((await a.detalle(id)).pantallazos).toMatchObject([{ ronda: 2 }]);
});

it("un pantallazo de la prueba no acaba en la propuesta si la ronda ya se cerró", async () => {
  const id = await a.en("rechazada");
  const antes = await guardado();
  expect((await subir(id, "1")).statusCode).toBe(409);
  expect(await guardado()).toEqual(antes);
  expect((await subir(id, "propuesta")).statusCode).toBe(201);
  expect((await a.detalle(id)).pantallazos).toMatchObject([{ ronda: null }]);
});

it("una ronda que no se entiende es 400; sin decirla, va adonde esté la tarea", async () => {
  const id = await a.en("prueba");
  for (const ronda of ["0", "uno", "1.5"]) expect((await subir(id, ronda)).statusCode).toBe(400);
  expect((await subir(id)).statusCode).toBe(201);
  expect((await a.detalle(id)).pantallazos).toMatchObject([{ ronda: 1 }]);
});
