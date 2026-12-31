import type { NodoBusqueda, TipoNodo } from "../shared/busqueda";
import {
  ADMITE_PADRE,
  CAMBIOS_POR_ORIGEN,
  MENSAJES,
  ORIGEN_DE_NODO,
  type PadreCandidato,
  type TipoCambio,
} from "../shared/cambiar-tipo";
import { fechaNumericaLarga } from "./fechas";

/**
 * Lógica pura del diálogo de Cambiar Tipo (legacy `FormExpedienteCambioTipo`): qué conversiones
 * ofrece cada tipo, cuándo se habilita el campo «ID padre» y qué se puede elegir como padre.
 */

/** Las conversiones del combo para el tipo de la fila, en el orden del legacy (`EstablecerDatos`). */
export const opcionesDe = (tipo: TipoNodo): readonly TipoCambio[] =>
  CAMBIOS_POR_ORIGEN[ORIGEN_DE_NODO[tipo][0] ?? "Individual"];

/** `Tipo_AfterUpdate`: solo Lote, Basado y Lote de AM dejan escribir el ID del padre. */
export const admitePadre = (tipo: TipoCambio | ""): boolean => tipo !== "" && ADMITE_PADRE[tipo];

/** Basado y Lote de AM exigen padre; «Lote» lo admite vacío (decisión del responsable de producto). */
export const padreObligatorio = (tipo: TipoCambio | ""): boolean =>
  tipo === "basado" || tipo === "lote-de-acuerdo-marco";

/** «TIPO ACTUAL» del formulario (`TipoCalculadoTexto`, textos de `Entorno.ColTiposExpedientes`). */
export function textoTipoActual(
  nodo: Pick<NodoBusqueda, "tipo" | "padre">,
  conocidos: ReadonlyMap<number, Pick<NodoBusqueda, "tipo">>,
): string {
  if (nodo.tipo === "AM") return "Acuerdo Marco";
  if (nodo.tipo === "L") return "Lote";
  if (nodo.tipo === "C") return "Expediente individual";
  const padre = nodo.padre === null ? undefined : conocidos.get(nodo.padre)?.tipo;
  if (padre === "AM") return "Contrato Basado de AM";
  if (padre === "L") return "Contrato Basado de Lote";
  return "Contrato Basado";
}

export type PadreEscrito = { id: number | null } | { error: string };

/** El campo «ID padre»: vacío = sin padre; si no, un id entero positivo dentro del rango de `integer`. */
export function leerPadre(texto: string): PadreEscrito {
  const limpio = texto.trim();
  if (limpio === "") return { id: null };
  if (!/^\d{1,10}$/.test(limpio) || Number(limpio) < 1 || Number(limpio) > 2147483647) {
    return { error: MENSAJES.padreNoRegistrado };
  }
  return { id: Number(limpio) };
}

/** El código con el que la web nombra el expediente y, si es otro, su Nº Exp. entre paréntesis. */
export const codigoPadre = (c: Pick<PadreCandidato, "codigo" | "codexp">): string =>
  c.codexp && c.codexp !== c.codigo ? `${c.codigo} (${c.codexp})` : c.codigo;

/** Las tres fechas de la lista del legacy (`FInicio;FFin;FFinGarantía`), con su nombre. */
export const fechasPadre = (c: Pick<PadreCandidato, "inicio" | "fin" | "finGarantia">): string[] =>
  (
    [
      ["Inicio", c.inicio],
      ["Fin", c.fin],
      ["Fin de garantía", c.finGarantia],
    ] as const
  ).map(([nombre, dia]) => `${nombre}: ${dia ? fechaNumericaLarga(dia) : "—"}`);

/** `ComandoSeleccionar_Click`: del buscador solo se puede elegir un AM o un Lote. */
export const padreElegible = (c: Pick<PadreCandidato, "tipo">): boolean =>
  c.tipo === "AM" || c.tipo === "L";
