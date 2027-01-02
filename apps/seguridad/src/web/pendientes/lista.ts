/** What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. */

export type Lugar =
  | "inicio"
  /** Under the specific filters of a type. */
  | "filtros-tipo"
  /** Under the main date of a record form. */
  | "formulario-fecha"
  /** Under the data of a new record or a copy. */
  | "formulario-alta"
  /** Next to the files chosen to be attached. */
  | "adjuntos-elegidos"
  /** Under the criteria that look for the record to relate. */
  | "relacion-criterios"
  /** Above the records found to relate. */
  | "relacion-encontrados"
  /** Under the related records in «Registros con relaciones». */
  | "relacionados";

export type Pendiente = {
  /** Unique, as one capability may show as several actions. */
  clave: string;
  con: readonly string[];
  nombre: string;
  lugar: Lugar;
  /** Types of record that have it. When omitted, all. */
  tipos?: readonly number[];
  /** A condition that the screen cannot check, in words. */
  condicion?: string;
};

/** Every type but «Solicitud de integración». */
const CON_FECHA_DE_HOY = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22];

export const PENDIENTES: readonly Pendiente[] = [
  {
    clave: "aviso-error",
    con: ["SEG-064"],
    nombre: "Aviso automático por correo al administrador cuando hay un error",
    lugar: "inicio",
  },
  {
    clave: "filtro-fecha-hoy",
    con: ["SEG-115"],
    nombre: "Poner la fecha de hoy en la búsqueda",
    lugar: "filtros-tipo",
    tipos: [13, 21, 22],
  },
  {
    clave: "ficha-fecha-hoy",
    con: ["SEG-090"],
    nombre: "Poner la fecha de hoy",
    lugar: "formulario-fecha",
    tipos: CON_FECHA_DE_HOY,
  },
  {
    clave: "alta-adjuntos",
    con: ["SEG-087"],
    nombre: "Elegir los documentos adjuntos antes de guardar",
    lugar: "formulario-alta",
    condicion: "Hasta entonces, se añaden en la ficha ya guardada.",
  },
  {
    clave: "adjunto-abrir-elegido",
    con: ["SEG-118"],
    nombre: "Abrir un archivo elegido antes de subirlo",
    lugar: "adjuntos-elegidos",
  },
  {
    clave: "relacion-sociedad",
    con: ["SEG-106"],
    nombre: "Filtrar por entidad jurídica",
    lugar: "relacion-criterios",
  },
  {
    clave: "relacion-ficha",
    con: ["SEG-084"],
    nombre: "Abrir la ficha de un registro encontrado",
    lugar: "relacion-encontrados",
  },
  {
    clave: "relacion-adjunto",
    con: ["SEG-085"],
    nombre: "Abrir el adjunto de un registro encontrado",
    lugar: "relacion-encontrados",
  },
  {
    clave: "relacion-excel",
    con: ["SEG-086"],
    nombre: "Exportar a Excel los registros encontrados",
    lugar: "relacion-encontrados",
  },
  {
    clave: "relacionado-adjunto",
    con: ["SEG-109"],
    nombre: "Abrir el adjunto de un registro relacionado",
    lugar: "relacionados",
    condicion: "Hasta entonces, se abre desde su ficha.",
  },
];

export function pendientesDe(lugar: Lugar, idTipo?: number): readonly Pendiente[] {
  return PENDIENTES.filter(
    (p) => p.lugar === lugar && (!p.tipos || (idTipo !== undefined && p.tipos.includes(idTipo))),
  );
}
