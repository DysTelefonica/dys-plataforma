import { z } from "zod";

/*
 * Alta de un usuario técnico desde la pestaña Entidades de la ficha (botón «+» de Responsables,
 * `ComandoNuevoTecnico` → `FormUsuarioRegistradoAlta` → `UsuarioRegistrado_Alta`; legacy
 * `modUsuarioRegistradoHelper.bas:47-57, :160-240, :419-534`). Los mensajes literales son los del legacy.
 */

/** `IDAplicacion` de Expedientes en la Lanzadera (`modUsuarioRegistradoHelper.bas:39`). */
export const ID_APLICACION_EXPEDIENTES = 19;
/** Tope de `varchar(255)` de `nombre`, `correousuario` y `matricula`. */
export const MAX_TEXTO_USUARIO = 255;
const DOMINIO_CORREO = "@telefonica.com";

export const MENSAJES_USUARIO_TECNICO = {
  soloPerfil: "Solo las personas tramitadoras pueden dar de alta usuarios técnicos.",
  suplantando: "No puede dar de alta usuarios técnicos mientras actúa como otra persona.",
  faltaNombre: "Ha de indicar el nombre",
  faltaCorreo: "Ha de indicar el correo",
  formatoCorreo: "Ha de indicar el correo con formato válido",
  deBaja: "El usuario está de baja en la Lanzadera; pida al administrador que lo reactive",
  nombreRepetido: "Ya existe en la base de datos un nombre idéntico",
  matriculaRepetida: "Ya existe en la base de datos una Matricula idéntica",
  usuarioRedRepetido: "Ya existe en la base de datos un Usuario de Red idéntico",
  nombreLargo: `El nombre no puede superar los ${MAX_TEXTO_USUARIO} caracteres`,
  correoLargo: `El correo no puede superar los ${MAX_TEXTO_USUARIO} caracteres`,
  matriculaLarga: `La matrícula no puede superar los ${MAX_TEXTO_USUARIO} caracteres`,
} as const;

/** Título del aviso de la matrícula asignada (`Form_FormUsuarioRegistradoAlta.cls`, `MsgBox … "Matrícula asignada"`). */
export const TITULO_MATRICULA_ASIGNADA = "Matrícula asignada";
/** Título de la pregunta del correo que ya existe (`MsgBox … "Usuario existente"`). */
export const TITULO_USUARIO_EXISTENTE = "Usuario existente";

/** `UsuarioRegistrado_MensajeMatriculaAsignada`. */
export const mensajeMatriculaAsignada = (matricula: string) =>
  `Se ha asignado la matrícula ${matricula}`;

/** `UsuarioRegistrado_MensajeCorreoExistente`. */
export const preguntaCorreoExistente = (nombre: string, usuarioRed: string) =>
  `El correo ya pertenece a ${nombre} (${usuarioRed}). ¿Darle el permiso de técnico?`;

export const altaUsuarioTecnicoSchema = z.strictObject({
  nombre: z.string(),
  correo: z.string(),
  matricula: z.string().nullish(),
});
export type AltaUsuarioTecnico = z.infer<typeof altaUsuarioTecnicoSchema>;

/** Los tres campos ya recortados: nombre y matrícula con `Trim`, el correo además en minúsculas. */
export type DatosAltaTecnico = { nombre: string; correo: string; matricula: string };

/** Longitud en caracteres, como cuenta `varchar(255)` (un emoji cuenta uno, no dos). */
const longitud = (texto: string) => [...texto].length;

/** `Trim$` de nombre y matrícula; `LCase$(Trim$())` del correo. */
export const normalizarAltaTecnico = (cuerpo: AltaUsuarioTecnico): DatosAltaTecnico => ({
  nombre: cuerpo.nombre.trim(),
  correo: cuerpo.correo.trim().toLowerCase(),
  matricula: (cuerpo.matricula ?? "").trim(),
});

/**
 * `FormatoCorreoValido`: «<local>@telefonica.com» (`modUsuarioRegistradoHelper.bas:79-95`), sin espacios, con una sola
 * «@», parte local no vacía y el dominio al final. No exige «.» antes de la «@».
 */
export function formatoCorreoValido(correo: string): boolean {
  const c = correo.toLowerCase();
  if (c.includes(" ")) return false;
  if (c.length <= DOMINIO_CORREO.length) return false;
  if (!c.endsWith(DOMINIO_CORREO)) return false;
  return !c.slice(0, c.length - DOMINIO_CORREO.length).includes("@");
}

/**
 * Las validaciones del helper en su orden (nombre, correo, formato; `:453-465`), más el tope de `varchar(255)`, que el
 * legacy dejaba al motor. Devuelve el mensaje del primer fallo o `null`.
 */
export function validarAltaTecnico(d: DatosAltaTecnico): string | null {
  if (d.nombre === "") return MENSAJES_USUARIO_TECNICO.faltaNombre;
  if (d.correo === "") return MENSAJES_USUARIO_TECNICO.faltaCorreo;
  if (!formatoCorreoValido(d.correo)) return MENSAJES_USUARIO_TECNICO.formatoCorreo;
  if (longitud(d.nombre) > MAX_TEXTO_USUARIO) return MENSAJES_USUARIO_TECNICO.nombreLargo;
  if (longitud(d.correo) > MAX_TEXTO_USUARIO) return MENSAJES_USUARIO_TECNICO.correoLargo;
  if (longitud(d.matricula) > MAX_TEXTO_USUARIO) return MENSAJES_USUARIO_TECNICO.matriculaLarga;
  return null;
}

/** El usuario que ya tiene ese correo (`UsuarioRegistrado_BuscarPorCorreo`), activo o de baja. */
export const usuarioExistenteSchema = z.object({ nombre: z.string(), usuarioRed: z.string() });
export type UsuarioExistente = z.infer<typeof usuarioExistenteSchema>;

export const respuestaExistenteSchema = z.object({ existente: usuarioExistenteSchema.nullable() });
export type RespuestaExistente = z.infer<typeof respuestaExistenteSchema>;

export const respuestaAltaTecnicoSchema = z.object({
  /** `TbUsuariosAplicaciones.ID` del usuario creado o existente. */
  id: z.number().int(),
  /** `true` si se ha creado la fila del usuario; `false` si solo se ha dado el permiso a uno existente. */
  creado: z.boolean(),
  /** La matrícula `T-AUT-NNN` asignada al dejarla vacía; `null` si no se ha asignado ninguna. */
  matriculaAsignada: z.string().nullable(),
});
export type RespuestaAltaTecnico = z.infer<typeof respuestaAltaTecnicoSchema>;
