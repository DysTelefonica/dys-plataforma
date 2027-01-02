import type { NombreIcono } from "./Icon";
import type { Pagina } from "./pendientes/lista.js";

export type ModuloHps = "hps" | "solicitudes";

/** Navigation entries shared by the sidebar switcher and the home shortcut panels. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  ruta: string;
  /** Screen not available yet: it only lists the actions that it will have. */
  pagina?: Pagina;
};

export const SECCIONES_HPS: readonly Entrada[] = [
  {
    nombre: "Personal activo",
    ruta: "/personal",
    pagina: "personal",
    descripcion:
      "Consulte personas con habilitación activa y sus cuatro ámbitos: Nacional, OTAN, UE y ESA.",
    icono: "hps",
  },
  {
    nombre: "Histórico",
    ruta: "/historico",
    pagina: "historico",
    descripcion: "Revise fichas de personal histórico, sus observaciones y sus anexos.",
    icono: "book",
  },
  {
    nombre: "Personal SICA",
    ruta: "/sica",
    pagina: "sica",
    descripcion: "Consulte fichas, habilitaciones y anexos del personal registrado en SICA.",
    icono: "shield",
  },
  {
    nombre: "Subcontratas",
    ruta: "/subcontratas",
    pagina: "subcontratas",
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
    ruta: "/indicadores",
    pagina: "indicadores",
    descripcion: "Visualice recuentos agregados de habilitaciones y exporte el resumen a Excel.",
    icono: "catalog",
  },
];

export const SECCIONES_SOLICITUDES: readonly Entrada[] = [
  {
    nombre: "Bandeja general",
    ruta: "/solicitudes",
    pagina: "solicitudes",
    descripcion: "Consulte las solicitudes de alta, renovación, cambio de tipo y traspaso a ONS.",
    icono: "clip",
  },
  {
    nombre: "Tareas pendientes",
    ruta: "/tareas",
    pagina: "tareas",
    descripcion: "Revise las solicitudes en curso que requieren seguimiento o documentación.",
    icono: "clock",
  },
  {
    nombre: "Responsables",
    ruta: "/responsables",
    pagina: "responsables",
    descripcion: "Consulte el directorio de responsables asociados a las solicitudes.",
    icono: "file",
  },
  {
    nombre: "Justificaciones",
    ruta: "/justificaciones",
    pagina: "justificaciones",
    descripcion: "Consulte las justificaciones registradas para las solicitudes HPS.",
    icono: "check",
  },
  {
    nombre: "Informe de control",
    ruta: "/informe-control",
    pagina: "informe-control",
    descripcion: "Revise el informe resumido de seguimiento de solicitudes.",
    icono: "batch",
  },
  {
    nombre: "Motivos y plantillas",
    ruta: "/motivos-plantillas",
    pagina: "motivos-plantillas",
    descripcion: "Consulte motivos, configuración y plantillas de comunicación.",
    icono: "info",
  },
  {
    nombre: "Correos",
    ruta: "/correos",
    pagina: "correos",
    descripcion: "Consulte los correos de las solicitudes y sus envíos automáticos.",
    icono: "file",
  },
  {
    nombre: "Configuración",
    ruta: "/configuracion",
    pagina: "configuracion",
    descripcion: "Correos automáticos, plazos y versiones de las plantillas.",
    icono: "catalog",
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
