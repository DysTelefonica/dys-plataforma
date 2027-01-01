import { describe, expect, it } from "vitest";
import { consultaPeticionesSchema } from "../../shared/peticiones";
import {
  avisoDeFechas,
  escribirFiltros,
  leerFiltros,
  numeroDeFiltros,
  rutaExcelPeticiones,
  rutaPeticiones,
} from "./filtros";

const leer = (busqueda: string) => leerFiltros(new URLSearchParams(busqueda));
const escribir = (busqueda: string) => escribirFiltros(leer(busqueda)).toString();

const COMPLETA =
  "expediente=412&fechaDesde=2026-12-19&fechaHasta=2026-12-26&pagina=2&responsableCalidad=900002&resultado=APROBADA&subsuministrador=3&vinculacion=PENDIENTE";

describe("filtros de las peticiones en la dirección", () => {
  it("lee todos los filtros y los vuelve a escribir igual", () => {
    expect(leer(COMPLETA)).toEqual({
      subsuministrador: 3,
      expediente: 412,
      fechaDesde: "2026-12-19",
      fechaHasta: "2026-12-26",
      resultado: "APROBADA",
      vinculacion: "PENDIENTE",
      responsableCalidad: 900002,
      pagina: 2,
    });
    expect(escribir(COMPLETA)).toBe(COMPLETA);
  });

  it("no escribe los filtros vacíos ni la primera página", () => {
    expect(escribir("")).toBe("");
    expect(escribir("expediente=&fechaDesde=&fechaHasta=&resultado=&vinculacion=&pagina=1")).toBe(
      "",
    );
  });

  it("descarta cada valor no válido y lo desconocido, y conserva el resto", () => {
    expect(
      escribir(
        "subsuministrador=x&expediente=0&fechaDesde=2026-02-30&fechaHasta=26/12/2026&resultado=OTRO&vinculacion=si&pagina=-1&q=nemo&responsableCalidad=900004",
      ),
    ).toBe("responsableCalidad=900004");
  });

  it("cuenta los filtros puestos, y la página no es uno", () => {
    expect(numeroDeFiltros(leer("pagina=2"))).toBe(0);
    expect(numeroDeFiltros(leer("fechaHasta=2026-12-26&pagina=2"))).toBe(1);
    expect(numeroDeFiltros(leer(COMPLETA))).toBe(7);
  });

  it("un intervalo al revés se conserva, con el aviso del Access", () => {
    const alReves = leer("fechaDesde=2026-12-26&fechaHasta=2026-12-19");
    expect(escribirFiltros(alReves).toString()).toBe("fechaDesde=2026-12-26&fechaHasta=2026-12-19");
    expect(avisoDeFechas(alReves, true)).toBe(
      "La fecha desde del filtro no puede ser posterior a la fecha hasta.",
    );
  });

  it("una fecha que el navegador no entiende tiene su propio aviso", () => {
    expect(avisoDeFechas(leer(""), false)).toBe(
      "Las fechas del filtro deben ser fechas válidas o quedar vacías.",
    );
  });

  it.each(["", "fechaDesde=2026-12-22", "fechaDesde=2026-12-22&fechaHasta=2026-12-22"])(
    "no avisa con «%s»",
    (b) => expect(avisoDeFechas(leer(b), true)).toBeUndefined(),
  );

  it("el Excel se pide con los mismos filtros, sin la página", () => {
    expect(rutaExcelPeticiones(leer(COMPLETA))).toBe(
      `/api/peticiones/exportar.xlsx?${COMPLETA.replace("&pagina=2", "")}`,
    );
  });

  it.each(["", COMPLETA])("el servidor admite lo que se pide con «%s»", (b) => {
    const url = new URL(rutaPeticiones(leer(b)), "http://condor.invalid");
    expect(url.pathname).toBe("/api/peticiones");
    const { porPagina, ...pedidos } = consultaPeticionesSchema.parse(
      Object.fromEntries(url.searchParams),
    );
    expect(porPagina).toBe(25);
    expect(pedidos).toEqual(leer(b));
  });
});
