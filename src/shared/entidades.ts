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

/**
 * Alta, edición y baja de los catálogos (legacy `*Operaciones.Registrar` y `.Eliminar`). Solo los de esta
 * lista se pueden modificar; los demás (Comerciales, Empresas, Lugares, PECAL y RAC) se añaden con su cambio.
 */
export const CLAVES_EDITABLES = ["cpv", "ejercitos", "grados", "organos", "oficinas"] as const;
export type ClaveEditable = (typeof CLAVES_EDITABLES)[number];
export const esEditable = (clave: ClaveEntidad): clave is ClaveEditable =>
  (CLAVES_EDITABLES as readonly string[]).includes(clave);

/** Longitud de la columna del nombre (`varchar(255)`), en caracteres. */
export const MAX_NOMBRE_ENTIDAD = 255;
export const NOMBRE_LARGO = `El nombre no puede tener más de ${MAX_NOMBRE_ENTIDAD} caracteres.`;

/** PostgreSQL no guarda el carácter NUL en un texto. */
const sinNul = (texto: string) => !texto.includes("\u0000");

/** Cuerpo del alta y de la edición: el nombre (obligatorio, se recorta en el servidor) y la descripción opcional. */
export const cuerpoEntidadSchema = z.strictObject({
  nombre: z.string().refine(sinNul),
  descripcion: z.string().refine(sinNul).nullish(),
});
export type CuerpoEntidad = z.infer<typeof cuerpoEntidadSchema>;

/** La fila guardada, tal como queda: nombre y descripción ya recortados (la descripción vacía es `null`). */
export const respuestaEntidadSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
});
export type RespuestaEntidad = z.infer<typeof respuestaEntidadSchema>;

/** Cómo se nombra una fila de cada catálogo editable en los títulos de las ventanas («Alta de ejército»). */
export const NOMBRE_SINGULAR: Record<ClaveEditable, string> = {
  cpv: "CPV",
  ejercitos: "ejército",
  grados: "grado de clasificación",
  organos: "órgano de contratación",
  oficinas: "oficina de programa",
};
