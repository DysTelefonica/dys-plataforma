import type { IncomingHttpHeaders } from "node:http";
import { CABECERA_CONFIRMAR, type SinConfirmar } from "../shared/confirmar.js";
import type { ClaseNc, FilaComun } from "./clase-nc.js";
import { BORRADA, type Respuesta, rechazo } from "./edicion-proyecto.js";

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

/** Por qué no se hace: por estar borrada o por `motivo`. Sin `confirmado`, en una borrada no se puede de ninguna forma. */
export function impedida(
  { enBorrada }: ClaseNc,
  nc: FilaComun,
  que: ClaseNc["enBorrada"][number],
  motivo: string | undefined,
  confirmado?: string,
): Respuesta | undefined {
  const aceptado = enBorrada.includes(que) ? confirmado : undefined;
  if (nc.borrado !== 0 && aceptado === undefined) return rechazo(409, BORRADA);
  if (motivo) return rechazo(409, motivo);
  if (nc.borrado === 0 || aceptado === undefined) return undefined;
  const error = "Esta no conformidad está borrada. El cambio se guarda y seguirá borrada.";
  return sinConfirmar("borrada", error, aceptado);
}
