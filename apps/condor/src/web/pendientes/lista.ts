/** What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. */

import type { DatosSolicitud, Pestana } from "../../shared/datos-solicitud.js";
import type { Me } from "../../shared/me.js";

type Rol = Me["rol"];
type Tipo = DatosSolicitud["tipo"];

export type Lugar =
  | "menu"
  | "inicio"
  | "solicitudes"
  /** Actions of the current phase, as `GenerarHTML_VisualizadorDeEstado` draws them. */
  | "fase"
  /** Buttons of `frmGestionSolicitud`. */
  | "ficha"
  | "adjuntos"
  /** «Datos específicos», above the tabs. */
  | "datos"
  /** One tab of «Datos específicos». */
  | "bloque"
  | "peticiones"
  | "peticion"
  /** What the application does alone: the mails of a solicitud and the entries of each log. */
  | "correos"
  | "registro-cambios"
  | "registro-errores";

export type Pendiente = {
  /** Unique, as one capability can show in several places. */
  clave: string;
  con: readonly string[];
  nombre: string;
  lugares: readonly Lugar[];
  /** When omitted, every role. */
  roles?: readonly Rol[];
  /** Ids of the states where the Access offers it. When omitted, every state. */
  estados?: readonly number[];
  tipo?: Tipo;
  pestana?: Pestana;
  /** Data of the record that the Access also looks at. */
  si?: "conMotivo" | "altaPosible";
  /** A condition that the screen cannot check, in words. */
  condicion?: string;
  /** It undoes work: drawn apart, as the Access does. */
  peligro?: boolean;
  /** Its caption names the next phase. */
  aSiguiente?: boolean;
};

/**
 * Caption as the Access writes it (`WorkflowServicio.cls:252` and `:334` at 26be0a2), with the next phase and the
 * version of the draft if they are known.
 */
export function rotulo(
  { clave, nombre, aSiguiente }: Pendiente,
  siguiente?: string,
  borrador?: string,
): string {
  if (aSiguiente && siguiente) return `Avanzar a '${siguiente}'`;
  return clave === "exportar-borrador" && borrador ? `${nombre} (${borrador})` : nombre;
}

export type Contexto = {
  lugar: Lugar;
  /** Only needed where the Access looks at it. */
  rol?: Rol;
  /** Null if it cannot be known: then nothing is left out for the state. */
  estado?: number | null;
  tipo?: Tipo;
  pestana?: Pestana;
  /** There is a rejection by Calidad to correct. */
  conMotivo?: boolean;
  /** Petition approved and without solicitud. */
  altaPosible?: boolean;
};

/** Calidad and Administrador. */
const GESTION: readonly Rol[] = ["administrador", "calidad"];
const ABIERTAS = [1, 2, 3, 4, 5, 6, 7, 8];
const ENTRADAS: readonly Lugar[] = ["solicitudes", "menu", "inicio"];

const DE_LA_FASE: readonly Pendiente[] = (
  [
    ["avanzar", ["CON-103", "CON-104"], "Avanzar a la fase siguiente", [1, 2], GESTION],
    ["avanzar-desarrollo", ["CON-052"], "Avanzar a la fase siguiente", [3]],
    ["aceptar-tecnica", ["CON-053"], "Aceptar y Avanzar", [4], GESTION],
    ["devolver-tecnica", ["CON-054"], "Rechazar (Devolver a Técnico)", [4], GESTION],
    ["exportar-borrador", ["CON-058"], "Exportar borrador", [5], GESTION],
    ["enviar-rac", ["CON-059"], "Enviado a RAC", [5], GESTION],
    ["aprobar-rac", ["CON-060"], "Aprobado sin comentarios", [6]],
    ["comentarios-rac", ["CON-061"], "Revisado con comentarios", [6]],
    ["importar-rac", ["CON-062"], "Importar Word con comentarios RAC", [6]],
    ["generar-pdf", ["CON-064"], "Generar PDF firma", [7]],
    ["adjuntar-firmado", ["CON-065"], "Adjuntar PDF firmado (Aprobar)", [7]],
    [
      "deshacer-fase",
      ["CON-057", "CON-098", "CON-099", "CON-101"],
      "RESET FASE",
      [3, 4, 5, 7],
      GESTION,
    ],
    ["deshacer-revision", ["CON-100"], "RESET FASE", [6]],
    ["reabrir", ["CON-102"], "RESET FASE", [8], GESTION],
  ] as const
).map(
  ([clave, con, nombre, estados, roles]: readonly [
    string,
    readonly string[],
    string,
    readonly number[],
    (readonly Rol[])?,
  ]) => ({
    clave,
    con,
    nombre,
    estados,
    roles,
    lugares: ["fase"],
    peligro: nombre === "RESET FASE",
    aSiguiente: clave.startsWith("avanzar"),
  }),
);

