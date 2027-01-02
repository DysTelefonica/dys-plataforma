import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { esIdTipoValido } from "../src/shared/tipos.js";
import { PENDIENTES, pendientesDe } from "../src/web/pendientes/lista.js";

const leer = (ruta: string) => JSON.parse(readFileSync(new URL(ruta, import.meta.url), "utf8"));

const { funciones }: { funciones: Record<string, { comportamientos: Record<string, object> }> } =
  leer("../paridad.json");
const ids = Object.keys(funciones);
const falta = (id: string) =>
  Object.values(funciones[id]?.comportamientos ?? {}).some((c) => "pendiente" in c);
const anunciadas = new Set(PENDIENTES.flatMap((p) => p.con));

describe("la lista de pendientes y paridad.json", () => {
  it("tiene todas las capacidades a las que les falta algo", () => {
    expect(ids.filter((id) => falta(id) && !anunciadas.has(id))).toEqual([]);
  });

  it("no anuncia una capacidad ya hecha ni una que no existe", () => {
    expect([...anunciadas].filter((id) => !falta(id))).toEqual([]);
  });

  it("no repite ninguna clave", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("solo nombra tipos de registro que existen", () => {
    expect(PENDIENTES.flatMap((p) => p.tipos ?? []).filter((t) => !esIdTipoValido(t))).toEqual([]);
  });
});

it("lo que es de unos tipos no se ve en los demás, ni sin tipo", () => {
  const claves = (idTipo?: number) => pendientesDe("filtros-tipo", idTipo).map((p) => p.clave);
  expect([claves(13), claves(18), claves()]).toEqual([["filtro-fecha-hoy"], [], []]);
});

it("todos los formularios del Access están hechos en la web: no queda ninguna pantalla por pintar", () => {
  const pintadas = leer("../src/web/pendientes/pantallas.json");
  // When one is painted, it also needs its page, its address and its UAT, as in HPS.
  expect(Object.keys(pintadas)).toEqual([]);
});
