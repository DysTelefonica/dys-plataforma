import { z } from "zod";

/*
 * Contrato de la entrada de máquinas, compartido por el servidor y por la línea de órdenes de las IA.
 * Los alcances son tres y se conceden solo desde la línea de órdenes del operador del servidor.
 */

/** En el orden canónico: es el del campo `scope` del token y el que se guarda en la base. */
export const ALCANCES = ["leer", "actualizar", "administrar"] as const;
export const alcanceSchema = z.enum(ALCANCES);
export type Alcance = z.infer<typeof alcanceSchema>;
