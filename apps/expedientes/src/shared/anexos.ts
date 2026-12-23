/*
 * Anexos del expediente (pestaña Anexos de la ficha; EXP-115 a EXP-117) y el enlace de SharePoint
 * (EXP-088): la clave de almacenamiento, la validación del nombre y la del enlace. Dominio puro: lo usan
 * el servidor y la web.
 *
 * Clave derivada `ANEXOS/<idexpediente con 5 cifras>/<nombre>` (L3 de `odd/tasks/anexos.md`): es la ruta que
 * construye el Access (`getURLDirectorioExpediente`, `modules/FUNCIONES UTILES.bas:2313-2324`, con
 * `Entorno.URLDirectorioDocumentacion` = raíz de la aplicación + `ANEXOS\`, `classes/Entorno.cls:2107`, y
 * `ExpedienteAnexo.URLDocumento`, `classes/ExpedienteAnexo.cls:82`), con `/` en lugar de `\`. La base solo
 * guarda el nombre (`TbExpedientesAnexos.NombreDocumento`); la raíz es configuración.
 */

/** Máximo de caracteres del nombre (L3: 255; el máximo de las 818 filas del ensayo es 105). */
export const MAX_NOMBRE_ANEXO = 255;

/**
 * Lista blanca de extensiones (sin punto, en minúsculas). El Access no filtra: su selector admite «All Files»
 * (`modules/FUNCIONES UTILES.bas:2228`). La lista es una propuesta de la web (documentos, hojas, presentaciones,
 * correos, imágenes y comprimidos habituales) contrastada con las 818 filas del ensayo (pdf 771, txt 34, msg 6,
 * xsig 4, png 1, yml 1, xlsx 1; SANEAMIENTO, L4 de `odd/tasks/anexos.md`); excluye lo ejecutable y lo que un
 * navegador interpreta (`exe`, `bat`, `js`, `html`, `svg`…).
 *
 * SOLO SE APLICA AL AÑADIR (`motivoNombreAnexoNoValido`): un anexo que ya existe con otra extensión se sigue
 * pudiendo abrir y eliminar desde la web, porque el Access no filtra y hay ficheros heredados con cualquier nombre.
 */
export const EXTENSIONES_ANEXO = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "ppt",
  "pptx",
  "pps",
  "ppsx",
  "txt",
  "csv",
  "rtf",
  "odt",
  "ods",
  "odp",
  "msg",
  "eml",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "zip",
  "7z",
  "rar",
  "xml",
  "mpp",
  "vsd",
  "vsdx",
  "dwg",
  "xsig",
  "yml",
] as const;

export const MENSAJES_ANEXOS = {
  vacio: "El nombre del documento es obligatorio.",
  caracteres:
    'El nombre del documento no puede llevar barras ni los caracteres \\ / : * ? " < > | ni caracteres de control.',
  puntosSeguidos: "El nombre del documento no puede contener «..».",
  largo: `El nombre del documento no puede superar los ${MAX_NOMBRE_ANEXO} caracteres.`,
  extension: `La extensión del documento no está permitida. Extensiones admitidas: ${EXTENSIONES_ANEXO.join(", ")}.`,
  repetido: "Ya hay un anexo con ese nombre en el expediente.",
  /** `Form_FormExpedienteDocumentacion.cls:101` (sin tilde, tal cual). */
  noAutorizadoEliminar: "Operacion no autorizada",
  /** `Form_FormExpedienteDocumentacion.cls:107`. */
  confirmarEliminar: "¿Desea realmente eliminar el anexo seleccionado?",
  soloPerfil: "Solo las personas tramitadoras pueden añadir anexos al expediente.",
  noEncontrado: "Anexo no encontrado.",
  /** `AbrirEnLocal`, `modules/FUNCIONES UTILES.bas:3081-3084` (sin la ruta del servidor). */
  ficheroNoAccesible: "No es accesible el archivo que se pretende abrir.",
  sinAlmacen: "El almacenamiento de anexos no está configurado en el servidor.",
  reservado:
    "El nombre del documento no puede ser un nombre reservado de Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9).",
  tipoNoAdmitido: "El documento debe enviarse como application/octet-stream.",
  noGuardado: "No se ha podido guardar el documento.",
  demasiadoGrande: (maxBytes: number) =>
    `El documento supera el tamaño máximo de ${Math.max(1, Math.round(maxBytes / 1024 / 1024))} MB.`,
  enlaceNoValido: "El acceso a SharePoint debe ser un enlace http o https válido.",
} as const;

