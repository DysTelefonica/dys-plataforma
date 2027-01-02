/** What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. */

import type { Me } from "../../shared/me.js";
import type { PresetId } from "../consultas.js";

type Rol = Me["rol"];

/** Screens of the menu entries that the web does not have yet. */
export type Pagina =
  | "personal"
  | "historico"
  | "sica"
  | "subcontratas"
  | "indicadores"
  | "solicitudes"
  | "tareas"
  | "responsables"
  | "justificaciones"
  | "informe-control"
  | "motivos-plantillas"
  | "correos"
  | "configuracion";

export type Lugar =
  | Pagina
  | "inicio"
  /** Counters with direct access that the Access keeps in its side menu. */
  | "menu-alertas"
  /** Next to the list of queries. */
  | "consultas-menu"
  /** Under the parameters of the chosen query. */
  | "consultas-parametros"
  /** Next to the result of a query. */
  | "consultas-acciones";

export type Pendiente = {
  /** Unique, as one capability shows as several actions. */
  clave: string;
  con: readonly string[];
  nombre: string;
  lugares: readonly Lugar[];
  /** Heading under which it shows on the screen of a menu entry. */
  grupo?: string;
  /** When omitted, every role. In the Access, Calidad only reads. */
  roles?: readonly Rol[];
  /** Queries whose parameters it completes. */
  presets?: readonly PresetId[];
  /** A condition that the screen cannot check, in words. */
  condicion?: string;
};

export type Contexto = {
  lugar: Lugar;
  rol: Rol;
  preset?: PresetId;
};

type Opciones = Pick<Pendiente, "roles" | "condicion">;
type Fila = [clave: string, con: string, nombre: string, opciones?: Opciones];

/** The capabilities are written as their numbers. */
const ficha = (numeros: string) => numeros.split(" ").map((n) => `HPS-${n}`);

/** The actions of one block of a screen. */
const apartado = (lugar: Lugar, grupo: string, filas: readonly Fila[]): Pendiente[] =>
  filas.map(([clave, con, nombre, opciones]) => ({
    clave,
    con: ficha(con),
    nombre,
    lugares: [lugar],
    grupo,
    ...opciones,
  }));

const escribe: Opciones = { roles: ["administrador"] };

/** The seven follow-up lists: counters in the side menu and lists in «Indicadores». */
const INDICADORES: readonly Pendiente[] = [
  ["lista-a-punto", "A punto de caducar"],
  ["lista-caducadas", "Caducadas"],
  ["lista-solicitadas", "En solicitud"],
  ["lista-curso", "Pendientes de curso"],
  ["lista-convocatoria-1", "Pendientes de 1.ª convocatoria"],
  ["lista-convocatoria-2", "Pendientes de 2.ª convocatoria"],
  ["lista-jefe-seguridad", "Pendientes de correo al Jefe de Seguridad"],
].map(([clave = "", nombre = ""]) => ({
  clave,
  con: ficha("005 048"),
  nombre,
  grupo: "Listas de seguimiento",
  lugares: ["menu-alertas", "indicadores"],
}));

const consultas = (
  lugar: Lugar,
  filas: readonly (Fila | [...Fila, readonly PresetId[]])[],
): Pendiente[] =>
  filas.map(([clave, con, nombre, opciones, presets]) => ({
    clave,
    con: ficha(con),
    nombre,
    presets,
    lugares: [lugar],
    ...opciones,
  }));