const BLOQUES: [Pestana, nombre: string, conPredeterminados: boolean][] = [
  ["general", "General", true],
  ["detalle", "Detalle y descripción", false],
  ["motivos", "Motivos", false],
  ["aprobacion", "Aprobación del suministrador", true],
  ["rac", "RAC", true],
  ["autoridad", "Autoridad competente", false],
];

/**
 * For each type: its guided form, the first of the six ids of its blocks, in the order of the tabs, and the decision
 * «No aprobado», which is saved in the last one.
 */
const TIPOS: [Tipo, guiada: string, primero: number, noAprobado: string][] = [
  ["PC", "CON-022", 24, "CON-105"],
  ["PC_SUB", "CON-030", 32, "CON-106"],
  ["CD_CA", "CON-038", 39, "CON-107"],
  ["CD_CA_SUB", "CON-045", 46, "CON-108"],
];

const DE_LOS_DATOS: readonly Pendiente[] = TIPOS.flatMap(([tipo, guiada, primero, noAprobado]) => [
  {
    clave: `avance-guiado-${tipo}`,
    // Saving «General» can hand it to the Técnico, and completing the technical part, to Calidad.
    con: [guiada, "CON-088", "CON-089"],
    nombre: "Guardar y avanzar de fase",
    lugares: ["datos"],
    tipo,
  } satisfies Pendiente,
  ...BLOQUES.flatMap(([pestana, bloque, conPredeterminados], i) => {
    const acciones: [string, string, string][] = [
      ["guardar", `CON-0${primero + i}`, `Guardar «${bloque}»`],
    ];
    if (conPredeterminados) {
      acciones.push(
        ["cargar", "CON-077", "Cargar datos predeterminados"],
        ["restaurar", "CON-078", "Restaurar datos"],
      );
    }
    return acciones.map(
      ([accion, con, nombre]): Pendiente => ({
        clave: `${accion}-${tipo}-${pestana}`,
        con: accion === "guardar" && pestana === "autoridad" ? [con, noAprobado] : [con],
        nombre,
        lugares: ["bloque"],
        tipo,
        pestana,
      }),
    );
  }),
]);

