import type { NombreIcono } from "./Icon";

/** Navigation entries shared by the sidebar menu and the home cards. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  ruta: string;
};

export const RUTA_INALCANZABLES = "/anexos-inalcanzables";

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
    descripcion:
      "Consulte los registros vinculados entre sí, revise sus relaciones y adjuntos y exporte listados a Excel.",
    icono: "book",
    ruta: "/relaciones",
  },
  {
    nombre: "Anexos inalcanzables",
    descripcion:
      "Compruebe bajo demanda qué documentos adjuntos no están accesibles en el almacén y exporte el informe.",
    icono: "alert",
    ruta: RUTA_INALCANZABLES,
  },
];