const CONSULTAS: readonly Pendiente[] = [
  ...consultas("consultas-menu", [
    ["consulta-cadena", "039", "Por cadena de contratistas"],
    ["consulta-juridica", "044", "Por empresa que tramita"],
    ["consulta-motivo", "045", "Por motivo"],
    ["consulta-referencia", "046", "Por referencia de baja"],
  ]),
  ...consultas("consultas-parametros", [
    ["lista-expedientes", "040", "Elegir el expediente de una lista", {}, ["expediente", "estado"]],
    ["lista-dni", "041", "Elegir el DNI de una lista", {}, ["persona", "estado"]],
    ["lista-especialidades", "042", "Elegir la especialidad de una lista", {}, ["grado", "estado"]],
    ["lista-empresas", "043", "Elegir la empresa de una lista", {}, ["empresa", "estado"]],
    ["global-campos", "047", "Buscar también por correo, empresa o referencia", {}, ["global"]],
    ["global-abrir", "047", "Abrir la ficha de un resultado", {}, ["global"]],
  ]),
  ...consultas("consultas-acciones", [
    ["abrir-ficha", "037 050", "Abrir la ficha"],
    ["abrir-anexos", "037 054", "Abrir los anexos"],
    ["alta-persona-lista", "049", "Dar de alta una persona", escribe],
    ["eliminar-persona", "112", "Eliminar una persona", escribe],
    ["excel-completo", "113", "Exportar a Excel todos los datos"],
  ]),
];

const PERSONAL: readonly Pendiente[] = [
  ...apartado("personal", "Alta", [
    ["alta-persona", "049", "Dar de alta una persona", escribe],
    ["persona-expediente", "035", "Buscar y asignar un expediente", escribe],
  ]),
  ...apartado("personal", "Datos generales", [
    ["persona-datos", "050", "Ver los datos"],
    ["persona-editar", "147", "Editar los datos", escribe],
    ["persona-curso", "115", "Anotar el curso de seguridad", escribe],
    ["persona-convocatorias", "138", "Anotar las convocatorias al curso", escribe],
    ["persona-jefe-seguridad", "139", "Anotar el aviso al jefe de seguridad", escribe],
    ["persona-sica", "116", "Abrir su ficha SICA"],
    ["persona-a-historico", "052", "Pasar a histórico", escribe],
  ]),
  ...apartado("personal", "Observaciones", [
    ["observaciones-ver", "051", "Ver las observaciones"],
    ["observaciones-anadir", "117", "Añadir una observación", escribe],
    ["observaciones-editar", "118", "Editar una observación", escribe],
    ["observaciones-eliminar", "119", "Eliminar una observación", escribe],
  ]),
  ...apartado("personal", "Habilitaciones", [
    ["hps-ver", "053", "Ver las habilitaciones Nacional, OTAN, UE y ESA"],
    ["hps-editar", "148", "Editar las habilitaciones", escribe],
    ["hps-eliminar", "120", "Quitar una habilitación", escribe],
    ["hps-no-renovar", "121", "Marcar que no se renueva", escribe],
    ["hps-copiar", "122", "Extender la Nacional a OTAN, UE y ESA", escribe],
  ]),
  ...apartado("personal", "Anexos", [
    ["anexos-ver", "054", "Ver y abrir los anexos"],
    ["anexos-anadir", "123", "Añadir un anexo", escribe],
    ["anexos-eliminar", "124", "Eliminar un anexo", escribe],
    ["anexos-mover", "125", "Pasar anexos entre actuales e históricos", escribe],
  ]),
  ...apartado("personal", "Sin pulsar nada", [
    ["persona-baja-sica", "152", "Dar de baja su cuenta SICA cuando causa baja"],
  ]),
];

