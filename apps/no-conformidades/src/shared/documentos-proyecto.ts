import { z } from "zod";
import type { Cambiada } from "./edicion-proyecto.js";

/*
 * Los documentos de una no conformidad de proyecto y los de sus tareas. `POST /api/nc-proyecto/:id/documentos` y
 * `POST /api/nc-proyecto/:id/tareas/:tarea/documentos` van como `multipart/form-data`, con `titulo` y `fichero`, y
 * responden 201 con el documento, como está en la ficha. `PUT` y `DELETE /api/nc-proyecto/:id/documentos/:documento`
 * van como JSON.
 */

/**
 * Las extensiones que se pueden añadir, en minúsculas. Son las de Expedientes (`EXTENSIONES_ANEXO`, en
 * apps/expedientes/src/shared/anexos.ts): una aplicación no importa de otra. El Access no filtra; los documentos que ya
 * tienen otra se siguen descargando y eliminando.
 */
export const EXTENSIONES_DOCUMENTO = [
  ...["pdf", "doc", "docx", "xls", "xlsx", "xlsm", "xlsb", "ppt", "pptx", "pps", "ppsx"],
  ...["txt", "csv", "rtf", "odt", "ods", "odp", "msg", "eml"],
  ...["png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff"],
  ...["zip", "7z", "rar", "xml", "mpp", "vsd", "vsdx", "dwg", "xsig", "yml"],
];

/**
 * El tamaño máximo que se dice y se comprueba antes de enviar: el de serie de `ANEXOS_MAX_MB`. Si la instalación tiene
 * otro más bajo, lo dice el servidor al rechazarlo.
 */
export const MAX_BYTES_DOCUMENTO = 50 * 1024 * 1024;

export const MENSAJES_DOCUMENTO = {
  sinTitulo: "Escriba el título",
  largo: "No puede pasar de 255 caracteres",
  /** `donde`: «en la no conformidad», «en la tarea 1.2»… */
  repetido: (donde: string) => `Ya hay otro documento con ese título ${donde}`,
  igual: "Es el mismo título que ya tiene",
  sinFichero: "Elija un fichero",
  extension: `Ese tipo de fichero no se admite. Se admiten: ${EXTENSIONES_DOCUMENTO.join(", ")}`,
  demasiadoGrande: (maxBytes: number) =>
    `El fichero supera el tamaño máximo de ${Math.round(maxBytes / 1024 / 1024)} MB.`,
};

/** `DELETE`: el título que se miraba. */
export const baseDocumentoSchema = z.object({ base: z.string() });
/** `PUT`: además, el nuevo. */
export const edicionDocumentoSchema = baseDocumentoSchema.extend({ titulo: z.string().catch("") });

/** El 400: un mensaje por cada campo que falta o no vale. */
export type RechazoDocumento = { error: string; campos: { titulo?: string; fichero?: string } };
/** El 409 cuando otra persona ha cambiado el título, con el de ahora. */
export type DocumentoCambiado = Cambiada<{ titulo: string }>;
/** El 200 de `DELETE`. El documento ya no está; si su fichero sigue en la carpeta, `aviso` dice por qué. */
export type DocumentoEliminado = { ficheroEliminado: boolean; aviso: string | null };
