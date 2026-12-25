/** Un fallo de la API: `estado` es 0 si ni siquiera hubo respuesta (sin conexión, respuesta ilegible). */
export class ErrorApi extends Error {
  readonly estado: number;
  constructor(estado: number, mensaje: string) {
    super(mensaje);
    this.name = "ErrorApi";
    this.estado = estado;
  }
}

export const SIN_CONEXION =
  "No se ha podido conectar con el servidor. Compruebe la conexión e inténtelo de nuevo.";

/**
 * Texto para la persona. Cuando el servidor explica el rechazo (409, 422…) se usa su frase, que ya
 * está en castellano; si no, una por defecto. Una escritura rechazada nunca cambia nada; una que se
 * corta sin respuesta puede haberse guardado, y se dice.
 */
export function mensajeError(
  estado: number,
  servidor: string | undefined,
  escritura: boolean,
): string {
  const cierre = escritura ? " No se ha cambiado nada." : "";
  switch (estado) {
    case 0:
      return escritura
        ? "No se ha recibido respuesta del servidor y no se sabe si el cambio se guardó. Recargue la tarea y compruébelo antes de repetirlo."
        : SIN_CONEXION;
    case 401:
      // Sin recarga automática: se perdería lo que la persona esté escribiendo.
      return `Su sesión ha caducado.${cierre} Si tiene algo escrito, cópielo; después recargue la página para volver a entrar.`;
    case 403:
      return `${servidor ?? "No tiene permiso para hacer esto."}${cierre}`;
    case 404:
      return `${servidor ?? "La tarea o el elemento ya no existe, o no tiene acceso a él."}${cierre}`;
    case 413:
      return "El pantallazo supera el máximo de 5 MB.";
    case 415:
      return "Solo se admiten pantallazos PNG o JPEG.";
    case 428:
      return "Falta confirmar la acción: se está actuando en nombre de otra persona.";
    case 503:
      return servidor ?? "El servicio no está disponible ahora mismo. Inténtelo más tarde.";
    default:
      if (estado >= 500)
        return `El servidor ha fallado.${cierre} Inténtelo de nuevo en unos minutos.`;
      return `${servidor ?? "La petición no es válida."}${cierre}`;
  }
}

export const mensajeDe = (error: unknown, escritura: boolean): string =>
  error instanceof ErrorApi ? error.message : mensajeError(0, undefined, escritura);

/** El 409 de la ficha: otra persona se adelantó, o la tarea ya no está en prueba. */
export const CONFLICTO_FICHA =
  "Otra persona ya ha enviado la ficha de esta prueba, o la tarea ya no está en «Para prueba». Se ha recargado la tarea; lo que ha escrito sigue aquí, sin enviar.";
