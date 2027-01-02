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
    ["alta-persona-lista", "037 049", "Dar de alta una persona", escribe],
    ["eliminar-persona", "037", "Eliminar una persona", escribe],
    ["excel-completo", "037", "Exportar a Excel todos los datos"],
  ]),
];

const PERSONAL: readonly Pendiente[] = [
  ...apartado("personal", "Alta", [
    ["alta-persona", "049", "Dar de alta una persona", escribe],
    ["persona-expediente", "007 035", "Buscar y asignar un expediente", escribe],
  ]),
  ...apartado("personal", "Datos generales", [
    ["persona-datos", "050", "Ver los datos"],
    ["persona-editar", "050", "Editar los datos", escribe],
    ["persona-sica", "050", "Abrir su ficha SICA"],
    ["persona-a-historico", "052", "Pasar a histórico", escribe],
  ]),
  ...apartado("personal", "Observaciones", [
    ["observaciones-ver", "051", "Ver las observaciones"],
    ["observaciones-cambiar", "051", "Añadir, editar o borrar una observación", escribe],
  ]),
  ...apartado("personal", "Habilitaciones", [
    ["hps-ver", "053", "Ver las habilitaciones Nacional, OTAN, UE y ESA"],
    ["hps-grabar", "053", "Grabar o eliminar una habilitación", escribe],
    ["hps-no-renovar", "053", "Marcar que no se renueva", escribe],
    ["hps-copiar", "053", "Copiar fechas y grado desde Nacional", escribe],
  ]),
  ...apartado("personal", "Anexos", [
    ["anexos-ver", "054", "Ver y abrir los anexos"],
    ["anexos-cambiar", "054", "Subir o eliminar un anexo", escribe],
    ["anexos-mover", "054", "Pasar anexos entre actuales e históricos", escribe],
  ]),
];

const OTRAS_PERSONAS: readonly Pendiente[] = [
  ...apartado("historico", "Lista", [
    ["historicos-lista", "056", "Ver la lista y filtrar por nombre"],
    ["historicos-excel", "056", "Exportar la lista a Excel"],
    ["historico-eliminar", "057", "Eliminar definitivamente", escribe],
  ]),
  ...apartado("historico", "Ficha", [
    ["historico-datos", "058", "Ver los datos y las observaciones"],
    ["historico-anexos", "059", "Ver y abrir los anexos"],
    ["historico-recuperar", "060", "Devolver a personal activo", escribe],
  ]),
  ...apartado("sica", "Lista", [
    ["sica-lista", "062", "Ver la lista y filtrar por nombre"],
    ["sica-excel", "062", "Exportar la lista a Excel"],
    ["sica-alta", "064", "Dar de alta una persona", escribe],
    ["sica-eliminar", "063", "Eliminar una persona y sus anexos", escribe],
  ]),
  ...apartado("sica", "Ficha", [
    ["sica-ficha", "065", "Ver la ficha y abrir su anexo"],
    ["sica-editar", "065", "Editar la ficha y su anexo", escribe],
  ]),
  ...apartado("subcontratas", "Lista", [
    ["subcontratas-lista", "066", "Ver la lista y filtrarla"],
    ["subcontratas-excel", "066", "Exportar la lista a Excel"],
    ["subcontrata-alta", "067", "Dar de alta una ficha", escribe],
  ]),
  ...apartado("subcontratas", "Datos generales", [
    ["subcontrata-datos", "067", "Ver los datos"],
    ["subcontrata-editar", "067", "Editar los datos", escribe],
  ]),
  ...apartado("subcontratas", "Habilitaciones", [
    ["subcontrata-hps-ver", "068", "Ver las habilitaciones"],
    ["subcontrata-hps-grabar", "068", "Grabar, eliminar o copiar habilitaciones", escribe],
  ]),
  ...apartado("subcontratas", "Anexos", [
    ["subcontrata-anexos-ver", "069", "Ver y abrir los anexos"],
    ["subcontrata-anexos-cambiar", "069", "Adjuntar o eliminar un anexo", escribe],
  ]),
  ...apartado("indicadores", "Sobre la lista elegida", [
    ["indicadores-actualizar", "048", "Actualizar los contadores"],
    ["indicadores-empresa", "048", "Filtrar por empresa los pendientes de curso"],
    ["indicadores-ficha", "048", "Abrir la ficha de una persona"],
    ["indicadores-correos", "048", "Copiar los correos de la lista"],
  ]),
];

const SOLO_MARGA: Opciones = {
  ...escribe,
  condicion: "Solo en Alta, Renovación y Elevación de grado.",
};

