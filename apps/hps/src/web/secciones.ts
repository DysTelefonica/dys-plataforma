import type { NombreIcono } from "./Icon";

export type ModuloHps = "hps" | "solicitudes";

/** Navigation entries shared by the sidebar switcher and the home shortcut panels. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  /** Only entries already implemented carry a route. */
  ruta?: string;
};

export const SECCIONES_HPS: readonly Entrada[] = [
  {
    nombre: "Personal activo",
    descripcion:
      "Consulte personas con habilitación activa y sus cuatro ámbitos: Nacional, OTAN, UE y ESA.",
    icono: "hps",
  },
  {
    nombre: "Histórico",
    descripcion: "Revise fichas de personal histórico, sus observaciones y sus anexos.",
    icono: "book",
  },
  {
    nombre: "Personal SICA",
    descripcion: "Consulte fichas, habilitaciones y anexos del personal registrado en SICA.",
    icono: "shield",
  },
  {
    nombre: "Subcontratas",
    descripcion: "Acceda al personal de empresas subcontratadas y a sus habilitaciones.",
    icono: "layers",
  },
  {
    nombre: "Consultas especializadas",
    descripcion:
      "Filtre por estado, grado, ámbito, caducidad, expediente, empresa o curso de seguridad.",
    icono: "search",
    ruta: "/consultas",
  },
  {
    nombre: "Indicadores",
    descripcion: "Visualice recuentos agregados de habilitaciones y exporte el resumen a Excel.",
    icono: "catalog",
  },
];

export const SECCIONES_SOLICITUDES: readonly Entrada[] = [
  {
    nombre: "Bandeja general",
    descripcion: "Consulte las solicitudes de alta, renovación, cambio de tipo y traspaso a ONS.",
    icono: "clip",
  },
  {
    nombre: "Tareas pendientes",
    descripcion: "Revise las solicitudes en curso que requieren seguimiento o documentación.",
    icono: "clock",
  },
  {
    nombre: "Responsables",
    descripcion: "Consulte el directorio de responsables asociados a las solicitudes.",
    icono: "file",
  },
  {
    nombre: "Justificaciones",
    descripcion: "Consulte las justificaciones registradas para las solicitudes HPS.",
    icono: "check",
  },
  {
    nombre: "Informe de control",
    descripcion: "Revise el informe resumido de seguimiento de solicitudes.",
    icono: "batch",
  },
  {
    nombre: "Motivos y plantillas",
    descripcion: "Consulte motivos, configuración y plantillas de comunicación.",
    icono: "info",
  },
];

export const AMBITOS_BUSQUEDA = [
  "Todo HPS y Solicitudes",
  "Personal activo",
  "Histórico",
  "SICA",
  "Subcontratas",
  "Solicitudes",
] as const;

export type AmbitoBusqueda = (typeof AMBITOS_BUSQUEDA)[number];
