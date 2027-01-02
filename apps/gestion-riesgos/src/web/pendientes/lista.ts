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

const PREPARADAS_TECNICO: readonly ClaveCategoriaTarea[] = [
  "EDICIONESAPUNTODECADUCARSINPROPUESTA",
  "EDICIONESPROPUESTASRECHAZADAS",
];
const RECHAZADOS: readonly ClaveCategoriaTarea[] = [
  "RIESGOSACEPTADOSRECHAZADOS",
  "RIESGOSRETIRADOSRECHAZADOS",
];
const en = (
  quien: Resto,
  ...categorias: readonly (ClaveCategoriaTarea | readonly ClaveCategoriaTarea[])[]
): Resto => ({ ...quien, categorias: categorias.flat() });
const porDecidir = en(calidad, "RIESGOSMATERIALIZADOSPORDECIDIR");
const porRetipificar = en(calidad, "RIESGOSPENDIENTESRETIPIFICAR");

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
    "Ver el detalle e ir a publicar",
    en(tecnico, PREPARADAS_TECNICO),
  ),
  p(
    "categoria",
    "publicabilidad-tecnico",
    "GR-114",
    "Ver por qué se puede publicar o no",
    en(tecnico, PREPARADAS_TECNICO),
  ),
  p(
    "categoria",
    "detalle-riesgo-rechazado",
    "GR-121",
    "Ver la justificación y las fechas",
    en(tecnico, RECHAZADOS),
  ),
  p(
    "categoria",
    "detalle-edicion-calidad",
    "GR-124",
    "Ver el detalle e ir a publicar",
    en(calidad, EDICIONES_CALIDAD),
  ),
  p(
    "categoria",
    "recalcular-fecha",
    "GR-184",
    "Recalcular la fecha de próxima publicación",
    en(calidad, EDICIONES_CALIDAD),
  ),
  p(
    "categoria",
    "detalle-riesgo-por-visar",
    "GR-125",
    "Ver la justificación y los autorizados",
    en(calidad, VISADOS),
  ),
  p(
    "categoria",
    "visar-tarea",
    "GR-080 GR-076 GR-079 GR-193 GR-194",
    "Visar o rechazar",
    en(calidad, VISADOS),
  ),
  p(
    "categoria",
    "detalle-materializado",
    "GR-126",
    "Ver el detalle de la materialización",
    porDecidir,
  ),
  p("categoria", "decidir-nc", "GR-086", "Vincular a una no conformidad", porDecidir),
  p("categoria", "no-requiere-nc", "GR-167", "Decidir que no requiere no conformidad", porDecidir),
  p("categoria", "revocar-nc", "GR-168", "Revocar la decisión", porDecidir),
  p("categoria", "planes-contingencia", "GR-197", "Ver los planes de contingencia", porDecidir),
  p("categoria", "detalle-retipificar", "GR-127", "Ver el detalle del riesgo", porRetipificar),
  p(
    "categoria",
    "asignar-tipo-tarea",
    "GR-186 GR-208",
    "Asignar el riesgo tipo y avisar",
    porRetipificar,
  ),
];

