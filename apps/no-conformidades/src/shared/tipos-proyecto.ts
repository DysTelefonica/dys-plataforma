import { z } from "zod";
import type { Cambiada } from "./edicion-proyecto.js";
import { textoEscrito } from "./texto.js";

/**
 * Los tipos de las no conformidades de proyecto. `GET /api/tipos` los da por nombre; `POST /api/tipos` y
 * `PUT /api/tipos/:id` responden con el suyo, 201 y 200.
 */
export type TipoNc = {
  id: number;
  nombre: string;
  /** Cuántas no conformidades lo tienen, también borradas: al cambiarlo, todas enseñan el nombre nuevo. */
  usos: number;
};
/** El 200 de `DELETE /api/tipos/:id`. */
export type TipoEliminado = Pick<TipoNc, "id" | "nombre">;

export const MENSAJES_TIPO = {
  vacio: "Escriba el tipo",
  largo: "No puede pasar de 255 caracteres",
  repetido: "Ya hay un tipo con ese nombre",
};

/** `POST` y, además de `base`, `PUT`. */
export const tipoSchema = z.object({
  nombre: textoEscrito
    .catch("")
    .pipe(z.string().min(1, MENSAJES_TIPO.vacio).max(255, MENSAJES_TIPO.largo)),
});
/** El nombre que miraba quien lo cambia o lo elimina: en `PUT` y en `DELETE`. */
export const baseTipoSchema = z.object({ base: z.string() });

/** El 400 si el nombre falta o no vale. */
export type RechazoTipo = { error: string; campos: { nombre?: string } };
/** El 409 cuando otra persona lo ha cambiado, con el nombre de ahora. */
export type TipoCambiado = Cambiada<{ nombre: string }>;
