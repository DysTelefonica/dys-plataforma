import type { ReactNode } from "react";
import { o } from "./formato";

/** Label and value, which can be a group of fields. `mitad` goes beside the next one where both fit. */
export type Campo = [etiqueta: string, valor: ReactNode, ancho?: "mitad"];

export function Campos({ campos, clase = "sol-campos" }: { campos: Campo[]; clase?: string }) {
  return (
    <dl className={clase}>
      {campos.map(([etiqueta, valor, ancho]) => (
        <div key={etiqueta} className={ancho}>
          <dt>{etiqueta}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export const grupo = (...campos: Campo[]) => <Campos campos={campos} />;

/** In words, because a box that cannot be changed would look like a broken control. */
const siNo = (marcada: boolean) => (marcada ? <b>Sí</b> : "No");

export const casillas = (...lista: [etiqueta: string, marcada: boolean][]) => (
  <Campos
    clase="sol-casillas"
    campos={lista.map(([etiqueta, marcada]) => [etiqueta, siNo(marcada)])}
  />
);

/** The option stored, compared as the forms of the Access do. Any other text marks none, and is shown as it is. */
export function opcion(guardado: string | null, opciones: string[]): string {
  const marcada = opciones.find((una) => una.toUpperCase() === guardado?.toUpperCase());
  if (marcada) return marcada;
  return guardado?.trim() ? `Ninguna opción marcada. Texto guardado: «${guardado}»` : o(null);
}