export const PENDIENTES: readonly Pendiente[] = [
  {
    clave: "nueva-solicitud",
    con: ["CON-002", "CON-007"],
    nombre: "Nueva solicitud",
    lugares: ENTRADAS,
    roles: GESTION,
  },
  {
    clave: "buscar-expediente",
    con: ["CON-019"],
    nombre: "Elegir el expediente de la nueva solicitud",
    lugares: ["solicitudes"],
    roles: GESTION,
  },
  {
    clave: "asociar-no-conformidad",
    con: ["CON-086"],
    nombre: "Asociar una No Conformidad",
    lugares: ["solicitudes"],
    roles: GESTION,
  },
  {
    clave: "cambiar-ordinal",
    con: ["CON-087"],
    nombre: "Cambiar el número de orden del código",
    lugares: ["solicitudes"],
    roles: GESTION,
  },
  ...DE_LA_FASE,
  {
    clave: "corregir-motivo",
    con: ["CON-109"],
    nombre: "Actualizar",
    lugares: ["fase"],
    roles: GESTION,
    estados: [3],
    si: "conMotivo",
  },
  {
    clave: "editar-pre-registro",
    con: ["CON-076"],
    nombre: "Editar Pre-registro",
    lugares: ["ficha"],
    roles: GESTION,
    estados: [1, 2, 3, 4],
  },
  {
    clave: "rechazar",
    con: ["CON-011"],
    nombre: "Rechazar CONDOR",
    lugares: ["ficha"],
    roles: GESTION,
    estados: ABIERTAS,
  },
  {
    clave: "deshacer-rechazo",
    con: ["CON-075"],
    nombre: "Deshacer rechazo",
    lugares: ["ficha"],
    roles: GESTION,
    estados: [9],
  },
  {
    clave: "eliminar",
    con: ["CON-012"],
    nombre: "Eliminar Solicitud",
    lugares: ["ficha"],
    roles: ["administrador"],
    estados: [1, 2, 3, 4, 5, 6, 7, 9],
  },
  {
    clave: "anadir-adjunto",
    con: ["CON-067"],
    nombre: "Añadir adjunto",
    lugares: ["adjuntos"],
    roles: GESTION,
    estados: ABIERTAS,
  },
  {
    clave: "eliminar-adjunto",
    con: ["CON-068"],
    nombre: "Eliminar adjunto",
    lugares: ["adjuntos"],
    roles: GESTION,
    estados: ABIERTAS,
    condicion: "No los que genera la aplicación.",
  },
  ...DE_LOS_DATOS,
  {
    clave: "nueva-peticion",
    con: ["CON-069"],
    nombre: "Nueva petición",
    lugares: ["peticiones"],
    roles: GESTION,
  },
  {
    clave: "editar-peticion",
    con: ["CON-070"],
    nombre: "Editar petición",
    lugares: ["peticion"],
    roles: GESTION,
  },
  {
    clave: "eliminar-peticion",
    con: ["CON-071"],
    nombre: "Eliminar petición",
    lugares: ["peticion"],
    roles: GESTION,
  },
  {
    clave: "sustituir-documento",
    con: ["CON-072"],
    nombre: "Sustituir el documento original",
    lugares: ["peticion"],
    roles: GESTION,
  },
  {
    clave: "vincular-solicitud",
    con: ["CON-073"],
    nombre: "Vincular o cambiar la solicitud",
    lugares: ["peticion"],
    roles: GESTION,
  },
  {
    clave: "quitar-solicitud",
    con: ["CON-112"],
    nombre: "Quitar la solicitud vinculada",
    lugares: ["peticion"],
    roles: GESTION,
  },
  {
    clave: "alta-desde-peticion",
    con: ["CON-074"],
    nombre: "Dar de alta la solicitud",
    lugares: ["peticion"],
    roles: GESTION,
    si: "altaPosible",
  },
  {
    clave: "correo-fase",
    con: ["CON-092"],
    nombre: "Correo al cambiar de fase",
    lugares: ["correos"],
    estados: [1, 2, 3, 4, 5, 6, 7],
  },
  {
    clave: "correo-deshacer",
    con: ["CON-093"],
    nombre: "Correo al deshacer una fase",
    lugares: ["correos"],
    estados: [3, 4, 5, 6, 7, 8],
  },
  {
    clave: "correo-rechazo",
    con: ["CON-095"],
    nombre: "Correo al rechazar el CONDOR",
    lugares: ["correos"],
    estados: ABIERTAS,
  },
  {
    clave: "correo-eliminar",
    con: ["CON-094"],
    nombre: "Correo al eliminar la solicitud",
    lugares: ["correos"],
    estados: [1, 2, 3, 4, 5, 6, 7, 9],
  },
  {
    clave: "anotar-cambios",
    con: ["CON-096"],
    nombre: "Anotar cada cambio de una solicitud",
    lugares: ["registro-cambios"],
    roles: ["administrador"],
  },
  {
    clave: "anotar-errores",
    con: ["CON-097"],
    nombre: "Anotar cada error de la aplicación",
    lugares: ["registro-errores"],
    roles: ["administrador"],
  },
];

export function pendientesDe(contexto: Contexto): readonly Pendiente[] {
  const { lugar, rol, estado, tipo, pestana } = contexto;
  return PENDIENTES.filter(
    (p) =>
      p.lugares.includes(lugar) &&
      (!p.roles || (rol !== undefined && p.roles.includes(rol))) &&
      (!p.estados || estado == null || p.estados.includes(estado)) &&
      (!p.tipo || p.tipo === tipo) &&
      (!p.pestana || p.pestana === pestana) &&
      (!p.si || contexto[p.si] === true),
  );
}
