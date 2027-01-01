import { expect, it } from "vitest";
import { esActual, seccionesParaRol } from "./secciones";

const PENDIENTES = "/solicitudes?soloPendientes=true";

it.each([
  ["administrador", "Solicitudes"],
  ["calidad", "Solicitudes"],
  ["tecnico", "Mis solicitudes"],
] as const)("%s abre la lista con «%s» y las pendientes con «Tareas pendientes»", (rol, nombre) => {
  const abiertas = seccionesParaRol(rol).filter((e) => e.ruta);
  expect(abiertas.map((e) => [e.nombre, e.ruta])).toEqual([
    [nombre, "/solicitudes"],
    ["Tareas pendientes", PENDIENTES],
  ]);
});

it("marca una sola entrada: la de las pendientes solo con ese filtro", () => {
  const actuales = (camino: string, busqueda: string) =>
    ["/solicitudes", PENDIENTES].filter((ruta) => esActual(ruta, camino, busqueda));
  expect(actuales("/solicitudes", "?q=x")).toEqual(["/solicitudes"]);
  expect(actuales("/solicitudes", "?q=x&soloPendientes=true")).toEqual([PENDIENTES]);
  expect(actuales("/solicitudes", "?soloPendientes=false")).toEqual(["/solicitudes"]);
  expect(actuales("/ayuda", "")).toEqual([]);
});

it("con una ficha abierta sigue marcada la lista de la que viene", () => {
  const actuales = (busqueda: string) =>
    ["/solicitudes", PENDIENTES].filter((ruta) => esActual(ruta, "/solicitudes/1001", busqueda));
  expect(actuales("")).toEqual(["/solicitudes"]);
  expect(actuales("?soloPendientes=true")).toEqual([PENDIENTES]);
});