/** El nombre en forma NFC: la que se guarda y con la que se compara (los nombres con tildes pueden llegar descompuestos). */
export const nombreAnexoNfc = (nombre: string): string => nombre.normalize("NFC");

/** `Format(IDExpediente, "00000")`: al menos cinco cifras. */
export const idDirectorioAnexos = (idExpediente: number): string => {
  if (!Number.isSafeInteger(idExpediente) || idExpediente < 1) {
    throw new Error(`Id de expediente no válido para la clave de anexos: ${idExpediente}`);
  }
  return String(idExpediente).padStart(5, "0");
};

/** `ANEXOS/<id con 5 cifras>/<nombre en NFC>`. Quien la usa debe haber validado antes el nombre. */
export const claveAnexo = (idExpediente: number, nombre: string): string =>
  `ANEXOS/${idDirectorioAnexos(idExpediente)}/${nombreAnexoNfc(nombre)}`;

const esDeControl = (c: string) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f;

/** Si el texto lleva un carácter prohibido en Windows (`\ / : * ? " < > |`) o de control. */
export const llevaCaracteresProhibidos = (texto: string): boolean =>
  [...texto].some((c) => esDeControl(c) || '\\/:*?"<>|'.includes(c));

/**
 * Nombres de dispositivo de Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9), con o sin extensión y sin distinguir
 * mayúsculas: la carpeta es un recurso de Windows (SMB) y el Access nunca pudo crearlos. Solo se aplica al añadir.
 */
const RESERVADO = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export const esNombreReservado = (nombre: string): boolean =>
  RESERVADO.test((nombre.split(".")[0] ?? "").replace(/[ ]+$/, ""));

/** Misma comparación que Jet (`TextCompare`) para los duplicados: sin distinguir mayúsculas ni forma Unicode. */
const clave = (nombre: string): string => nombreAnexoNfc(nombre).toLowerCase();

/**
 * Por qué un nombre no vale como anexo, o `null` si vale. `existentes` son los nombres que ya tiene ese
 * expediente. Orden de las comprobaciones: vacío, caracteres, «..», longitud, extensión y repetido.
 */
export function motivoNombreAnexoNoValido(
  nombre: string,
  existentes: readonly string[] = [],
): string | null {
  const nfc = nombreAnexoNfc(nombre);
  const punto = nfc.lastIndexOf(".");
  if (nfc.trim() === "" || (punto >= 0 && nfc.slice(0, punto).trim() === "")) {
    return MENSAJES_ANEXOS.vacio;
  }
  if (llevaCaracteresProhibidos(nfc)) return MENSAJES_ANEXOS.caracteres;
  if (nfc.includes("..")) return MENSAJES_ANEXOS.puntosSeguidos;
  if (esNombreReservado(nfc)) return MENSAJES_ANEXOS.reservado;
  if (nfc.length > MAX_NOMBRE_ANEXO) return MENSAJES_ANEXOS.largo;
  const extension = punto < 0 ? "" : nfc.slice(punto + 1).toLowerCase();
  if (!(EXTENSIONES_ANEXO as readonly string[]).includes(extension))
    return MENSAJES_ANEXOS.extension;
  const buscado = clave(nfc);
  if (existentes.some((e) => clave(e) === buscado)) return MENSAJES_ANEXOS.repetido;
  return null;
}

/** Un enlace `http://` o `https://` con host, tal cual (sin espacios al principio ni al final). */
export function esEnlaceHttp(valor: string): boolean {
  if (valor !== valor.trim() || !/^https?:\/\/[^/\s?#]/i.test(valor)) return false;
  try {
    const url = new URL(valor);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * EXP-088 (S5): el acceso a SharePoint sigue siendo texto y se abre como enlace, así que lo que se escribe debe
 * ser un enlace http(s). El Access no lo valida (`Form_FormExpedienteGeneral.cls:186-189` lo pasa tal cual a
 * `ShellExecute`). Un valor vacío vale, y también el que ya estaba guardado (`guardado`): los datos del legacy
 * no se tocan ni impiden guardar otros cambios.
 */
export function motivoAccesoSharePointNoValido(nuevo: string, guardado = ""): string | null {
  if (nuevo === "" || nuevo === guardado || esEnlaceHttp(nuevo)) return null;
  return MENSAJES_ANEXOS.enlaceNoValido;
}

/** Un anexo de la lista de la pestaña (`TbExpedientesAnexos`: id y nombre). */
export type Anexo = { id: number; nombre: string };
export type RespuestaAnexos = {
  /** Si el servidor tiene almacén de anexos configurado: sin él no se puede añadir, abrir ni eliminar. */
  almacen: boolean;
  anexos: Anexo[];
};