const OTRAS_PERSONAS: readonly Pendiente[] = [
  ...apartado("historico", "Lista", [
    ["historicos-lista", "056", "Ver la lista y filtrar por nombre"],
    ["historicos-excel", "126", "Exportar la lista a Excel"],
    ["historico-eliminar", "057", "Eliminar definitivamente", escribe],
  ]),
  ...apartado("historico", "Ficha", [
    ["historico-datos", "058", "Ver los datos y las observaciones"],
    ["historico-anexos", "059", "Ver y abrir los anexos"],
    ["historico-recuperar", "060", "Devolver a personal activo", escribe],
  ]),
  ...apartado("sica", "Lista", [
    ["sica-lista", "062", "Ver la lista y filtrar por nombre"],
    ["sica-excel", "127", "Exportar la lista a Excel"],
    ["sica-alta", "064", "Dar de alta una persona", escribe],
    ["sica-eliminar", "063", "Eliminar una persona y sus anexos", escribe],
  ]),
  ...apartado("sica", "Ficha", [
    ["sica-ficha", "065", "Ver la ficha"],
    ["sica-editar", "149", "Editar la ficha", escribe],
    ["sica-persona", "116", "Abrir su ficha HPS"],
  ]),
  ...apartado("sica", "Anexo", [
    ["sica-anexo-abrir", "128", "Abrir el anexo"],
    ["sica-anexo-adjuntar", "129", "Adjuntar o sustituir el anexo", escribe],
    ["sica-anexo-eliminar", "130", "Eliminar el anexo", escribe],
  ]),
  ...apartado("subcontratas", "Lista", [
    ["subcontratas-lista", "066", "Ver la lista y filtrarla"],
    ["subcontratas-excel", "131", "Exportar la lista a Excel"],
    ["subcontrata-alta", "067", "Dar de alta una persona", escribe],
  ]),
  ...apartado("subcontratas", "Datos generales", [
    ["subcontrata-datos", "132", "Ver los datos"],
    ["subcontrata-editar", "151", "Editar los datos", escribe],
  ]),
  ...apartado("subcontratas", "Habilitaciones", [
    ["subcontrata-hps-ver", "068", "Ver las habilitaciones"],
    ["subcontrata-hps-editar", "150", "Editar las habilitaciones", escribe],
    ["subcontrata-hps-eliminar", "133", "Quitar una habilitación", escribe],
    ["subcontrata-hps-no-renovar", "134", "Marcar que no se renueva", escribe],
    ["subcontrata-hps-copiar", "135", "Extender la Nacional a OTAN, UE y ESA", escribe],
  ]),
  ...apartado("subcontratas", "Anexos", [
    ["subcontrata-anexos-ver", "069", "Ver y abrir los anexos"],
    ["subcontrata-anexos-anadir", "136", "Añadir un anexo", escribe],
    ["subcontrata-anexos-eliminar", "137", "Eliminar un anexo", escribe],
  ]),
  ...apartado("indicadores", "Sobre la lista elegida", [
    ["indicadores-actualizar", "003", "Actualizar los contadores"],
    ["indicadores-empresa", "048", "Filtrar por empresa los pendientes de curso"],
    ["indicadores-ficha", "048", "Abrir la ficha de una persona"],
    ["indicadores-correos", "114", "Copiar los correos de la lista"],
  ]),
];

const SOLO_MARGA: Opciones = {
  ...escribe,
  condicion: "Solo en Alta, Renovación y Elevación de grado.",
};
const SOLO_TRASPASO: Opciones = { condicion: "Solo en Traspaso." };
const SOLO_TRASPASO_ESCRIBE: Opciones = { ...escribe, ...SOLO_TRASPASO };

