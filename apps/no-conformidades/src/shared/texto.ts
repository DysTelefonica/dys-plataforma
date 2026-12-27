import { z } from "zod";

/**
 * Con los saltos de línea del Access, CRLF. El navegador los manda como LF, y un cuadro de texto del Access no pinta un
 * LF suelto como salto.
 */
export const conSaltos = (valor: string) => valor.replace(/\r\n?|\n/g, "\r\n");

/** Un texto que escribe una persona, sin espacios alrededor. */
export const textoEscrito = z.string().overwrite(conSaltos).trim();
