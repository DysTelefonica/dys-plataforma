import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Lugar, PENDIENTES, pendientesDe } from "../src/web/pendientes/lista.js";

type Paridad = { funciones: Record<string, { comportamientos: Record<string, object> }> };

const leer = (ruta: string) => JSON.parse(readFileSync(new URL(ruta, import.meta.url), "utf8"));
const { funciones }: Paridad = leer("../paridad.json");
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

  it("no repite ninguna clave, y cada una tiene su sitio", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
    expect(PENDIENTES.filter((p) => p.lugares.length === 0)).toEqual([]);
  });

  it("no queda ningún formulario por pintar", () => {
    expect(leer("../src/web/pendientes/pantallas.json")).toEqual({});
  });
});

describe("según el perfil", () => {
  const claves = (lugar: Lugar, rol: "administrador" | "calidad" | "tecnico") =>
    pendientesDe(lugar, rol).map((p) => p.clave);

  it("el informe semanal solo se anuncia a quien lo recibe", () => {
    expect(claves("seguimiento", "tecnico")).toEqual(["aviso-diario"]);
    for (const rol of ["administrador", "calidad"] as const) {
      expect(claves("seguimiento", rol)).toEqual(["aviso-diario", "informe-semanal"]);
    }
  });
});
