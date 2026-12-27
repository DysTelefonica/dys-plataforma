import type { Contador } from "../shared/seguimiento";
import type { NombreIcono } from "./Icon";

/** Las opciones de las dos áreas: las del menú lateral y las de las tarjetas del inicio. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  /** Lo que dice su tarjeta en el inicio. */
  descripcion?: string;
  /** El menú de técnicos del Access no la tiene. */
  restringida?: true;
  /** Solo las que ya están construidas. */
  ruta?: string;
  /** Cuál de los dos contadores lleva. */
  contador?: keyof Contador;
};

// Los menús del Access.
export const PROYECTOS: Entrada[] = [
  {
    nombre: "Buscar no conformidad",
    descripcion: "Por código, expediente, estado o responsable",
    icono: "search",
    ruta: "/proyecto",
  },
  {
    nombre: "Nueva no conformidad",
    descripcion: "Con su expediente, sus responsables y su control de eficacia",
    icono: "plus",
    restringida: true,
    ruta: "/nueva",
  },
  { nombre: "Seguimiento", icono: "batch", ruta: "/seguimiento", contador: "proyecto" },
  {
    nombre: "Tipos",
    descripcion: "Los que se eligen en «Tipología»",
    icono: "layers",
    restringida: true,
    ruta: "/tipos",
  },
  {
    nombre: "Informe indicador",
    descripcion: "Los cuatro de cada semestre, con su Excel",
    icono: "file",
    restringida: true,
    ruta: "/indicadores",
  },
];
export const AUDITORIAS: Entrada[] = [
  {
    nombre: "Buscar auditorías",
    descripcion: "Internas y externas, con sus documentos",
    icono: "search",
    ruta: "/auditorias",
  },
  {
    nombre: "Buscar NC auditorías",
    descripcion: "Por auditoría, estado o responsable",
    icono: "search",
    ruta: "/nc-auditoria",
  },
  {
    nombre: "Seguimiento",
    icono: "batch",
    ruta: "/seguimiento-auditorias",
    contador: "auditoria",
  },
  {
    nombre: "Nueva auditoría",
    descripcion: "Interna o externa, con sus fechas",
    icono: "plus",
    ruta: "/nueva-auditoria",
  },
  {
    nombre: "Nueva NC de auditoría",
    descripcion: "Con su auditoría, su punto de la norma y su responsable",
    icono: "plus",
    ruta: "/nueva-nc-auditoria",
  },
];
