import { z } from "zod";
import { textoEscrito as texto } from "./texto.js";

const valoresControlSchema = z.object({
  /** El plan. Las fechas, AAAA-MM-DD; lo que no tiene valor, "". */
  fechaPrevista: texto,
  control: texto,
  /** El resultado; `conforme`, «Sí» o «No». */
  fecha: texto,
  resultado: texto,
  conforme: texto,
});
export type ValoresControl = z.infer<typeof valoresControlSchema>;
export type CampoControl = keyof ValoresControl;

/**
 * `PUT /api/nc-proyecto/:id/control-eficacia`: la `base`, que es la `eficacia` de la ficha tal como se abrió, y los
 * `valores` que se quieren guardar. Responde 200 con `NcGuardada`; si la ha cambiado otra persona, 409 con
 * `Cambiada<{ valores: ValoresControl }>`.
 */
export const controlEficaciaSchema = z.object({
  base: valoresControlSchema,
  valores: valoresControlSchema,
});

export const SIN_RESULTADO = { fecha: "", resultado: "", conforme: "" };
/**
 * Lo que se guarda al pedir `valores`. Vaciar la previsión entera no la borra: se conserva y se quita el resultado. Con
 * otro resultado escrito se queda lo pedido, para que se diga que falta la previsión en vez de perderlo.
 */
export function conservarPrevision(base: ValoresControl, valores: ValoresControl): ValoresControl {
  const { fechaPrevista, control } = base;
  const vaciada = (fechaPrevista || control) && !valores.fechaPrevista && !valores.control.trim();
  const escrito = (["fecha", "resultado", "conforme"] as const).some(
    (c) => valores[c] && valores[c] !== base[c],
  );
  return vaciada && !escrito ? { fechaPrevista, control, ...SIN_RESULTADO } : valores;
}

/** Lo que se dice de cada campo que falta o no vale. */
export const MENSAJES_CONTROL: Record<CampoControl, string> = {
  fechaPrevista: "Ponga la fecha prevista",
  control: "Escriba en qué consiste el control",
  fecha: "Ponga la fecha del control",
  resultado: "Escriba el resultado",
  conforme: "Diga si ha sido conforme",
};

/** El 400: un mensaje por cada campo que falta o no vale. */
export type RechazoControl = { error: string; campos: Partial<Record<CampoControl, string>> };