const SOLICITUDES: readonly Pendiente[] = [
  ...apartado("solicitudes", "Bandeja", [
    ["solicitudes-consultar", "012", "Consultar y filtrar las solicitudes"],
    ["solicitudes-propias", "072", "Ver primero las que tramita cada persona"],
    ["solicitudes-excel", "076", "Exportar la lista a Excel"],
    ["solicitudes-actividad", "075", "Ver el registro de actividad"],
    ["solicitudes-recalcular", "078", "Recalcular los estados", escribe],
    ["solicitudes-reprogramar", "077", "Volver a programar los correos pendientes", escribe],
    ["solicitudes-eliminar", "074", "Eliminar una solicitud", escribe],
  ]),
  ...apartado("solicitudes", "Nueva solicitud", [
    ["solicitud-nueva", "079", "Iniciar una solicitud eligiendo su tipo", escribe],
    ["solicitud-renovacion", "036", "Elegir la persona para renovar o elevar el grado", escribe],
  ]),
  ...apartado("solicitudes", "Datos de la solicitud", [
    ["solicitud-datos", "014", "Ver los datos de un alta o de un traspaso"],
    ["solicitud-editar", "014", "Editar los datos de un alta o de un traspaso", escribe],
    ["solicitud-renovacion-datos", "016", "Ver los datos de una renovación o elevación de grado"],
    [
      "solicitud-renovacion-editar",
      "016",
      "Editar los datos de una renovación o elevación de grado",
      escribe,
    ],
    ["solicitud-expediente", "035", "Buscar un expediente y elegirlo", escribe],
    ["solicitud-expediente-detalle", "111", "Ver el detalle del expediente"],
    ["solicitud-responsable", "104", "Dar de alta un responsable", escribe],
    ["solicitud-justificacion", "081", "Vincular una justificación", escribe],
    ["solicitud-avisos", "080", "Activar o desactivar los correos automáticos", escribe],
    ["solicitud-tipo", "019", "Cambiar el tipo", escribe],
  ]),
  ...apartado("solicitudes", "Fases de la solicitud", [
    ["fases-ver", "015", "Ver las fases y sus fechas"],
    ["fases-excel", "082", "Enviar el Excel de solicitud a la persona", escribe],
    ["fases-recordatorios", "083", "Enviar los recordatorios del Excel", escribe],
    ["fases-excel-recibido", "018", "Registrar el Excel recibido", escribe],
    ["fases-marga", "084", "Registrar el alta en Marga", SOLO_MARGA],
    ["fases-recordatorios-marga", "085", "Enviar los recordatorios de Marga", SOLO_MARGA],
    ["fases-dps", "086", "Registrar el envío del DPS", SOLO_MARGA],
    ["fases-ons", "087", "Registrar el envío a la ONS", SOLO_MARGA],
    ["fases-traspaso", "017", "Registrar el envío del traspaso a la ONS", SOLO_TRASPASO_ESCRIBE],
    ["fases-traspaso-documento", "146", "Abrir el documento de traspaso enviado", SOLO_TRASPASO],
    ["fases-registrar", "088", "Terminar la solicitud y pasar la persona a HPS", escribe],
  ]),
  ...apartado("solicitudes", "Cancelar y corregir", [
    ["fases-correo-cancelacion", "143", "Enviar a la persona el correo de cancelación", escribe],
    ["fases-cancelar", "089", "Cancelar una solicitud", escribe],
    ["fases-desestimar", "090", "Desestimar una solicitud", escribe],
    ["fases-reabrir", "142", "Reabrir una cancelada o desestimada", escribe],
    ["fases-borrar", "091", "Borrar una fase registrada por error", escribe],
    ["fases-recalcular", "092", "Recalcular las fechas de los próximos avisos", escribe],
  ]),
  ...apartado("solicitudes", "Correos y documentos de una fase", [
    ["fases-correo-ver", "093", "Ver el correo antes de enviarlo"],
    ["fases-correo", "024", "Preparar y enviar el correo", escribe],
    ["fases-solo-fecha", "096", "Anotar la fecha sin enviar el correo", escribe],
    ["fases-documentos", "094", "Abrir el Excel enviado y el recibido"],
  ]),
  ...apartado("solicitudes", "Sin pulsar nada", [
    ["avisos-programar", "095", "Programar los recordatorios y la cancelación"],
    ["avisos-quitar", "145", "Quitar los avisos que ya no hacen falta"],
  ]),
  ...apartado("tareas", "Pendientes", [
    ["tareas-ver", "013", "Ver las pendientes por fase y tramitador"],
    ["tareas-abrir", "013", "Abrir la solicitud de una tarea"],
  ]),
];

