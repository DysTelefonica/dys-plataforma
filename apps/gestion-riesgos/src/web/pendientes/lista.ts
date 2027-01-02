/** What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. */

import type { Me } from "../../shared/me.js";
import type { ClaveCategoriaTarea } from "../../shared/tareas.js";

type Rol = Me["rol"];

export type Lugar =
  | "menu"
  /** Acting on the gestión selected in the buscador. */
  | "gestiones"
  | "nueva"
  /** Tabs of «Datos del proyecto». */
  | "datos"
  | "oferta"
  | "suministradores"
  /** Header of the tree: what is opened from the gestión. */
  | "proyecto"
  /** View options of the tree. */
  | "vista"
  /** One node of the tree. */
  | "edicion"
  | "riesgo"
  | "plan"
  | "accion"
  /** Sections of the risk record (`FormRiesgo`). */
  | "identificacion"
  | "planes"
  | "aceptacion"
  | "anexos"
  | "biblioteca"
  | "tareas"
  /** One category of the task tray. */
  | "categoria"
  /** Screens of the Access that do not exist yet in the web, grouped by section. */
  | "publicacion"
  | "indicadores"
  | "versiones";

/** States of a risk that the Access looks at. */
export type Situacion =
  | "aceptacionPorVisar"
  | "retiradaPorVisar"
  | "retirado"
  | "retiradaAprobada"
  | "materializado";

export type Pendiente = {
  /** Unique, as one capability can show in several places. */
  clave: string;
  con: readonly string[];
  nombre: string;
  lugar: Lugar;
  /** When omitted, every role. */
  roles?: readonly Rol[];
  /** Only in the active edition: the others are read only. */
  soloActiva?: boolean;
  si?: Situacion;
  salvoSi?: Situacion;
  categorias?: readonly ClaveCategoriaTarea[];
  /** Section of a screen that does not exist yet. */
  seccion?: string;
  /** A condition that the screen cannot check, in words. */
  condicion?: string;
};

export type Contexto = {
  lugar: Lugar;
  rol?: Rol;
  /** Whether the edition on screen is the active one. */
  activa?: boolean;
  situaciones?: readonly Situacion[];
  categoria?: ClaveCategoriaTarea;
};

type Resto = Omit<Pendiente, "clave" | "con" | "nombre" | "lugar">;

const p = (
  lugar: Lugar,
  clave: string,
  con: string,
  nombre: string,
  resto: Resto = {},
): Pendiente => ({ clave, con: con.split(" "), nombre, lugar, ...resto });

/** Calidad and Administrador. */
const GESTION: readonly Rol[] = ["administrador", "calidad"];
const TECNICO: readonly Rol[] = ["tecnico"];
const calidad: Resto = { roles: GESTION };
const tecnico: Resto = { roles: TECNICO };
const activa: Resto = { soloActiva: true };

const EDICIONES_CALIDAD: readonly ClaveCategoriaTarea[] = [
  "EDICIONESPREPARADASPARAPUBLICAR",
  "EDICIONESCADUCADAS",
  "EDICIONESAPUNTODECADUCAR",
];
const VISADOS: readonly ClaveCategoriaTarea[] = [
  "RIESGOSACEPTADOSPORVISAR",
  "RIESGOSRETIRADOSPORVISAR",
];

const DE_LAS_TAREAS: readonly Pendiente[] = [
  p("tareas", "recalcular-tecnico", "GR-118", "Volver a calcular las tareas", tecnico),
  p(
    "tareas",
    "filtrar-tareas",
    "GR-122",
    "Filtrar por responsable de Calidad y volver a calcular",
    calidad,
  ),
  p(
    "categoria",
    "detalle-edicion-tecnico",
    "GR-120",
    "Ver el detalle, la publicabilidad y publicar",
    {
      ...tecnico,
      categorias: ["EDICIONESAPUNTODECADUCARSINPROPUESTA", "EDICIONESPROPUESTASRECHAZADAS"],
    },
  ),
  p("categoria", "detalle-riesgo-rechazado", "GR-121", "Ver la justificación y las fechas", {
    ...tecnico,
    categorias: ["RIESGOSACEPTADOSRECHAZADOS", "RIESGOSRETIRADOSRECHAZADOS"],
  }),
  p(
    "categoria",
    "detalle-edicion-calidad",
    "GR-124",
    "Ver el detalle, ir a publicar y recalcular la fecha",
    { ...calidad, categorias: EDICIONES_CALIDAD },
  ),
  p("categoria", "detalle-riesgo-por-visar", "GR-125", "Ver la justificación y los autorizados", {
    ...calidad,
    categorias: VISADOS,
  }),
  p("categoria", "visar-tarea", "GR-080", "Visar o rechazar", { ...calidad, categorias: VISADOS }),
  p("categoria", "detalle-materializado", "GR-126", "Ver el detalle de la materialización", {
    ...calidad,
    categorias: ["RIESGOSMATERIALIZADOSPORDECIDIR"],
  }),
  p("categoria", "decidir-nc", "GR-086", "Decidir si genera no conformidad", {
    ...calidad,
    categorias: ["RIESGOSMATERIALIZADOSPORDECIDIR"],
  }),
  p("categoria", "detalle-retipificar", "GR-127", "Asignar el riesgo tipo y avisar", {
    ...calidad,
    categorias: ["RIESGOSPENDIENTESRETIPIFICAR"],
  }),
];

