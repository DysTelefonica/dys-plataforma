import { z } from "zod";

/** Cuerpo de `PUT /api/preferencias/mostrar-estado`. */
export const guardarMostrarEstadoSchema = z.object({ mostrarEstado: z.boolean() });

/**
 * Respuesta de `GET`/`PUT /api/preferencias/mostrar-estado` (`TbConfMostrarEstado`): `guardado` dice si
 * la persona ya tiene fila; el legacy la crea con «Sí» al abrir la búsqueda si no la tiene.
 */
export const mostrarEstadoSchema = z.object({ mostrarEstado: z.boolean(), guardado: z.boolean() });

export type MostrarEstado = z.infer<typeof mostrarEstadoSchema>;
