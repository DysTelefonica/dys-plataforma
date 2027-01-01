import { describe, expect, it } from "vitest";
import { consultaSolicitudesSchema } from "../../shared/solicitudes";
import {
  escribirFiltros,
  leerFiltros,
  numeroDeFiltros,
  rutaExcelSolicitudes,
  rutaSolicitudes,
} from "./filtros";

const leer = (busqueda: string, rol: "calidad" | "tecnico" = "calidad") =>
  leerFiltros(new URLSearchParams(busqueda), rol);
const escribir = (busqueda: string) => escribirFiltros(leer(busqueda)).toString();

const COMPLETA =
  "estado=3%2C8&pagina=2&q=conector&responsableCalidad=900002&responsableTecnico=900003&soloMias=true&suministrador=1&tipo=PC_SUB";

describe("filtros de la lista en la dirección", () => {
  it("lee todos los filtros y los vuelve a escribir igual", () => {
    expect(leer(COMPLETA)).toEqual({
      q: "conector",
      soloPendientes: false,
      soloMias: true,
      tipo: "PC_SUB",
      estado: [3, 8],
      responsableTecnico: 900003,
      responsableCalidad: 900002,
      suministrador: 1,
      pagina: 2,
    });
    expect(escribir(COMPLETA)).toBe(COMPLETA);
  });

  it("no escribe los filtros vacíos ni la primera página", () => {
    expect(escribir("")).toBe("");
    expect(escribir("q=++&tipo=&estado=&soloPendientes=false&soloMias=false&pagina=1")).toBe("");
    expect(escribirFiltros({ ...leer(""), estado: [] }).toString()).toBe("");
  });

  it("descarta cada valor no válido y lo desconocido, y conserva el resto", () => {
    expect(
      escribir("tipo=OTRO&estado=x&suministrador=0&pagina=-1&soloMias=1&sel=7&q=conector"),
    ).toBe("q=conector");
  });

  it("«solo pendientes» quita el estado, como el Access", () => {
    expect(leer("soloPendientes=true&estado=3").estado).toBeUndefined();
    expect(escribirFiltros({ ...leer("estado=3"), soloPendientes: true }).toString()).toBe(
      "soloPendientes=true",
    );
  });

  it("para el Técnico solo cuentan el texto, los pendientes y la página", () => {
    expect(escribirFiltros(leer(`${COMPLETA}&soloPendientes=true`, "tecnico")).toString()).toBe(
      "pagina=2&q=conector&soloPendientes=true",
    );
  });

  it("cuenta los filtros puestos: la página no es un filtro y varios estados son uno", () => {
    expect(numeroDeFiltros(leer("pagina=2"))).toBe(0);
    expect(numeroDeFiltros(leer("soloPendientes=true"))).toBe(1);
    expect(numeroDeFiltros(leer(COMPLETA))).toBe(7);
  });

  it("el Excel se pide con los mismos filtros, sin la página", () => {
    expect(rutaExcelSolicitudes(leer(COMPLETA))).toBe(
      `/api/solicitudes/exportar.xlsx?${COMPLETA.replace("&pagina=2", "")}`,
    );
  });

  it.each(["", COMPLETA, "soloPendientes=true"])(
    "el servidor admite lo que se pide con «%s»",
    (b) => {
      const url = new URL(rutaSolicitudes(leer(b)), "http://condor.invalid");
      expect(url.pathname).toBe("/api/solicitudes");
      const { porPagina, ...pedidos } = consultaSolicitudesSchema.parse(
        Object.fromEntries(url.searchParams),
      );
      expect(porPagina).toBe(25);
      expect(pedidos).toEqual(leer(b));
    },
  );
});
