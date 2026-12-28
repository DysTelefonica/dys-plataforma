import { ErrorCli } from "../cliente.js";

/**
 * Un fallo ya explicado para quien lo lee: qué ha pasado (`message`), qué hacer (`sugerencias`) y la orden corregida
 * (`siguiente`). `clave` es el código que ve quien lee `--json`; `estado`, el HTTP si vino de una respuesta.
 */
export class ErrorDys extends ErrorCli {
  readonly clave: string;
  readonly siguiente: string[];
  constructor(
    clave: string,
    mensaje: string,
    codigo: 1 | 2 = 1,
    sugerencias: string[] = [],
    siguiente: string[] = [],
    estado?: number,
  ) {
    super(mensaje, codigo, sugerencias, estado);
    this.clave = clave;
    this.siguiente = siguiente;
  }
}
