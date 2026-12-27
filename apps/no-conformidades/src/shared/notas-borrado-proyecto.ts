import { z } from "zod";
import type { Cambiada } from "./edicion-proyecto.js";
import { textoEscrito } from "./texto.js";

/*
 * La nota de una no conformidad de proyecto y su marca de borrada. Las cuatro escrituras responden 200 con `NcGuardada`;
 * a `DELETE /api/nc-proyecto/:id/borrado`, que la habilita, no se le manda nada.
 */

/** La nota que miraba quien la cambia o la quita: en `PUT` y en `DELETE /api/nc-proyecto/:id/nota`. */
export const baseNotaSchema = z.object({ base: z.string() });

/** `PUT /api/nc-proyecto/:id/nota`, además de `base`. */
export const notaSchema = z.object({ nota: textoEscrito.min(1) });

/** `POST /api/nc-proyecto/:id/borrado`. */
export const borradoSchema = z.object({ motivo: textoEscrito.min(1) });

/** El 400 si falta la nota o el motivo. */
export type RechazoTexto = { error: string; campos: { nota?: string; motivo?: string } };

/** El 409 cuando la nota ya no es la que se miraba, con la de ahora. */
export type NotaCambiada = Cambiada<{ nota: string }>;

/** `GET /api/nc-proyecto/:id/vinculadas`: las que no están borradas, por código. */
export type NcVinculadas = { items: { id: number; codigo: string }[] };
