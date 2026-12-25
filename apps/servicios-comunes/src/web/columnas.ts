import type { Columna } from "../shared/tablero";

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