const ENTIDADES: readonly Pendiente[] = [
  ...apartado("responsables", "Directorio", [
    ["responsables-buscar", "032", "Buscar responsables"],
    ["responsables-alta", "104", "Dar de alta un responsable", escribe],
    ["responsables-editar", "105", "Editar un responsable", escribe],
    ["responsables-eliminar", "106", "Eliminar un responsable", escribe],
  ]),
  ...apartado("justificaciones", "Catálogo", [
    ["justificaciones-buscar", "031", "Buscar por estado y texto"],
    ["justificaciones-alta", "101", "Dar de alta una justificación", escribe],
    ["justificaciones-editar", "102", "Editar una justificación", escribe],
    ["justificaciones-retirar", "103", "Retirar una justificación", escribe],
  ]),
  ...apartado("motivos-plantillas", "Motivos", [
    ["motivos-ver", "033", "Consultar los motivos"],
    ["motivos-alta", "107", "Dar de alta un motivo", escribe],
    ["motivos-editar", "108", "Cambiar el nombre de un motivo", escribe],
    ["motivos-eliminar", "109", "Eliminar un motivo", escribe],
  ]),
  ...apartado("motivos-plantillas", "Plantillas de correo", [
    ["plantillas-ver", "027", "Consultar las plantillas"],
    ["plantillas-editar", "099", "Cambiar una plantilla en una copia de trabajo", escribe],
    ["plantillas-vista", "140", "Ver cómo queda una plantilla cambiada", escribe],
    ["plantillas-publicar", "100", "Publicar una versión nueva", escribe],
    ["plantillas-descartar", "141", "Descartar los cambios", escribe],
  ]),
  ...apartado("correos", "Bandeja de correos", [
    ["correos-consultar", "022", "Consultar y filtrar los correos"],
    ["correos-eliminar", "098", "Eliminar un correo que aún no se ha enviado", escribe],
    ["correos-ver", "023", "Ver un correo"],
    ["correos-reenviar", "097", "Volver a enviar un correo ya enviado", escribe],
    ["correos-prueba", "025", "Enviar un correo de prueba", escribe],
  ]),
  ...apartado("correos", "Sin pulsar nada", [
    ["correos-envio", "028", "Envío automático de los correos"],
    ["correos-informe-diario", "029", "Informe diario por correo"],
  ]),
  {
    clave: "informe-control",
    con: ficha("026"),
    nombre: "Ver el informe de control",
    grupo: "Informe de control",
    lugares: ["informe-control", "correos"],
  },
  ...apartado("configuracion", "Correos, plazos y plantillas", [
    ["configuracion-ver", "034", "Ver la configuración"],
    ["configuracion-cambiar", "034", "Cambiar los plazos, los buzones y las versiones", escribe],
    [
      "configuracion-automaticos",
      "144",
      "Activar o desactivar todos los correos automáticos",
      escribe,
    ],
    ["configuracion-plantillas", "110", "Abrir las plantillas en uso", escribe],
  ]),
];

export const PENDIENTES: readonly Pendiente[] = [
  {
    clave: "buscar-inicio",
    con: ficha("047"),
    nombre: "Buscar en todo HPS desde el inicio",
    lugares: ["inicio"],
  },
  {
    clave: "recalcular",
    con: ficha("003"),
    nombre: "Recalcular estados y contadores",
    lugares: ["inicio"],
  },
  ...INDICADORES,
  {
    clave: "lista-irregulares",
    con: ficha("005 038"),
    nombre: "Irregulares",
    lugares: ["menu-alertas"],
  },
  ...CONSULTAS,
  ...PERSONAL,
  ...OTRAS_PERSONAS,
  ...SOLICITUDES,
  ...ENTIDADES,
];

export function pendientesDe({ lugar, rol, preset }: Contexto): readonly Pendiente[] {
  return PENDIENTES.filter(
    (p) =>
      p.lugares.includes(lugar) &&
      (!p.roles || p.roles.includes(rol)) &&
      (!p.presets || (preset !== undefined && p.presets.includes(preset))),
  );
}
