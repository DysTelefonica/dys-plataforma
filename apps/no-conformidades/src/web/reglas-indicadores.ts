import type { Periodo } from "../shared/indicadores";
import { fecha } from "./definir-busqueda";

/** Por qué no vale ese año; `undefined` si vale. */
export function comprobarAnio(anio: string): string | undefined {
  if (anio === "") return "Escriba el año";
  if (!/^\d{4}$/.test(anio)) return "Escriba un año con cuatro cifras";
  return anio < "1900" ? "Escriba un año a partir de 1900" : undefined;
}

export const diasDe = ({ desde, hasta }: Pick<Periodo, "desde" | "hasta">) =>
  `del ${fecha(desde)} al ${fecha(hasta)}`;