/** `FormRiesgosGestion`: the tree and the panel of each of its nodes. */
const DEL_ARBOL: readonly Pendiente[] = [
  p("proyecto", "priorizar", "GR-092", "Priorizar los riesgos", activa),
  p("proyecto", "tecnico-datos", "GR-027", "Datos generales del proyecto", tecnico),
  p("proyecto", "tecnico-responsables", "GR-039", "Responsables de la gestión", tecnico),
  p("proyecto", "tecnico-oferta", "GR-040 GR-042", "Riesgos de oferta", tecnico),
  p("proyecto", "tecnico-suministradores", "GR-047", "Suministradores", tecnico),
  p("vista", "recordar-vista", "GR-050 GR-198", "Recordar estas opciones"),
  p("edicion", "nuevo-riesgo", "GR-059", "Nuevo riesgo", activa),
  p("edicion", "generar-informe", "GR-128 GR-210", "Generar el informe de la edición"),
  p("edicion", "alcance-cambios", "GR-132", "Elegir el alcance del control de cambios"),
  p("edicion", "hay-informe", "GR-058 GR-187", "Ver si hay informe generado y abrirlo"),
  p("riesgo", "eliminar-riesgo", "GR-067", "Eliminar riesgo", activa),
  p("riesgo", "alta-plan-mitigacion", "GR-088", "Alta de plan de mitigación", activa),
  p("riesgo", "alta-plan-contingencia", "GR-088", "Alta de plan de contingencia", activa),
  p("riesgo", "informe-riesgo", "GR-129", "Informe del riesgo"),
  p("plan", "alta-accion", "GR-089", "Alta de acción", activa),
  p("plan", "editar-plan", "GR-090", "Editar el plan", activa),
  p("plan", "eliminar-plan", "GR-169", "Eliminar el plan", activa),
  p("accion", "editar-accion", "GR-091", "Editar la acción", activa),
  p("accion", "eliminar-accion", "GR-170", "Eliminar la acción", activa),
];

const visada: Resto = {
  ...calidad,
  soloActiva: true,
  condicion: "Cuando ya está aprobada o rechazada.",
};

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
  p("identificacion", "elegir-riesgo-tipo", "GR-104", "Elegir el riesgo tipo", activa),
  p(
    "identificacion",
    "no-esta-en-biblioteca",
    "GR-178",
    "Indicar que no está en la biblioteca",
    activa,
  ),
  p("identificacion", "asignar-tipo", "GR-186", "Asignar el riesgo tipo que falta", {
    ...calidad,
    soloActiva: true,
    condicion: "Si el riesgo está pendiente de retipificar.",
  }),
  p(
    "identificacion",
    "valorar-impactos",
    "GR-073 GR-209",
    "Valorar plazo, coste y calidad",
    activa,
  ),
  p(
    "identificacion",
    "valorar-vulnerabilidad",
    "GR-074 GR-209",
    "Valorar la vulnerabilidad",
    activa,
  ),
  p(
    "identificacion",
    "avisar-retipificacion",
    "GR-148",
    "Avisar por correo de la retipificación",
    activa,
  ),
  p("planes", "ficha-alta-plan", "GR-088", "Alta de plan", activa),
  p("planes", "ficha-alta-accion", "GR-089", "Alta de acción", activa),
  p("planes", "ficha-editar-plan", "GR-090", "Editar un plan", activa),
  p("planes", "ficha-eliminar-plan", "GR-169", "Eliminar un plan", activa),
  p("planes", "ficha-editar-accion", "GR-091", "Editar una acción", activa),
  p("planes", "ficha-eliminar-accion", "GR-170", "Eliminar una acción", activa),
  p("aceptacion", "elegir-mitigacion", "GR-162", "Elegir la mitigación", activa),
  p("aceptacion", "proponer-aceptacion", "GR-075", "Proponer la aceptación", activa),
  p("aceptacion", "quitar-aceptacion", "GR-163", "Quitar la aceptación propuesta", {
    soloActiva: true,
    si: "aceptacionPorVisar",
  }),
  p("aceptacion", "aprobar-aceptacion", "GR-076", "Aprobar la aceptación", {
    ...calidad,
    soloActiva: true,
    si: "aceptacionPorVisar",
  }),
  p("aceptacion", "rechazar-aceptacion", "GR-193", "Rechazar la aceptación", {
    ...calidad,
    soloActiva: true,
    si: "aceptacionPorVisar",
  }),
  p(
    "aceptacion",
    "deshacer-visado-aceptacion",
    "GR-164 GR-195",
    "Quitar la decisión sobre la aceptación",
    visada,
  ),
  p("aceptacion", "proponer-retirada", "GR-077", "Registrar la retirada", {
    soloActiva: true,
    salvoSi: "retirado",
  }),
  p("aceptacion", "deshacer-retirada", "GR-078", "Habilitar de nuevo el riesgo", {
    soloActiva: true,
    si: "retirado",
    salvoSi: "retiradaAprobada",
  }),
  p("aceptacion", "aprobar-retirada", "GR-079", "Aprobar la retirada", {
    ...calidad,
    soloActiva: true,
    si: "retiradaPorVisar",
  }),
  p("aceptacion", "rechazar-retirada", "GR-194", "Rechazar la retirada", {
    ...calidad,
    soloActiva: true,
    si: "retiradaPorVisar",
  }),
  p(
    "aceptacion",
    "deshacer-visado-retirada",
    "GR-165 GR-196",
    "Quitar la decisión sobre la retirada",
    visada,
  ),
  p("aceptacion", "materializar", "GR-083", "Materializar el riesgo", {
    soloActiva: true,
    salvoSi: "retirado",
  }),
  p("aceptacion", "editar-materializacion", "GR-166", "Corregir la materialización vigente", {
    soloActiva: true,
    si: "materializado",
  }),
  p("aceptacion", "quitar-materializacion", "GR-085", "Quitar la materialización", {
    soloActiva: true,
    si: "materializado",
  }),
  p(
    "aceptacion",
    "avisar-aceptacion-retirada",
    "GR-146 GR-202",
    "Avisar por correo de la propuesta",
    {
      ...tecnico,
      soloActiva: true,
    },
  ),
  p(
    "aceptacion",
    "avisar-decision",
    "GR-147 GR-203 GR-204 GR-205 GR-206 GR-207",
    "Avisar por correo de la decisión",
    { ...calidad, soloActiva: true },
  ),
  p(
    "aceptacion",
    "avisar-materializacion",
    "GR-149",
    "Avisar por correo de la materialización",
    activa,
  ),
];

