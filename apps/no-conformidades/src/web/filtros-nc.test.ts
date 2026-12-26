import { describe, expect, it } from "vitest";
import type { OpcionesNc } from "../shared/nc-proyecto";
import { fecha } from "./definir-busqueda";
import { BUSQUEDA_NC, conmigo } from "./filtros-nc";

const { aBusqueda, aPeticion, filtros: FILTROS, leer: leerBusqueda, textoDe } = BUSQUEDA_NC;

const INICIAL: OpcionesNc["inicial"] = { estado: "Abiertas", jefe: 1 };
const OPCIONES: OpcionesNc = {
  codigos: ["NC0001"],
  expedientes: [{ id: 1, nombre: "PRUEBA UNO", titulo: "Expediente de prueba 1" }],
  juridicas: ["Jurídica Prueba A"],
  tipos: [{ id: 1, nombre: "Tipo de prueba 1" }],
  calidad: [{ id: 3, nombre: "Persona Prueba03" }],
  jefes: [{ id: 1, nombre: "Persona Prueba01" }],
  inicial: INICIAL,
};
const DEFECTO = { sort: "apertura", dir: "desc", page: 1, size: 50 };
const leer = (texto: string, inicial?: OpcionesNc["inicial"]) =>
  leerBusqueda(new URLSearchParams(texto), inicial);

describe("la búsqueda en la dirección", () => {
  it("sin nada en la dirección, empieza con los filtros iniciales, cuando se saben", () => {
    expect(leer("", INICIAL)).toEqual({ consulta: { ...INICIAL, ...DEFECTO }, invalida: false });
    expect(leer("")).toEqual({ consulta: undefined, invalida: false });
  });

  it("quitarlos todos se distingue de no haber elegido: al recargar no vuelven", () => {
    const vacia = aBusqueda({ ...DEFECTO, estado: undefined, jefe: undefined }).toString();
    expect(vacia).toBe("estado=todos");
    expect(leer(vacia, INICIAL)).toEqual({ consulta: DEFECTO, invalida: false });
  });

  it("filtros, orden y página van y vuelven; lo que es por defecto no se escribe", () => {
    const texto = "q=v%C3%A1lvula&estado=Cerrada&jefe=2&sort=codigo&dir=asc&page=3&size=5";
    const { consulta } = leer(texto, INICIAL);
    expect(consulta).toEqual({
      q: "válvula",
      estado: "Cerrada",
      jefe: 2,
      sort: "codigo",
      dir: "asc",
      page: 3,
      size: 5,
    });
    expect(aBusqueda(consulta ?? {}).toString()).toBe(texto);
    expect(aBusqueda({ ...INICIAL, ...DEFECTO }).toString()).toBe("estado=Abiertas&jefe=1");
  });

  it("a la API no le llega la marca de «todos quitados»", () => {
    expect(aPeticion(leer("estado=todos", INICIAL).consulta ?? {}).toString()).toBe("");
    expect(aPeticion(leer("estado=todos&q=a").consulta ?? {}).toString()).toBe("q=a");
  });

  it.each(["estado=OTRO", "otra=1", "page=0", "jefe=Persona"])(
    "si no es válida (%s), lo dice y empieza con los iniciales",
    (texto) => {
      expect(leer(texto, INICIAL)).toEqual({
        consulta: { ...INICIAL, ...DEFECTO },
        invalida: true,
      });
    },
  );
});

describe("los filtros", () => {
  it("cada chip dice el valor que se lee en la lista, no el identificador", () => {
    expect(textoDe("estado", "Abiertas", OPCIONES)).toBe("Abiertas");
    expect(textoDe("estado", "ENEJECUCION", OPCIONES)).toBe("En ejecución");
    expect(textoDe("expediente", 1, OPCIONES)).toBe("PRUEBA UNO · Expediente de prueba 1");
    expect(textoDe("calidad", 3, OPCIONES)).toBe("Persona Prueba03");
    expect(textoDe("requiereControl", "si", OPCIONES)).toBe("Sí");
    expect(textoDe("q", "válvula", OPCIONES)).toBe("válvula");
    // Una NC borrada no está en la lista de códigos, pero se puede filtrar por ella.
    expect(textoDe("codigo", "NC0015", OPCIONES)).toBe("NC0015");
  });

  it("los de sí o no solo ofrecen esas dos", () => {
    for (const clave of ["requiereControl", "controlDescrito", "cerrada"] as const) {
      expect(FILTROS[clave].valores?.(OPCIONES).map((v) => v.texto)).toEqual(["Sí", "No"]);
    }
  });

  it("quien no está en la lista de jefes de proyecto se ve por su nombre", () => {
    const sinMi = { ...OPCIONES, jefes: [] };
    expect(textoDe("jefe", 1, conmigo(sinMi, "Persona Prueba08"))).toBe("Persona Prueba08");
    expect(conmigo(OPCIONES, "Persona Prueba08")).toEqual(OPCIONES);
  });
});

it("las fechas, dd/mm/aaaa; sin fecha, nada", () => {
  expect([fecha("2026-02-01"), fecha(null)]).toEqual(["01/02/2026", ""]);
});
