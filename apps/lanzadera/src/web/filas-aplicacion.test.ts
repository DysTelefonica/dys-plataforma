import { describe, expect, it } from "vitest";
import type { FichaAplicacion } from "../shared/aplicaciones";
import { SIN_DATOS } from "./ficha";
import { filasDeAplicacion } from "./filas-aplicacion";

const ficha: FichaAplicacion = {
  id: 7,
  nombre: "Aplicación de prueba",
  nombreCorto: "Prueba",
  titulo: "Título de prueba",
  ejecutable: "prueba.exe",
  archivoDatos: null,
  carpeta: "carpeta/de/prueba",
  carpetaTemporal: null,
  carpetaDocumentacion: null,
  directorioIconos: null,
  directorioAyuda: null,
  directorioRecursos: null,
  urlDirectorioIconos: null,
  iconoArbol: null,
  icono: null,
  iconoLanzadera: null,
  comando: "ejecutar --prueba",
  funcionPublicacion: null,
  enPruebas: true,
  enOficina: false,
  conIconoEnLanzadera: null,
};

describe("filasDeAplicacion", () => {
  it("lleva todos los datos de la ficha, en orden, sin nada de contraseña", () => {
    const etiquetas = filasDeAplicacion(ficha).map((f) => f.etiqueta);
    expect(etiquetas).toEqual([
      "Nombre",
      "Nombre corto",
      "Título",
      "Ejecutable",
      "Archivo de datos",
      "Carpeta",
      "Carpeta temporal",
      "Carpeta de documentación",
      "Directorio de iconos",
      "Directorio de ayuda",
      "Directorio de recursos",
      "Dirección de los iconos de la aplicación",
      "Icono para el árbol",
      "Icono",
      "Icono de la Lanzadera",
      "Comando",
      "Función de publicación",
      "En pruebas",
      "En oficina",
      "Con icono en la Lanzadera",
    ]);
    expect(etiquetas.join(" ")).not.toMatch(/contrase|pass/i);
  });

  it("enseña los textos tal cual, «Sí» y «No» en los indicadores y «Sin datos» si falta el valor", () => {
    const valor = (etiqueta: string) =>
      filasDeAplicacion(ficha).find((f) => f.etiqueta === etiqueta)?.valor;
    expect(valor("Nombre")).toBe("Aplicación de prueba");
    expect(valor("Carpeta")).toBe("carpeta/de/prueba");
    expect(valor("Comando")).toBe("ejecutar --prueba");
    expect(valor("En pruebas")).toBe("Sí");
    expect(valor("En oficina")).toBe("No");
    expect(valor("Con icono en la Lanzadera")).toBe(SIN_DATOS);
    expect(valor("Archivo de datos")).toBe(SIN_DATOS);
    expect(valor("Función de publicación")).toBe(SIN_DATOS);
  });
});