/** `FormRiesgosGestion`: the tree and the panel of each of its nodes. */
const DEL_ARBOL: readonly Pendiente[] = [
  p("proyecto", "priorizar", "GR-092", "Priorizar los riesgos", activa),
  p("proyecto", "tecnico-datos", "GR-027", "Datos generales del proyecto", tecnico),
  p("proyecto", "tecnico-responsables", "GR-039", "Responsables de la gestión", tecnico),
  p("proyecto", "tecnico-oferta", "GR-040", "Riesgos de oferta", tecnico),
  p("proyecto", "tecnico-alta-oferta", "GR-041", "Nuevo riesgo de oferta", tecnico),
  p("proyecto", "tecnico-editar-oferta", "GR-042 GR-046", "Editar riesgo de oferta", tecnico),
  p("proyecto", "tecnico-borrar-oferta", "GR-043", "Borrar riesgo de oferta", tecnico),
  p(
    "proyecto",
    "tecnico-biblioteca-oferta",
    "GR-044",
    "Asociar riesgo tipo a uno de oferta",
    tecnico,
  ),
  p("proyecto", "tecnico-suministradores", "GR-047", "Suministradores", tecnico),
  p("vista", "recordar-vista", "GR-050", "Recordar estas opciones"),
  p("edicion", "nuevo-riesgo", "GR-059", "Nuevo riesgo", activa),
  p("edicion", "generar-informe", "GR-128", "Generar el informe de la edición"),
  p("edicion", "alcance-cambios", "GR-132", "Elegir el alcance del control de cambios"),
  p("edicion", "hay-informe", "GR-058", "Ver si hay informe generado"),
  p("riesgo", "eliminar-riesgo", "GR-067", "Eliminar riesgo", activa),
  p("riesgo", "alta-plan-mitigacion", "GR-069", "Alta de plan de mitigación", activa),
  p("riesgo", "alta-plan-contingencia", "GR-088", "Alta de plan de contingencia", activa),
  p("riesgo", "informe-riesgo", "GR-129", "Informe de publicabilidad del riesgo"),
  p("plan", "alta-accion", "GR-089", "Alta de acción", activa),
  p("plan", "editar-plan", "GR-090", "Editar o eliminar el plan", activa),
  p("accion", "editar-accion", "GR-091", "Editar o eliminar la acción", activa),
];

const DE_LA_FICHA: readonly Pendiente[] = [
  p("identificacion", "editar-riesgo", "GR-070", "Editar la ficha", activa),
  p("identificacion", "definir-biblioteca", "GR-071", "Definir el riesgo desde la biblioteca", {
    soloActiva: true,
    condicion: "En las gestiones que usan la biblioteca.",
  }),
  p("identificacion", "definir-sin-biblioteca", "GR-072", "Definir el riesgo sin biblioteca", {
    soloActiva: true,
    condicion: "En las gestiones que no usan la biblioteca.",
  }),
  p("identificacion", "elegir-riesgo-tipo", "GR-104", "Elegir riesgo tipo o marcar que no existe", {
    soloActiva: true,
  }),
  p("identificacion", "valorar-impactos", "GR-073", "Valorar plazo, coste y calidad", activa),
  p("identificacion", "valorar-vulnerabilidad", "GR-074", "Valorar la vulnerabilidad", activa),
  p(
    "identificacion",
    "avisar-retipificacion",
    "GR-148",
    "Avisar por correo de la retipificación",
    activa,
  ),
  p("planes", "ficha-alta-plan", "GR-069 GR-088", "Alta de plan", activa),
  p("planes", "ficha-alta-accion", "GR-089", "Alta de acción", activa),
  p("planes", "ficha-editar-plan", "GR-090", "Editar o eliminar un plan", activa),
  p("planes", "ficha-editar-accion", "GR-091", "Editar o eliminar una acción", activa),
  p("aceptacion", "proponer-aceptacion", "GR-075", "Proponer la aceptación", activa),
  p("aceptacion", "aprobar-aceptacion", "GR-076", "Aceptar o rechazar la aceptación", {
    ...calidad,
    soloActiva: true,
    si: "aceptacionPorVisar",
  }),
  p("aceptacion", "proponer-retirada", "GR-077", "Registrar la retirada", {
    soloActiva: true,
    salvoSi: "retirado",
  }),
  p("aceptacion", "deshacer-retirada", "GR-078", "Habilitar de nuevo el riesgo", {
    soloActiva: true,
    si: "retirado",
    salvoSi: "retiradaAprobada",
  }),
  p("aceptacion", "aprobar-retirada", "GR-079", "Aceptar o rechazar la retirada", {
    ...calidad,
    soloActiva: true,
    si: "retiradaPorVisar",
  }),
  p("aceptacion", "materializar", "GR-083 GR-084", "Materializar el riesgo", {
    soloActiva: true,
    salvoSi: "retirado",
  }),
  p("aceptacion", "editar-materializacion", "GR-085", "Editar o quitar la materialización", {
    soloActiva: true,
    si: "materializado",
  }),
  p("aceptacion", "avisar-aceptacion-retirada", "GR-146", "Avisar por correo de la propuesta", {
    ...tecnico,
    soloActiva: true,
  }),
  p("aceptacion", "avisar-decision", "GR-147", "Avisar por correo de la decisión", {
    ...calidad,
    soloActiva: true,
  }),
  p("aceptacion", "avisar-materializacion", "GR-149", "Avisar por correo de la materialización", {
    soloActiva: true,
  }),
];

