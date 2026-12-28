import { type Columna, ETIQUETA_SIN_FICHA } from "../shared/tablero";

/** Qué va en cada columna, para cuando está vacía. */
export const TEXTO_VACIO: Record<Columna, string> = {
  backlog: "No hay propuestas pendientes de revisar.",
  planificada: "Ninguna tarea tiene todavía fecha prevista.",
  desarrollo: "Ahora mismo no se está desarrollando nada.",
  prueba: "No hay tareas esperando su prueba.",
  rechazada: "Ninguna tarea rechazada a la espera de una nueva entrega.",
  aprobada: "Todavía no se ha aprobado ninguna tarea.",
  descartada: "No se ha descartado ninguna tarea.",
};

export const plural = (n: number, uno: string, varios: string): string =>
  `${n} ${n === 1 ? uno : varios}`;
export const tareas = (n: number): string => plural(n, "tarea", "tareas");
export const pantallazos = (n: number): string => plural(n, "pantallazo", "pantallazos");

/** El motivo del último rechazo solo importa mientras la tarea sigue en camino de arreglarse o probarse. */
export const ultimoRechazoVisible = (columna: Columna): boolean =>
  columna === "rechazada" || columna === "desarrollo" || columna === "prueba";

/** Lo aprobado por la administración sin ficha no cuenta como una prueba superada: se dice siempre así. */
export const ETIQUETA_APROBADA_SIN_FICHA = `${ETIQUETA_SIN_FICHA.charAt(0).toUpperCase()}${ETIQUETA_SIN_FICHA.slice(1)}`;
