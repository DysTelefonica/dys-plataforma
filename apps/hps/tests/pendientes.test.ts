import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRESETS_WEB } from "../src/web/consultas.js";
import { type Contexto, PENDIENTES, pendientesDe } from "../src/web/pendientes/lista.js";

type Paridad = { funciones: Record<string, { comportamientos: Record<string, object> }> };

const paridad: Paridad = JSON.parse(
  readFileSync(new URL("../paridad.json", import.meta.url), "utf8"),
);
const ids = Object.keys(paridad.funciones);
const falta = (id: string) =>
  Object.values(paridad.funciones[id]?.comportamientos ?? {}).some((c) => "pendiente" in c);
const anunciadas = new Set<string>(PENDIENTES.flatMap((p) => p.con));
// Read as text: the menu module belongs to the web build, not to the one of these tests.
const menu = readFileSync(new URL("../src/web/secciones.ts", import.meta.url), "utf8");
const paginas = [...menu.matchAll(/pagina: "([a-z-]+)"/g)].map((m) => m[1] as string);

describe("la lista de pendientes y paridad.json", () => {
  it("tiene todas las capacidades a las que les falta algo", () => {
    expect(ids.filter((id) => falta(id) && !anunciadas.has(id))).toEqual([]);
  });

  it("no anuncia una capacidad ya hecha ni una que no existe", () => {
    expect([...anunciadas].filter((id) => !ids.includes(id) || !falta(id))).toEqual([]);
  });

  it("no repite ninguna clave", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("cada pantalla de una sección pendiente tiene su entrada de menú, y al revés", () => {
    const propios = ["inicio", "menu-alertas"];
    const enLaLista = new Set(
      PENDIENTES.flatMap((p) => p.lugares).filter(
        (l) => !propios.includes(l) && !l.startsWith("consultas-"),
      ),
    );
    expect([...enLaLista].sort()).toEqual([...paginas].sort());
  });

  it("en una pantalla de sección, todo lleva el nombre de su apartado", () => {
    const enPagina = new Set<string>(paginas);
    const sinApartado = PENDIENTES.filter(
      (p) => p.lugares.some((l) => enPagina.has(l)) && !p.grupo,
    );
    expect(sinApartado.map((p) => p.clave)).toEqual([]);
  });

  it("solo nombra consultas que existen", () => {
    const presets = new Set<string>(PRESETS_WEB.map((p) => p.id));
    expect(PENDIENTES.flatMap((p) => p.presets ?? []).filter((p) => !presets.has(p))).toEqual([]);
  });
});

const claves = (contexto: Contexto) => pendientesDe(contexto).map((p) => p.clave);

describe("según el perfil, como en el Access", () => {
  it("Calidad no ve las altas, bajas ni cambios", () => {
    expect(claves({ lugar: "consultas-acciones", rol: "administrador" })).toEqual([
      "abrir-ficha",
      "abrir-anexos",
      "alta-persona-lista",
      "eliminar-persona",
      "excel-completo",
    ]);
    expect(claves({ lugar: "consultas-acciones", rol: "calidad" })).toEqual([
      "abrir-ficha",
      "abrir-anexos",
      "excel-completo",
    ]);
    expect(claves({ lugar: "historico", rol: "calidad" })).toEqual([
      "historicos-lista",
      "historicos-excel",
      "historico-datos",
      "historico-anexos",
    ]);
  });

  it("cada consulta enseña solo lo que le falta a sus parámetros", () => {
    const parametros = (preset: Contexto["preset"]) =>
      claves({ lugar: "consultas-parametros", rol: "calidad", preset });
    expect(parametros("expediente")).toEqual(["lista-expedientes"]);
    expect(parametros("indicadores")).toEqual([]);
    expect(parametros("estado")).toEqual([
      "lista-expedientes",
      "lista-dni",
      "lista-especialidades",
      "lista-empresas",
    ]);
  });
});
