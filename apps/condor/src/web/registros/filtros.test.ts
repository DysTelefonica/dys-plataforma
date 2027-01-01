import { describe, expect, it } from "vitest";
import { CAMBIOS, ERRORES } from "./definiciones";
import { avisoDe, escribirFiltros, hayFiltros, leerFiltros, rutaApi } from "./filtros";

const leer = (busqueda: string, registro: typeof CAMBIOS | typeof ERRORES = CAMBIOS) =>
  leerFiltros(registro, new URLSearchParams(busqueda));
const escribir = (busqueda: string, registro: typeof CAMBIOS | typeof ERRORES = CAMBIOS) =>
  escribirFiltros(leer(busqueda, registro)).toString();

const DE_CAMBIOS = "pagina=2&registro=1004&tabla=tbSolicitudes&usuario=Persona+Prueba02";
const DE_ERRORES =
  "modulo=WorkflowServicio&pagina=2&procedimiento=100%25_&usuario=Persona+Prueba02";

describe("filtros de los registros en la dirección", () => {
  it.each([
    ["cambios", CAMBIOS, DE_CAMBIOS],
    ["errores", ERRORES, DE_ERRORES],
  ] as const)(
    "los de %s se leen, se escriben igual y el servidor los admite",
    (nombre, r, todos) => {
      expect(escribir(todos, r)).toBe(todos);
      for (const busqueda of ["", todos]) {
        const url = new URL(rutaApi(r, leer(busqueda, r)), "http://condor.invalid");
        expect(url.pathname).toBe(`/api/registros/${nombre}`);
        const pedido = Object.fromEntries(url.searchParams);
        expect(r.consulta.safeParse(pedido).success).toBe(true);
        expect(pedido).toEqual({ ...leer(busqueda, r), porPagina: "25" });
      }
    },
  );

  it("no escribe los filtros vacíos ni la primera página", () => {
    expect(escribir("usuario=&tabla=&registro=&pagina=1")).toBe("");
    expect(rutaApi(CAMBIOS, leer("usuario="))).toBe("/api/registros/cambios?porPagina=25");
  });

  it("descarta lo que no vale y lo que es del otro registro", () => {
    expect(
      escribir(`usuario=${"x".repeat(121)}&modulo=a&otro=1&porPagina=3&pagina=0&tabla=t`),
    ).toBe("tabla=t");
    expect(escribir("registro=7&tabla=t&modulo=m", ERRORES)).toBe("modulo=m");
  });

  it("conserva los espacios de un valor guardado: el servidor lo compara entero", () => {
    expect(leer("usuario=Persona+Prueba08+")).toEqual({ usuario: "Persona Prueba08 " });
  });

  it("la página no es un filtro", () => {
    expect(hayFiltros(leer("pagina=2"))).toBe(false);
    expect(hayFiltros(leer("registro=7"))).toBe(true);
  });

  it.each(["x", "0", "-3", "7,5", "1.004", "2147483648"])(
    "el ID Registro «%s» se conserva y se explica",
    (registro) => {
      const filtros = leer(new URLSearchParams({ registro }).toString());
      expect(filtros).toEqual({ registro });
      expect(avisoDe(CAMBIOS, filtros)).toBe(
        "Escriba un número entero entre 1 y 2147483647, solo con cifras.",
      );
    },
  );

  it("no avisa de un número correcto, ni sin él, ni en los errores", () => {
    expect(avisoDe(CAMBIOS, leer("registro=2147483647"))).toBeUndefined();
    expect(avisoDe(CAMBIOS, leer(""))).toBeUndefined();
    expect(avisoDe(ERRORES, leer("procedimiento=x", ERRORES))).toBeUndefined();
  });
});
