import type { IncomingHttpHeaders } from "node:http";
import { CABECERA_CONFIRMAR, type SinConfirmar } from "../shared/confirmar.js";
import type { Respuesta } from "./edicion-proyecto.js";

/** Lo que confirma la petición. */
export const confirmadoEn = (cabeceras: IncomingHttpHeaders) =>
  String(cabeceras[CABECERA_CONFIRMAR] ?? "");

/** El 409 si `confirmar` no está entre lo confirmado. */
export function sinConfirmar(
  confirmar: SinConfirmar["confirmar"],
  error: string,
  confirmado: string,
): Respuesta | undefined {
  if (confirmado.split(",").includes(confirmar)) return undefined;
  const cuerpo: SinConfirmar = { error, codigo: "sin-confirmar", confirmar };
  return { estado: 409, cuerpo };
}
