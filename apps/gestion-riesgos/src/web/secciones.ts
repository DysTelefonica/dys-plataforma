import type { NombreIcono } from "./Icon";

export type Entrada = {
  nombre: string;
  descripcion: string;
  icono: NombreIcono;
  ruta?: string;
  /** Restricted to Calidad and Administrator roles. */
  restringida?: boolean;
  /** Featured double-width card on the entry screen. */
  destacada?: boolean;
  /** The screen exists, but nothing in it works yet. */
  proximamente?: boolean;
};

const TAREAS_PENDIENTES: Entrada = {
  nombre: "Tareas pendientes",
  descripcion: "Acciones de respuesta y seguimiento con vencimiento próximo.",
  icono: "clock",
  ruta: "/tareas",
  destacada: true,
};

const ULTIMO_PROYECTO: Entrada = {
  nombre: "Último proyecto",
  descripcion: "Acceso rápido a la última gestión de riesgo consultada.",
  icono: "file",
  ruta: "/ultimo-proyecto",
};

const GESTIONES_RIESGO: Entrada = {
  nombre: "Gestiones de riesgo",
  descripcion: "Consulta y filtrado de gestiones de riesgo de proyectos.",
  icono: "search",
  ruta: "/gestiones",
};

const NUEVA_GESTION: Entrada = {
  nombre: "Nueva gestión de riesgo",
  descripcion: "Alta de una nueva gestión de riesgo asociada a un expediente.",
  icono: "plus",
  ruta: "/gestiones/nueva",
  restringida: true,
};

const CONTROL_CAMBIOS: Entrada = {
  nombre: "Control de cambios",
  descripcion: "Historial y seguimiento de cambios en los planes de riesgo.",
  icono: "layers",
  ruta: "/cambios",
};

const BIBLIOTECA_RIESGOS: Entrada = {
  nombre: "Biblioteca de riesgos",
  descripcion: "Catálogo maestro de riesgos de referencia para nuevos proyectos.",
  icono: "book",
  ruta: "/biblioteca",
  restringida: true,
};

const INFORME_INDICADOR: Entrada = {
  nombre: "Informe indicador",
  descripcion: "Indicadores periódicos de evolución y cierre de riesgos.",
  icono: "batch",
  ruta: "/indicadores",
  restringida: true,
  proximamente: true,
};

const VERSIONES: Entrada = {
  nombre: "Versiones de la aplicación",
  descripcion: "Cambios que trae cada versión de la aplicación.",
  icono: "layers",
  ruta: "/versiones",
  proximamente: true,
};

/** Entry screen groups (Direction A). */
export const ACTIVIDAD_INMEDIATA: readonly Entrada[] = [TAREAS_PENDIENTES, ULTIMO_PROYECTO];

export const GESTIONES_SEGUIMIENTO: readonly Entrada[] = [
  GESTIONES_RIESGO,
  NUEVA_GESTION,
  CONTROL_CAMBIOS,
  VERSIONES,
];

export const GOBIERNO_REFERENCIA: readonly Entrada[] = [BIBLIOTECA_RIESGOS, INFORME_INDICADOR];

/** Sidebar items under the "Riesgos" group. */
export const RIESGOS_MENU: readonly Entrada[] = [
  TAREAS_PENDIENTES,
  GESTIONES_RIESGO,
  ULTIMO_PROYECTO,
  NUEVA_GESTION,
  BIBLIOTECA_RIESGOS,
  CONTROL_CAMBIOS,
  VERSIONES,
  INFORME_INDICADOR,
];
