import type { FichaAplicacion } from "../shared/aplicaciones";
import { SIN_DATOS } from "./ficha";

/** Los datos de una aplicación tal como se enseñan, en orden. No hay ninguna contraseña entre ellos. */
export function filasDeAplicacion(f: FichaAplicacion): { etiqueta: string; valor: string }[] {
  const texto = (valor: string | null) => valor ?? SIN_DATOS;
  const siNo = (valor: boolean | null) => (valor === null ? SIN_DATOS : valor ? "Sí" : "No");
  return [
    { etiqueta: "Nombre", valor: texto(f.nombre) },
    { etiqueta: "Nombre corto", valor: texto(f.nombreCorto) },
    { etiqueta: "Título", valor: texto(f.titulo) },
    { etiqueta: "Ejecutable", valor: texto(f.ejecutable) },
    { etiqueta: "Archivo de datos", valor: texto(f.archivoDatos) },
    { etiqueta: "Carpeta", valor: texto(f.carpeta) },
    { etiqueta: "Carpeta temporal", valor: texto(f.carpetaTemporal) },
    { etiqueta: "Carpeta de documentación", valor: texto(f.carpetaDocumentacion) },
    { etiqueta: "Directorio de iconos", valor: texto(f.directorioIconos) },
    { etiqueta: "Directorio de ayuda", valor: texto(f.directorioAyuda) },
    { etiqueta: "Directorio de recursos", valor: texto(f.directorioRecursos) },
    { etiqueta: "Dirección de los iconos de la aplicación", valor: texto(f.urlDirectorioIconos) },
    { etiqueta: "Icono para el árbol", valor: texto(f.iconoArbol) },
    { etiqueta: "Icono", valor: texto(f.icono) },
    { etiqueta: "Icono de la Lanzadera", valor: texto(f.iconoLanzadera) },
    { etiqueta: "Comando", valor: texto(f.comando) },
    { etiqueta: "Función de publicación", valor: texto(f.funcionPublicacion) },
    { etiqueta: "En pruebas", valor: siNo(f.enPruebas) },
    { etiqueta: "En oficina", valor: siNo(f.enOficina) },
    { etiqueta: "Con icono en la Lanzadera", valor: siNo(f.conIconoEnLanzadera) },
  ];
}
