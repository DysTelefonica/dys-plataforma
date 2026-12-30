import { z } from "zod";
import { enteroPositivoParam, paramsFichaRegistroSchema } from "./ficha.js";
import { esIdTipoValido } from "./tipos.js";

/** Maximum attachment size in bytes (25 MiB). */
export const MAX_BYTES_ADJUNTO = 25 * 1024 * 1024;

/** Maximum length for `tb0adjuntos.nombreadjuntolocal` (`varchar(255)`). */
export const MAX_LONGITUD_NOMBRE_ADJUNTO = 255;

/** HTTP header carrying the URL-encoded original filename on attachment uploads. */
export const CABECERA_NOMBRE_ADJUNTO = "X-Nombre-Archivo";

/** Machine-readable code returned with `409 Conflict` when a relation already exists in either direction. */
export const CODIGO_RELACION_DUPLICADA = "relacion_duplicada";

/** Machine-readable code returned with `409 Conflict` when an attachment with the same local name already exists. */
export const CODIGO_ADJUNTO_DUPLICADO = "adjunto_duplicado";

const MAX_INT32 = 2_147_483_647;
const PATRON_EXTENSION_SEGURA = /^[a-z0-9]{1,16}$/;

/** Request payload for `POST /api/registros/:idTipo/:id/relaciones`. */
export const cuerpoCrearRelacionSchema = z.object({
  idTipoDestino: z
    .number({ error: "Debe indicar el tipo de registro de destino." })
    .int("El tipo de registro de destino debe ser un número entero.")
    .refine(esIdTipoValido, {
      message: "El tipo de registro de destino no existe en el catálogo.",
    }),
  idRegistroDestino: z
    .number({ error: "Debe indicar el identificador del registro de destino." })
    .int("El identificador del registro de destino debe ser un número entero.")
    .min(1, "El identificador del registro de destino debe ser positivo.")
    .max(MAX_INT32, "El identificador del registro de destino está fuera de rango."),
});
export type CuerpoCrearRelacion = z.infer<typeof cuerpoCrearRelacionSchema>;

/** Path parameters for `DELETE /api/registros/:idTipo/:id/relaciones/:idRelacion`. */
export const paramsRelacionRegistroSchema = paramsFichaRegistroSchema.extend({
  idRelacion: enteroPositivoParam("Identificador de relación"),
});
export type ParamsRelacionRegistro = z.infer<typeof paramsRelacionRegistroSchema>;

export type ResultadoNombreAdjunto = { ok: true; nombre: string } | { ok: false; error: string };

const tieneControlOSeparador = (texto: string): boolean =>
  [...texto].some((caracter) => {
    const codigo = caracter.charCodeAt(0);
    return codigo < 0x20 || codigo === 0x7f || caracter === "/" || caracter === "\\";
  });

/**
 * Validates and normalizes an uploaded attachment's original display filename (`nombreadjuntolocal`).
 * Rejects empty strings, `.` / `..`, path separators (`/`, `\`), NUL/control characters, and names over 255 chars.
 */
export function sanearNombreLocalAdjunto(crudo: string): ResultadoNombreAdjunto {
  if (typeof crudo !== "string") {
    return { ok: false, error: "El nombre del archivo es obligatorio." };
  }
  if (tieneControlOSeparador(crudo)) {
    return { ok: false, error: "El nombre del archivo contiene caracteres no permitidos." };
  }
  const nombre = crudo.normalize("NFC").trim();
  if (nombre.length === 0) {
    return { ok: false, error: "El nombre del archivo es obligatorio." };
  }
  if (nombre === "." || nombre === "..") {
    return { ok: false, error: "El nombre del archivo no es válido." };
  }
  if (nombre.length > MAX_LONGITUD_NOMBRE_ADJUNTO) {
    return {
      ok: false,
      error: `El nombre del archivo no puede superar los ${MAX_LONGITUD_NOMBRE_ADJUNTO} caracteres.`,
    };
  }
  return { ok: true, nombre };
}

/**
 * Builds the canonical storage key for `tb0adjuntos.nombreadjunto`:
 * `${idTipo padded to 2}_${idAdjunto padded to 5}` plus a safe lowercase ASCII extension if present.
 * Guaranteed to satisfy `@dys/almacen-ficheros` `tramosDeClave` and never end with a dot or reserved name.
 */
export function construirClaveAdjunto(
  idTipo: number,
  idAdjunto: number,
  nombreLocal: string,
): string {
  if (!Number.isSafeInteger(idTipo) || idTipo <= 0) {
    throw new Error(`Invalid record type ID for attachment key: ${idTipo}`);
  }
  if (!Number.isSafeInteger(idAdjunto) || idAdjunto <= 0) {
    throw new Error(`Invalid attachment ID for attachment key: ${idAdjunto}`);
  }

  const base = `${String(idTipo).padStart(2, "0")}_${String(idAdjunto).padStart(5, "0")}`;
  const limpio = nombreLocal.trim();
  const ultimoPunto = limpio.lastIndexOf(".");
  if (ultimoPunto <= 0 || ultimoPunto === limpio.length - 1) {
    return base;
  }

  const extension = limpio.slice(ultimoPunto + 1).toLowerCase();
  if (!PATRON_EXTENSION_SEGURA.test(extension)) {
    return base;
  }
  return `${base}.${extension}`;
}