const PROPUESTA = "Propuesta del técnico";
const DECISION = "Decisión de Calidad";
const DATOS = "Datos de la publicación";
const EVIDENCIAS = "Evidencias";
const HISTORIAL = "Historial";
const publicacion = (seccion: string, resto: Resto = {}): Resto => ({ ...resto, seccion });

const DE_LA_PUBLICACION: readonly Pendiente[] = [
  p(
    "publicacion",
    "proponer",
    "GR-106",
    "Proponer para publicación o quitar la propuesta",
    publicacion(PROPUESTA, tecnico),
  ),
  p(
    "publicacion",
    "borrador",
    "GR-107",
    "Generar el borrador y la publicabilidad",
    publicacion(PROPUESTA, tecnico),
  ),
  p(
    "publicacion",
    "avisar-propuesta",
    "GR-142",
    "Avisar por correo a Calidad",
    publicacion(PROPUESTA, tecnico),
  ),
  p(
    "publicacion",
    "correo-revision",
    "GR-110 GR-144",
    "Pedir por correo que revisen la edición",
    publicacion(DECISION, calidad),
  ),
  p(
    "publicacion",
    "informe-publicabilidad",
    "GR-114",
    "Generar la información de publicabilidad",
    publicacion(DECISION, calidad),
  ),
  p("publicacion", "rechazar", "GR-111", "Rechazar la propuesta", publicacion(DECISION, calidad)),
  p(
    "publicacion",
    "motivos-rechazo",
    "GR-112",
    "Registrar los motivos del rechazo",
    publicacion(DECISION, calidad),
  ),
  p(
    "publicacion",
    "avisar-rechazo",
    "GR-143",
    "Avisar por correo del rechazo",
    publicacion(DECISION, calidad),
  ),
  p("publicacion", "publicar", "GR-115", "Publicar la edición", publicacion(DECISION, calidad)),
  p(
    "publicacion",
    "correo-publicacion",
    "GR-145",
    "Enviar el correo de nueva publicación",
    publicacion(DECISION, calidad),
  ),
  p(
    "publicacion",
    "recalcular-al-publicar",
    "GR-153",
    "Calcular la próxima publicación al publicar",
    publicacion(DECISION, calidad),
  ),
  p(
    "publicacion",
    "notas-calidad",
    "GR-117",
    "Escribir notas de Calidad",
    publicacion(DECISION, calidad),
  ),
  p(
    "publicacion",
    "datos-publicacion",
    "GR-116",
    "Ver los datos generales de la publicación",
    publicacion(DATOS),
  ),
  p(
    "publicacion",
    "evidencia-ute",
    "GR-098",
    "Anexar, abrir o quitar el acuerdo de la UTE",
    publicacion(EVIDENCIAS, { condicion: "Solo en las gestiones en UTE." }),
  ),
  p(
    "publicacion",
    "evidencia-suministradores",
    "GR-099",
    "Anexar, abrir o quitar la solicitud a cada suministrador",
    publicacion(EVIDENCIAS),
  ),
  p(
    "publicacion",
    "historial",
    "GR-108",
    "Ver las publicaciones y los motivos de rechazo",
    publicacion(HISTORIAL),
  ),
  p(
    "publicacion",
    "historial-correos",
    "GR-113",
    "Ver las publicaciones y los correos",
    publicacion(HISTORIAL, calidad),
  ),
  p(
    "publicacion",
    "historial-html",
    "GR-133",
    "Generar el historial de publicaciones y correos",
    publicacion(HISTORIAL),
  ),
];

