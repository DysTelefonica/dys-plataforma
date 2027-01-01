import {
  CAMPOS_APLICACION,
  type CampoAplicacion,
  type DatosAplicacion,
  EFECTOS_APLICACION,
  type FichaAplicacion,
  normalizarAplicacion,
} from "../shared/aplicaciones";
import { SIN_DATOS } from "./ficha";

/** Los datos de la ficha con su nombre, en orden. No hay ninguna contraseña entre ellos. */
const CAMPOS: { campo: Exclude<keyof FichaAplicacion, "id">; etiqueta: string }[] = [
  { campo: "nombre", etiqueta: "Nombre" },
  { campo: "nombreCorto", etiqueta: "Nombre corto" },
  { campo: "titulo", etiqueta: "Título" },
  { campo: "ejecutable", etiqueta: "Ejecutable" },
  { campo: "archivoDatos", etiqueta: "Archivo de datos" },
  { campo: "carpeta", etiqueta: "Carpeta" },
  { campo: "carpetaTemporal", etiqueta: "Carpeta temporal" },
  { campo: "carpetaDocumentacion", etiqueta: "Carpeta de documentación" },
  { campo: "directorioIconos", etiqueta: "Directorio de iconos" },
  { campo: "directorioAyuda", etiqueta: "Directorio de ayuda" },
  { campo: "directorioRecursos", etiqueta: "Directorio de recursos" },
  { campo: "urlDirectorioIconos", etiqueta: "Dirección de los iconos de la aplicación" },
  { campo: "iconoArbol", etiqueta: "Icono para el árbol" },
  { campo: "icono", etiqueta: "Icono" },
  { campo: "iconoLanzadera", etiqueta: "Icono de la Lanzadera" },
  { campo: "comando", etiqueta: "Comando" },
  { campo: "funcionPublicacion", etiqueta: "Función de publicación" },
  { campo: "enPruebas", etiqueta: "En pruebas" },
  { campo: "enOficina", etiqueta: "En oficina" },
  { campo: "conIconoEnLanzadera", etiqueta: "Con icono en la Lanzadera" },
];

const legible = (valor: string | boolean | null): string =>
  typeof valor === "boolean" ? (valor ? "Sí" : "No") : (valor ?? SIN_DATOS);

/** Los datos de una aplicación tal como se enseñan, en orden. */
export const filasDeAplicacion = (f: FichaAplicacion): { etiqueta: string; valor: string }[] =>
  CAMPOS.map(({ campo, etiqueta }) => ({ etiqueta, valor: legible(f[campo]) }));

/** Los que se pueden modificar, con el mismo nombre y en el mismo orden que en la ficha. */
export const CAMPOS_EDITABLES = CAMPOS.filter(
  (c): c is { campo: CampoAplicacion; etiqueta: string } =>
    (CAMPOS_APLICACION as string[]).includes(c.campo),
);

/** Lo que cambiaría al guardar `valores`: cada dato con lo que había, lo nuevo y su efecto en Access, si lo tiene. */
export function cambiosDeAplicacion(anterior: DatosAplicacion, valores: DatosAplicacion) {
  const nuevo = normalizarAplicacion(valores);
  return CAMPOS_EDITABLES.filter(({ campo }) => nuevo[campo] !== anterior[campo]).map(
    ({ campo, etiqueta }) => ({
      campo,
      etiqueta,
      anterior: legible(anterior[campo]),
      nuevo: legible(nuevo[campo]),
      efecto: EFECTOS_APLICACION[campo],
    }),
  );
}
export type CambioDeAplicacion = ReturnType<typeof cambiosDeAplicacion>[number];

/** Solo se pregunta antes de guardar si algún dato cambiado tiene efecto en Access. */
export const pideConfirmacion = (cambios: CambioDeAplicacion[]): boolean =>
  cambios.some((c) => c.efecto !== undefined);
