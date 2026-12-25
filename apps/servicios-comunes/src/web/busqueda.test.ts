import { describe, expect, it } from "vitest";
import type { AplicacionVisible } from "../shared/me";
import { RETIRADAS, TODAS } from "./aplicacionElegida";
import {
  coincideTexto,
  parsearBusqueda,
  repositorioDeBusqueda,
  resolverBusqueda,
} from "./busqueda";

describe("parsearBusqueda", () => {
  it("un texto en blanco es una búsqueda vacía", () => {
    expect(parsearBusqueda("   ")).toEqual({ tipo: "vacia" });
  });

  it.each(["DES-12", "des-0012", "DES12", " des-0012 "])("reconoce el código %j", (q) => {
    expect(parsearBusqueda(q)).toEqual({ tipo: "codigo", id: 12 });
  });

  it("reconoce propietario/repo#n y lo lleva a minúsculas", () => {
    expect(parsearBusqueda("Organizacion-Prueba/Paquetes.Comunes#215")).toEqual({
      tipo: "vinculo",
      repositorio: "organizacion-prueba/paquetes.comunes",
      numero: 215,
    });
  });

  it("un número con # o suelto es un número a la espera de saber el repositorio", () => {
    expect(parsearBusqueda("#215")).toEqual({
      tipo: "numero",
      numero: 215,
      almohadilla: true,
      texto: "#215",
    });
    expect(parsearBusqueda(" 215 ")).toEqual({
      tipo: "numero",
      numero: 215,
      almohadilla: false,
      texto: "215",
    });
    expect(parsearBusqueda("0").tipo).toBe("texto");
    expect(parsearBusqueda("99999999999").tipo).toBe("texto");
  });

  it("un repositorio mal formado o un número fuera de rango es texto, no un vínculo", () => {
    expect(parsearBusqueda("sin-barra#5").tipo).toBe("texto");
    expect(parsearBusqueda("a/b#0").tipo).toBe("texto");
    expect(parsearBusqueda("a/b#99999999999").tipo).toBe("texto");
  });

  it("el resto es texto, sin acentos ni mayúsculas, palabra a palabra", () => {
    expect(parsearBusqueda("Etiquetas  Códigos")).toEqual({
      tipo: "texto",
      palabras: ["etiquetas", "codigos"],
    });
  });
});

describe("coincideTexto", () => {
  const tarea = {
    titulo: "Etiquetas con código de barras",
    autor: "Persona Prueba01",
    solicitantes: ["Persona Prueba02"],
    resolutores: ["Equipo Desarrollo"],
    codigo: "DES-0006",
    pantalla: "Listado de bienes",
  };

  it("exige todas las palabras, en cualquier campo y sin acentos", () => {
    expect(coincideTexto(tarea, "Inventario", ["codigo", "barras"])).toBe(true);
    expect(coincideTexto(tarea, "Inventario", ["inventario", "persona"])).toBe(true);
    expect(coincideTexto(tarea, "Inventario", ["listado", "des-0006"])).toBe(true);
    expect(coincideTexto(tarea, "Inventario", ["codigo", "nominas"])).toBe(false);
  });

  it("también busca entre quienes solicitan y quienes resuelven", () => {
    expect(coincideTexto(tarea, "Inventario", ["prueba02"])).toBe(true);
    expect(coincideTexto(tarea, "Inventario", ["equipo", "desarrollo"])).toBe(true);
  });
});

const APPS = [
  { clave: "alfa", nombre: "Alfa", repositorio: "org-ejemplo/repo-alfa" },
  { clave: "beta", nombre: "Beta", repositorio: "org-ejemplo/repo-beta" },
  { clave: "gamma", nombre: "Gamma", repositorio: "org-ejemplo/repo-alfa" },
];

describe("repositorioDeBusqueda: de qué repositorio es un número suelto", () => {
  it("con una aplicación elegida, el de esa aplicación", () => {
    expect(repositorioDeBusqueda(APPS, "beta")).toBe("org-ejemplo/repo-beta");
    expect(repositorioDeBusqueda(APPS, "gamma")).toBe("org-ejemplo/repo-alfa");
  });

  it("con todas, el repositorio solo si es el mismo para todas", () => {
    expect(repositorioDeBusqueda(APPS, TODAS)).toBeUndefined();
    expect(
      repositorioDeBusqueda([APPS[0] as AplicacionVisible, APPS[2] as AplicacionVisible], TODAS),
    ).toBe("org-ejemplo/repo-alfa");
    expect(repositorioDeBusqueda([APPS[1] as AplicacionVisible], TODAS)).toBe(
      "org-ejemplo/repo-beta",
    );
  });

  it("sin aplicaciones, con las retiradas o con una clave que no está, no hay repositorio", () => {
    expect(repositorioDeBusqueda([], TODAS)).toBeUndefined();
    expect(repositorioDeBusqueda([APPS[0] as AplicacionVisible], RETIRADAS)).toBeUndefined();
    expect(repositorioDeBusqueda(APPS, "otra")).toBeUndefined();
  });
});

describe("resolverBusqueda", () => {
  it("un número con o sin # se vuelve una búsqueda por issue o PR del repositorio conocido", () => {
    for (const q of ["#215", "215"]) {
      expect(resolverBusqueda(parsearBusqueda(q), "org-ejemplo/repo-alfa")).toEqual({
        tipo: "vinculo",
        repositorio: "org-ejemplo/repo-alfa",
        numero: 215,
      });
    }
  });

  it("sin repositorio, #n sigue pidiendo el repositorio y un número suelto se busca como texto", () => {
    expect(resolverBusqueda(parsearBusqueda("#215"), undefined)).toMatchObject({ tipo: "numero" });
    expect(resolverBusqueda(parsearBusqueda("215"), undefined)).toEqual({
      tipo: "texto",
      palabras: ["215"],
    });
    expect(resolverBusqueda(parsearBusqueda("0215"), undefined)).toEqual({
      tipo: "texto",
      palabras: ["0215"],
    });
  });

  it("deja igual todo lo que no es un número", () => {
    for (const q of ["DES-12", "org/repo#5", "etiquetas", ""]) {
      const b = parsearBusqueda(q);
      expect(resolverBusqueda(b, "org-ejemplo/repo-alfa")).toEqual(b);
    }
  });
});