const DE_LOS_INDICADORES: readonly Pendiente[] = [
  p("indicadores", "indicador-periodo", "GR-134", "Elegir año, semestre y proyectos", {
    ...calidad,
    seccion: "Periodo y proyectos",
  }),
  p("indicadores", "indicador-calcular", "GR-135", "Calcular los seis indicadores", {
    ...calidad,
    seccion: "Cálculo",
  }),
  p("indicadores", "indicador-exportar", "GR-136", "Exportar a Excel el detalle de cada uno", {
    ...calidad,
    seccion: "Detalle",
  }),
];

export const PENDIENTES: readonly Pendiente[] = [
  p("menu", "entrar-como", "GR-012", "Entrar como otro técnico", { roles: ["calidad"] }),
  p("menu", "video", "GR-013", "Ver el vídeo explicativo"),
  p("gestiones", "informe-publicacion", "GR-024", "Abrir el informe de la última publicación"),
  p("gestiones", "informe-evolucion", "GR-130", "Informe de evolución de los riesgos"),
  p("gestiones", "consultar-todas", "GR-021", "Consultar gestiones de otros responsables", tecnico),
  p("nueva", "filtrar-expedientes", "GR-037", "Filtrar por responsable de Calidad", calidad),
  p("nueva", "datos-del-expediente", "GR-036", "Traer cliente, correo del RAC y firma", calidad),
  p("datos", "firma-del-expediente", "GR-036", "Traer cliente, correo del RAC y firma", calidad),
  p("datos", "confirmar-sin-informes", "GR-032", "Confirmar al quitar «Para informes»", calidad),
  p("datos", "sin-correos", "GR-151", "No enviar correos si no es para informes", calidad),
  p("datos", "fecha-maxima", "GR-153", "Calcular igual la próxima publicación", calidad),
  p("oferta", "oferta-fecha-origen", "GR-042", "Conservar fecha de detección y origen", calidad),
  p("oferta", "oferta-tipo-activo", "GR-044", "Admitir solo riesgos tipo activos", calidad),
  p("oferta", "oferta-sin-cambios", "GR-046", "Guardar solo si hay cambios", calidad),
  p(
    "oferta",
    "oferta-no-existe",
    "GR-104",
    "Marcar que el riesgo no está en la biblioteca",
    calidad,
  ),
  p("suministradores", "actualizar-suministradores", "GR-047", "Actualizar la lista", calidad),
  ...DEL_ARBOL,
  ...DE_LA_FICHA,
  p("anexos", "abrir-anexo", "GR-093", "Abrir el documento"),
  p("anexos", "anadir-anexo", "GR-094", "Añadir anexo"),
  p("anexos", "renombrar-anexo", "GR-095", "Cambiar el nombre de un anexo"),
  p("anexos", "borrar-anexo", "GR-096", "Borrar un anexo"),
  p("biblioteca", "nuevo-tipo", "GR-101", "Nuevo riesgo tipo", calidad),
  p("biblioteca", "editar-tipo", "GR-101", "Editar un riesgo tipo", calidad),
  p("biblioteca", "uso-tipo", "GR-103", "Ver si un riesgo tipo se ha usado", calidad),
  p("biblioteca", "eliminar-tipo", "GR-103", "Eliminar un riesgo tipo", calidad),
  ...DE_LAS_TAREAS,
  ...DE_LA_PUBLICACION,
  ...DE_LOS_INDICADORES,
  p("versiones", "versiones", "GR-138", "Ver las versiones y sus cambios", {
    seccion: "Versiones",
  }),
  p("versiones", "filtrar-versiones", "GR-138", "Filtrar por versión y texto del cambio", {
    seccion: "Versiones",
  }),
  p("versiones", "informe-version", "GR-138", "Abrir el informe de una versión", {
    seccion: "Informe",
  }),
];

export function pendientesDe(contexto: Contexto): readonly Pendiente[] {
  const { lugar, rol, activa, situaciones = [], categoria } = contexto;
  return PENDIENTES.filter(
    (x) =>
      x.lugar === lugar &&
      (!x.roles || (rol !== undefined && x.roles.includes(rol))) &&
      (!x.soloActiva || activa === true) &&
      (!x.si || situaciones.includes(x.si)) &&
      (!x.salvoSi || !situaciones.includes(x.salvoSi)) &&
      (!x.categorias || (categoria !== undefined && x.categorias.includes(categoria))),
  );
}
