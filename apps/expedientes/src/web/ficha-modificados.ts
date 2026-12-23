import type { CuerpoModificado } from "../shared/modificados";

/** Los controles de `Form_FormExpedienteModificados` y `Form_FormModificado`: Nº, Descripción, Firma y F. Fin. */
export type FormularioModificado = {
  numero: string;
  descripcion: string;
  firma: string;
  fin: string;
};

export const MODIFICADO_VACIO: FormularioModificado = {
  numero: "",
  descripcion: "",
  firma: "",
  fin: "",
};

/** Redondeo de VBA (`CLng`): al par más próximo en el .5. */
const redondeoVba = (n: number): number =>
  Math.abs(n % 1) === 0.5 ? 2 * Math.round(n / 2) : Math.round(n);

const NUMERICO = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * `Expediente.NModificadoCalculado` (`classes/Expediente.cls:268-295`): el mayor de los números de los
 * modificados que son numéricos (`CLng`, empezando en 0) más uno. Es lo que el formulario propone al abrir
 * y tras cada alta o baja.
 */
export function siguienteNumero(modificados: { numero: string | null }[]): string {
  let maximo = 0;
  for (const m of modificados) {
    const texto = (m.numero ?? "").trim();
    if (!NUMERICO.test(texto)) continue;
    const n = redondeoVba(Number(texto.replace(",", ".")));
    if (n > maximo) maximo = n;
  }
  return String(maximo + 1);
}

/**
 * El cuerpo del `POST` o el `PUT`. Las reglas del legacy (descripción y número obligatorios, repetidos,
 * sin cambios) las decide el servidor y su mensaje se muestra tal cual; aquí solo se convierte el formulario.
 */
export const cuerpoModificado = (f: FormularioModificado): CuerpoModificado => ({
  numero: f.numero,
  descripcion: f.descripcion,
  firma: f.firma,
  fin: f.fin,
});

/** El formulario de edición con los datos del modificado guardado. */
export const formularioDe = (m: {
  numero: string | null;
  descripcion: string | null;
  firma: string | null;
  fin: string | null;
}): FormularioModificado => ({
  numero: m.numero ?? "",
  descripcion: m.descripcion ?? "",
  firma: m.firma ?? "",
  fin: m.fin ?? "",
});
