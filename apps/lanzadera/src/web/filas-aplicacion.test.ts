import { describe, expect, it } from "vitest";
import {
  CAMPOS_APLICACION,
  type DatosAplicacion,
  EFECTOS_APLICACION,
  type FichaAplicacion,
  normalizarAplicacion,
  validarAplicacion,
} from "../shared/aplicaciones";
import { SIN_DATOS } from "./ficha";
import {
  CAMPOS_EDITABLES,
  cambiosDeAplicacion,
  filasDeAplicacion,
  pideConfirmacion,
} from "./filas-aplicacion";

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

const datos = normalizarAplicacion(ficha);

describe("CAMPOS_EDITABLES", () => {
  it("son los 15 datos que se modifican, con el nombre de la ficha, que es el de los mensajes del servidor", () => {
    expect(CAMPOS_EDITABLES.map((c) => c.campo)).toEqual(CAMPOS_APLICACION);
    expect(CAMPOS_EDITABLES).toHaveLength(15);
    const vacios = Object.fromEntries(CAMPOS_APLICACION.map((c) => [c, null])) as DatosAplicacion;
    const errores = validarAplicacion(vacios, vacios);
    for (const { campo, etiqueta } of CAMPOS_EDITABLES) {
      if (campo !== "carpetaDocumentacion") expect(errores[campo]).toContain(`«${etiqueta}»`);
    }
  });
});

describe("cambiosDeAplicacion y pideConfirmacion", () => {
  const con = (nuevo: Partial<DatosAplicacion>) =>
    cambiosDeAplicacion(datos, { ...datos, ...nuevo });

  it("no hay cambios con lo mismo, con otros espacios ni con un texto vacío donde no había valor", () => {
    expect(con({})).toEqual([]);
    expect(con({ nombre: ` ${datos.nombre} `, icono: "  " })).toEqual([]);
    expect(pideConfirmacion([])).toBe(false);
  });

  it("cada cambio lleva su nombre, el valor anterior, el nuevo y su efecto, en el orden de la ficha", () => {
    expect(con({ enOficina: true, carpetaTemporal: " tmp ", enPruebas: false })).toEqual([
      {
        campo: "carpetaTemporal",
        etiqueta: "Carpeta temporal",
        anterior: SIN_DATOS,
        nuevo: "tmp",
        efecto: EFECTOS_APLICACION.carpetaTemporal,
      },
      {
        campo: "enPruebas",
        etiqueta: "En pruebas",
        anterior: "Sí",
        nuevo: "No",
        efecto: undefined,
      },
      {
        campo: "enOficina",
        etiqueta: "En oficina",
        anterior: "No",
        nuevo: "Sí",
        efecto: EFECTOS_APLICACION.enOficina,
      },
    ]);
  });

  it.each(CAMPOS_APLICACION)("%s pide confirmación solo si tiene efecto en el Access", (campo) => {
    const valor = typeof datos[campo] === "boolean" ? !datos[campo] : true;
    const nuevo = ["enPruebas", "enOficina", "conIconoEnLanzadera"].includes(campo)
      ? valor
      : "otro";
    expect(pideConfirmacion(con({ [campo]: nuevo }))).toBe(campo in EFECTOS_APLICACION);
  });

  it("con un dato con efecto y otro sin él, pide confirmación", () => {
    expect(pideConfirmacion(con({ nombreCorto: "Otro", icono: "otro.ico" }))).toBe(true);
  });
});