const publicacion = (
  seccion: string,
  quien: Resto,
  ...acciones: readonly (readonly [
    clave: string,
    con: string,
    nombre: string,
    condicion?: string,
  ])[]
): readonly Pendiente[] =>
  acciones.map(([clave, con, nombre, condicion]) =>
    p("publicacion", clave, con, nombre, { ...quien, seccion, condicion }),
  );

const DE_LA_PUBLICACION: readonly Pendiente[] = [
  ...publicacion(
    "Propuesta del técnico",
    tecnico,
    ["proponer", "GR-106", "Proponer para publicación"],
    ["quitar-propuesta", "GR-180", "Quitar la propuesta"],
    ["borrador", "GR-107", "Generar el borrador"],
    ["publicabilidad", "GR-114", "Generar la información de publicabilidad"],
    ["avisar-propuesta", "GR-142 GR-201", "Avisar por correo a Calidad"],
  ),
  ...publicacion(
    "Decisión de Calidad",
    calidad,
    ["evidencias-que-faltan", "GR-110", "Ver si falta alguna evidencia"],
    ["correo-revision", "GR-144", "Pedir por correo que revisen la edición"],
    ["informe-publicabilidad", "GR-114", "Generar la información de publicabilidad"],
    ["informe-previo", "GR-107", "Ver el informe previo"],
    ["rechazar", "GR-111", "Rechazar la propuesta"],
    ["motivos-rechazo", "GR-111", "Registrar los motivos del rechazo"],
    ["avisar-rechazo", "GR-143", "Avisar por correo del rechazo"],
    ["publicar", "GR-115", "Publicar la edición"],
    ["cerrar-gestion", "GR-182", "Cerrar la gestión con la última publicación"],
    ["registrar-agedo", "GR-183", "Registrar en AGEDO el informe publicado"],
    ["edicion-siguiente", "GR-190", "Crear la edición siguiente al publicar"],
    ["recalcular-al-publicar", "GR-153", "Calcular la próxima publicación al publicar"],
    ["correo-rac", "GR-188", "Guardar el correo del RAC"],
    ["copia-al-rac", "GR-189", "Enviar también al RAC el correo de publicación"],
    ["correo-publicacion", "GR-145", "Enviar el correo de nueva publicación"],
    ["notas-calidad", "GR-117", "Escribir notas de Calidad"],
  ),
  ...publicacion("Datos de la publicación", calidad, [
    "datos-publicacion",
    "GR-116",
    "Ver los datos generales de la publicación",
  ]),
  ...publicacion(
    "Evidencias",
    {},
    ["evidencia-ute", "GR-098", "Anexar el acuerdo con la UTE", "Solo en las gestiones en UTE."],
    ["evidencia-ute-abrir", "GR-171", "Abrir el acuerdo con la UTE"],
    ["evidencia-ute-quitar", "GR-172", "Quitar el acuerdo con la UTE"],
    ["evidencia-suministradores", "GR-099", "Anexar la solicitud a un suministrador"],
    ["evidencia-suministradores-abrir", "GR-173", "Abrir la solicitud a un suministrador"],
    ["evidencia-suministradores-quitar", "GR-174", "Quitar la solicitud a un suministrador"],
    ["suministradores-al-dia", "GR-175", "Poner al día los suministradores con los del expediente"],
  ),
  ...publicacion("Historial", {}, ["historial", "GR-108", "Ver el historial de publicaciones"]),
  ...publicacion("Historial", calidad, [
    "historial-correos",
    "GR-133",
    "Ver los correos de revisión enviados",
  ]),
];

