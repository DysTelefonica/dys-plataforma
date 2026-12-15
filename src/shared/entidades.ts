import { z } from "zod";

/**
 * Gestor de entidades (legacy `Form0BDGestorEntidades`): los catálogos que usan los expedientes,
 * en solo lectura. El orden y los nombres son los del menú del legacy.
 */
export const CLAVES_ENTIDAD = [
  "comerciales",
  "cpv",
  "ejercitos",
  "empresas",
  "lugares",
  "oficinas",
  "organos",
  "pecal",
  "racs",
  "grados",
] as const;
export type ClaveEntidad = (typeof CLAVES_ENTIDAD)[number];

export const NOMBRE_ENTIDAD: Record<ClaveEntidad, string> = {
  comerciales: "Comerciales",
  cpv: "CPV",
  ejercitos: "Ejércitos",
  empresas: "Empresas",
  lugares: "Lugares de ejecución",
  oficinas: "Oficinas de programa",
  organos: "Órganos de contratación",
  pecal: "PECAL",
  racs: "RAC",
  grados: "Grados de clasificación",
};

export const claveEntidadSchema = z.enum(CLAVES_ENTIDAD);

/** Filtro del legacy: el nombre (y el CIF en Empresas) contiene el texto, sin distinguir mayúsculas. */
export const consultaEntidadSchema = z.strictObject({
  q: z.string().trim().max(200).optional(),
});

export const filaEntidadSchema = z.object({
  id: z.number().int(),
  nombre: z.string().nullable(),
  descripcion: z.string().nullable(),
  /** Solo Empresas. */
  cif: z.string().optional(),
  /** Solo RAC. */
  correo: z.string().nullable().optional(),
});
export type FilaEntidad = z.infer<typeof filaEntidadSchema>;

export const listaEntidadSchema = z.object({
  clave: claveEntidadSchema,
  filas: z.array(filaEntidadSchema),
});
export type ListaEntidad = z.infer<typeof listaEntidadSchema>;
