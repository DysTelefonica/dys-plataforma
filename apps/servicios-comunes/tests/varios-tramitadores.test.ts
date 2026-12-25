import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { APLICACIONES } from "./ayudas.js";
import { type Banco, crearBanco, crearBaseDeDatos, type Quien } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  // alfa la tramita quien tenga cualquiera de los dos permisos.
  ({ banco: b, cerrar } = await crearBanco(bd, {
    aplicaciones: APLICACIONES.map((a) =>
      a.clave === "alfa"
        ? { ...a, permisosTramitador: ["EsUsuarioTecnico", "EsUsuarioCalidad"] }
        : a,
    ),
  }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
});

const tablero = async (quien: Quien, permisos?: string[]) => {
  const pase = permisos && { permisos: [{ clave: "alfa", permisos }] };
  const me = await b.pedir(quien, "GET", "/api/me", undefined, { pase });
  const tareas = await b.pedir(quien, "GET", "/api/tareas", undefined, { pase });
  return [me.json().aplicaciones.map((a: { clave: string }) => a.clave), tareas.statusCode];
};

it.each<[string, Quien, string[] | undefined, string[], number]>([
  ["con el primer permiso", "alfa", undefined, ["alfa"], 200],
  ["con el segundo", "otroPermiso", undefined, ["alfa"], 200],
  ["con un permiso que no está en la lista", "alfa", ["EsUsuarioEconomia"], [], 403],
  ["con uno de la lista, pero sin acceso", "sinAcceso", undefined, [], 403],
])("%s", async (_caso, quien, permisos, aplicaciones, estado) => {
  expect(await tablero(quien, permisos)).toEqual([aplicaciones, estado]);
});