const SOLICITUDES: readonly Pendiente[] = [
  ...apartado("solicitudes", "Bandeja", [
    ["solicitudes-consultar", "012", "Consultar y filtrar las solicitudes"],
    ["solicitudes-excel", "012", "Exportar la lista a Excel"],
    ["solicitudes-actividad", "012 014 016", "Ver el registro de actividad"],
    ["solicitudes-recalcular", "012", "Recalcular los estados", escribe],
    ["solicitudes-reprogramar", "012", "Reprogramar los correos automáticos", escribe],
    ["solicitudes-eliminar", "012", "Eliminar una solicitud", escribe],
  ]),
  ...apartado("solicitudes", "Nueva solicitud", [
    ["solicitud-nueva", "014", "Iniciar un alta o un traspaso", escribe],
    ["solicitud-renovacion", "016 036", "Renovar o elevar el grado de una persona", escribe],
    ["solicitud-expediente", "035", "Buscar un expediente y ver su detalle"],
    ["solicitud-responsable", "032", "Elegir o crear un responsable", escribe],
    ["solicitud-justificacion", "031", "Elegir una justificación", escribe],
  ]),
  ...apartado("solicitudes", "Datos de la solicitud", [
    ["solicitud-datos", "014 016", "Ver los datos"],
    ["solicitud-editar", "014 016", "Editar los datos", escribe],
    ["solicitud-avisos", "014 016", "Activar o desactivar los correos automáticos", escribe],
    ["solicitud-tipo", "019", "Cambiar el tipo", escribe],
  ]),
  ...apartado("solicitudes", "Fases de la solicitud", [
    ["fases-ver", "015 016 017", "Ver las fechas de cada fase"],
    ["fases-excel", "015 016 017", "Registrar o borrar el envío del Excel", escribe],
    ["fases-excel-recibido", "018", "Adjuntar el Excel recibido", escribe],
    ["fases-correo", "024", "Enviar el correo de una fase o grabar solo la fecha", escribe],
    ["fases-recordatorios", "015 016 017 024", "Enviar recordatorios", escribe],
    ["fases-marga", "015 016", "Registrar el alta en Marga", SOLO_MARGA],
    ["fases-dps", "015 016", "Registrar el envío de la DPS y el registro en ONS", SOLO_MARGA],
    [
      "fases-traspaso",
      "017",
      "Adjuntar y registrar el envío del traspaso a la ONS",
      { ...escribe, condicion: "Solo en Traspaso." },
    ],
    ["fases-cancelar", "015 016 017", "Cancelar o desestimar", escribe],
    ["fases-registrar", "015 016 017", "Registrar en HPS", escribe],
    ["fases-documentos", "015 016 017", "Ver los correos y abrir los Excel"],
  ]),
  ...apartado("tareas", "Pendientes", [
    ["tareas-ver", "013", "Ver las pendientes por fase y tramitador"],
    ["tareas-abrir", "013", "Abrir la solicitud de una tarea"],
  ]),
];

const ENTIDADES: readonly Pendiente[] = [
  ...apartado("responsables", "Directorio", [
    ["responsables-buscar", "032", "Buscar responsables"],
    ["responsables-cambiar", "032", "Dar de alta, editar o eliminar", escribe],
  ]),
  ...apartado("justificaciones", "Catálogo", [
    ["justificaciones-buscar", "031", "Buscar por estado y texto"],
    ["justificaciones-cambiar", "031", "Dar de alta, editar o desactivar", escribe],
  ]),
  ...apartado("motivos-plantillas", "Motivos", [
    ["motivos-ver", "033", "Consultar los motivos"],
    ["motivos-cambiar", "033", "Dar de alta, renombrar o eliminar", escribe],
  ]),
  ...apartado("motivos-plantillas", "Plantillas de correo", [
    ["plantillas-ver", "027", "Ver las plantillas"],
    ["plantillas-publicar", "027", "Editar, probar y publicar una versión", escribe],
  ]),
  ...apartado("correos", "Bandeja de correos", [
    ["correos-consultar", "022", "Consultar y filtrar los correos"],
    ["correos-eliminar", "022", "Eliminar un correo pendiente o programado", escribe],
    ["correos-ver", "023", "Ver un correo"],
    ["correos-reenviar", "023", "Editar un pendiente o reenviar un enviado", escribe],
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
    ["configuracion-cambiar", "034", "Cambiar la configuración", escribe],
  ]),
];

export const PENDIENTES: readonly Pendiente[] = [
  {
    clave: "buscar-inicio",
    con: ficha("003"),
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
