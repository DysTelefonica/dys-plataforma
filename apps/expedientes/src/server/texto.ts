/**
 * El recorte de un cuadro de texto de Access: quita solo los espacios (U+0020) del principio y del
 * final de lo que escribe la persona. Los tabuladores, los saltos de línea y los demás espacios Unicode
 * se conservan (los campos de varias líneas mantienen sus saltos), a diferencia de `String.prototype.trim`.
 * Un texto de solo espacios queda vacío.
 */
export function sinEspacios(valor: string): string {
  let inicio = 0;
  let fin = valor.length;
  while (inicio < fin && valor.charCodeAt(inicio) === 0x20) inicio++;
  while (fin > inicio && valor.charCodeAt(fin - 1) === 0x20) fin--;
  return valor.slice(inicio, fin);
}

/**
 * Los saltos de línea de un cuadro de texto de Access: CR+LF. El `textarea` del navegador los entrega como
 * LF; los que ya son CR+LF no se duplican.
 */
export const conSaltosCrLf = (valor: string): string => valor.replace(/\r\n|\r|\n/g, "\r\n");

/** Lo mismo para un campo que puede faltar (`Nz(x, "")`): lo que falta es la cadena vacía. */
export const textoRecortado = (valor: string | null | undefined): string =>
  sinEspacios(valor ?? "");