const DE_LOS_INDICADORES: readonly Pendiente[] = [
  p("indicadores", "indicador-periodo", "GR-134", "Elegir año y semestre", {
    ...calidad,
    seccion: "Periodo y proyectos",
  }),
  p("indicadores", "indicador-proyectos", "GR-200", "Escoger los proyectos", {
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
  p("nueva", "abrir-gestion-existente", "GR-160", "Abrir la gestión que ya tiene", calidad),
  p("nueva", "datos-del-expediente", "GR-036", "Traer cliente, correo del RAC y firma", calidad),
  p("datos", "firma-del-expediente", "GR-036", "Traer cliente, correo del RAC y firma", calidad),
  p("datos", "confirmar-sin-informes", "GR-032", "Confirmar al quitar «Para informes»", calidad),
  p("datos", "sin-correos", "GR-151", "No enviar correos si no es para informes", calidad),
  p("datos", "fecha-maxima", "GR-153", "Calcular igual la próxima publicación", calidad),
  p("oferta", "oferta-fecha-origen", "GR-042", "Conservar fecha de detección y origen", calidad),
  p("oferta", "oferta-tipo-activo", "GR-044", "Admitir solo riesgos tipo activos", calidad),
  p("oferta", "oferta-sin-cambios", "GR-042", "Guardar solo si hay cambios", calidad),
  p("suministradores", "actualizar-suministradores", "GR-175", "Actualizar la lista", calidad),
  ...DEL_ARBOL,
  ...DE_LA_FICHA,
  p("anexos", "abrir-anexo", "GR-176", "Abrir el documento"),
  p("anexos", "anadir-anexo", "GR-094", "Añadir anexo"),
  p("anexos", "renombrar-anexo", "GR-095", "Cambiar el nombre de un anexo"),
  p("anexos", "borrar-anexo", "GR-096", "Borrar un anexo"),
  p("biblioteca", "nuevo-tipo", "GR-101", "Nuevo riesgo tipo", calidad),
  p("biblioteca", "editar-tipo", "GR-179", "Ver o modificar un riesgo tipo", calidad),
  p("biblioteca", "uso-tipo", "GR-103", "Ver si un riesgo tipo se ha usado", calidad),
  p("biblioteca", "eliminar-tipo", "GR-177", "Eliminar un riesgo tipo", calidad),
  ...DE_LAS_TAREAS,
  ...DE_LA_PUBLICACION,
  ...DE_LOS_INDICADORES,
  p("versiones", "versiones", "GR-138", "Ver las versiones y sus cambios", {
    seccion: "Versiones",
  }),
  p("versiones", "filtrar-versiones", "GR-138", "Filtrar por versión y texto del cambio", {
    seccion: "Versiones",
  }),
  p("versiones", "informe-version", "GR-185", "Abrir el informe de una versión", {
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
