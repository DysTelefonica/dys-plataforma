import { z } from "zod";
import type { Me } from "../shared/me";
import type { TipoEliminado, TipoNc } from "../shared/tipos-proyecto";
import { escribir, pedir } from "./api";

/* Los tipos de las no conformidades de proyecto. */

const eliminadoSchema = z.object({ id: z.number(), nombre: z.string() });
const tipoNcSchema = eliminadoSchema.extend({ usos: z.number() });

export const fetchTipos = (signal?: AbortSignal) =>
  pedir<TipoNc[]>("/api/tipos", z.array(tipoNcSchema), signal);
export const crearTipo = (me: Me, nombre: string) =>
  escribir<TipoNc>(me, "POST", "/api/tipos", { nombre }, tipoNcSchema);
/** `base`: el nombre que se miraba al cambiarlo o al eliminarlo. */
export const cambiarTipo = (me: Me, id: number, cuerpo: { base: string; nombre: string }) =>
  escribir<TipoNc>(me, "PUT", `/api/tipos/${id}`, cuerpo, tipoNcSchema);
export const eliminarTipo = (me: Me, { id, nombre: base }: Pick<TipoNc, "id" | "nombre">) =>
  escribir<TipoEliminado>(me, "DELETE", `/api/tipos/${id}`, { base }, eliminadoSchema);
