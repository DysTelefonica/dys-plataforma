import { z } from "zod";
import { suministradoresSchema } from "./ficha.js";

/** Tope de empresas que devuelve el catálogo de empresas por consulta. */
export const MAX_EMPRESAS_CATALOGO = 50;

export const consultaEmpresasSchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  /** `1` = solo «Nuestras Empresas» (`consorciopropio = 'Sí'`). */
  propias: z.enum(["0", "1"]).optional(),
});

export const empresaCatalogoSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  nemotecnico: z.string().nullable(),
  cif: z.string(),
  propia: z.boolean(),
});
export type EmpresaCatalogo = z.infer<typeof empresaCatalogoSchema>;

export const catalogoEmpresasSchema = z.object({
  empresas: z.array(empresaCatalogoSchema),
  /** Hay más coincidencias que las devueltas: conviene afinar la búsqueda. */
  truncada: z.boolean(),
});
export type CatalogoEmpresas = z.infer<typeof catalogoEmpresasSchema>;

const idPadre = z.number().int().positive().nullable();

/** `idpadre` null = raíz (contratista principal); si no, la relación de la que es suministradora. */
export const colocarEmpresaSchema = z.strictObject({
  idsuministrador: z.number().int().positive(),
  idpadre: idPadre,
});
export type ColocarEmpresa = z.infer<typeof colocarEmpresaSchema>;

export const moverEmpresaSchema = z.strictObject({ idpadre: idPadre });
export type MoverEmpresa = z.infer<typeof moverEmpresaSchema>;

/** Lo que devuelve cada escritura: el árbol actualizado, como en la ficha. */
export const arbolSuministradoresSchema = suministradoresSchema;
