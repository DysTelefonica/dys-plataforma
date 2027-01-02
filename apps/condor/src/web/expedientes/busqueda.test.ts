import { expect, it } from "vitest";
import { consultaExpedientesSchema } from "../../shared/expedientes";
import { escribirFiltros, leerFiltros, rutaApi } from "../registros/filtros";
import { BUSQUEDA } from "./busqueda";

const leer = (busqueda: string) => leerFiltros(BUSQUEDA, new URLSearchParams(busqueda));
const TODOS = "jefeProyecto=900003&pagina=2&q=prueba+0412&responsableCalidad=900002";

it.each(["", TODOS])("«%s» se lee, se escribe igual y el servidor lo admite", (busqueda) => {
  expect(escribirFiltros(leer(busqueda)).toString()).toBe(busqueda);
  const url = new URL(rutaApi(BUSQUEDA, leer(busqueda)), "http://condor.invalid");
  expect(url.pathname).toBe("/api/expedientes");
  const pedido = Object.fromEntries(url.searchParams);
  expect(pedido).toEqual({ ...leer(busqueda), porPagina: "25" });
  expect(consultaExpedientesSchema.safeParse(pedido).success).toBe(true);
});

it("descarta cada valor no válido y lo desconocido, y conserva el resto", () => {
  expect(leer(`q=${"x".repeat(121)}&responsableCalidad=x&pagina=0&otro=1&jefeProyecto=7`)).toEqual({
    jefeProyecto: "7",
  });
});
