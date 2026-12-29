import type { NombreIcono } from "./Icon";

/** Navigation entries shared by the sidebar menu and the home cards. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  /** Only entries already implemented carry a route. */
  ruta?: string;
};

export const CONSULTA_SEGURIDAD: readonly Entrada[] = [
  {
    nombre: "Buscador unificado",
    descripcion:
      "Busque registros en los 21 tipos de Seguridad por texto, fechas o entidades jurídicas.",
    icono: "search",
    ruta: "/buscador",
  },
  {
    nombre: "Búsqueda avanzada por tipo",
    descripcion:
      "Seleccione un tipo de registro para filtrar por sus campos específicos y exportar a Excel.",
    icono: "layers",
    ruta: "/buscador?modo=avanzada",
  },
  {
    nombre: "Registros con relaciones",
    descripcion: "Explore vínculos entre proyectos, personas, instalaciones y autorizaciones.",
    icono: "book",
  },
  {
    nombre: "Anexos inalcanzables",
    descripcion: "Revise documentación referenciada cuya ruta de archivo no está accesible.",
    icono: "alert",
  },
];
