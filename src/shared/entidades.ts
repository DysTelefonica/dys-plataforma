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
  /** Solo Empresas (y los cinco siguientes): lo que carga el formulario de edición (`getSuministrador`). */
  cif: z.string().optional(),
  nemotecnico: z.string().nullable().optional(),
  direccion: z.string().nullable().optional(),
  cp: z.string().nullable().optional(),
  ciudad: z.string().nullable().optional(),
  tramitadoraHps: z.string().nullable().optional(),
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
 * Alta, edición y baja de los catálogos simples (legacy `*Operaciones.Registrar` y `.Eliminar`): nombre y
 * descripción (y el correo de RAC). Empresas se modifica también, pero con su propio formulario y sus propias reglas
 * (`ClaveEscribible`, `cuerpoEmpresaSchema`).
 */
export const CLAVES_EDITABLES = [
  "comerciales",
  "cpv",
  "ejercitos",
  "grados",
  "lugares",
  "oficinas",
  "organos",
  "pecal",
  "racs",
] as const;
export type ClaveEditable = (typeof CLAVES_EDITABLES)[number];
export const esEditable = (clave: ClaveEntidad): clave is ClaveEditable =>
  (CLAVES_EDITABLES as readonly string[]).includes(clave);

/** Los diez catálogos que se pueden modificar: los nueve simples y Empresas. */
export type ClaveEscribible = ClaveEditable | "empresas";
export const esEscribible = (clave: ClaveEntidad): clave is ClaveEscribible =>
  clave === "empresas" || esEditable(clave);

/** Longitud de la columna del nombre (`varchar(255)`), en caracteres; Lugares es `text` y no tiene tope. */
export const MAX_NOMBRE_ENTIDAD = 255;
export const NOMBRE_LARGO = `El nombre no puede tener más de ${MAX_NOMBRE_ENTIDAD} caracteres.`;
/** Longitud de `tbracs.correo` (`varchar(255)`), en caracteres. */
export const MAX_CORREO_RAC = 255;
export const CORREO_LARGO = `El correo no puede tener más de ${MAX_CORREO_RAC} caracteres.`;

/** PostgreSQL no guarda el carácter NUL en un texto. */
const sinNul = (texto: string) => !texto.includes("\u0000");

/** Cuerpo del alta y de la edición: el nombre (obligatorio, se recorta en el servidor) y la descripción opcional. */
export const cuerpoEntidadSchema = z.strictObject({
  nombre: z.string().refine(sinNul),
  descripcion: z.string().refine(sinNul).nullish(),
});
export type CuerpoEntidad = z.infer<typeof cuerpoEntidadSchema>;

/** El cuerpo de un RAC lleva además su correo (opcional; el legacy no valida su formato). */
export const cuerpoRacSchema = cuerpoEntidadSchema.extend({
  correo: z.string().refine(sinNul).nullish(),
});
export type CuerpoRac = z.infer<typeof cuerpoRacSchema>;

/** La fila guardada, tal como queda: nombre y descripción ya recortados (la descripción vacía es `null`). */
export const respuestaEntidadSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  /** Solo RAC. */
  correo: z.string().nullable().optional(),
});
export type RespuestaEntidad = z.infer<typeof respuestaEntidadSchema>;

/** Cómo se nombra una fila de cada catálogo editable en los títulos de las ventanas («Alta de ejército»). */
export const NOMBRE_SINGULAR: Record<ClaveEscribible, string> = {
  comerciales: "comercial",
  cpv: "CPV",
  ejercitos: "ejército",
  empresas: "empresa",
  grados: "grado de clasificación",
  lugares: "lugar de ejecución",
  organos: "órgano de contratación",
  oficinas: "oficina de programa",
  pecal: "PECAL",
  racs: "RAC",
};

/** Longitud de las columnas `varchar(255)` de `tbsuministradores` (nombre, CIF, nemotécnico, CP y ciudad); la dirección es `text`. */
export const MAX_TEXTO_EMPRESA = 255;
export const CAMPOS_EMPRESA_CON_TOPE = {
  nombre: "El nombre",
  cif: "El CIF",
  nemotecnico: "El nemotécnico",
  cp: "El código postal",
  ciudad: "La ciudad",
} as const;
export const textoLargoEmpresa = (campo: keyof typeof CAMPOS_EMPRESA_CON_TOPE) =>
  `${CAMPOS_EMPRESA_CON_TOPE[campo]} no puede tener más de ${MAX_TEXTO_EMPRESA} caracteres.`;

/**
 * Cuerpo del alta y de la edición de una empresa (legacy `FormSuministrador`): nombre y CIF obligatorios y el resto
 * opcional. La descripción y el consorcio propio no se editan (el formulario del legacy no los muestra): el alta los
 * deja vacíos y la edición los respeta. `tramitadoraHps` es «Sí» o «No»; cualquier otro valor se guarda como «No».
 */
export const cuerpoEmpresaSchema = z.strictObject({
  nombre: z.string().refine(sinNul),
  cif: z.string().refine(sinNul),
  nemotecnico: z.string().refine(sinNul).nullish(),
  direccion: z.string().refine(sinNul).nullish(),
  cp: z.string().refine(sinNul).nullish(),
  ciudad: z.string().refine(sinNul).nullish(),
  tramitadoraHps: z.string().refine(sinNul).nullish(),
});
export type CuerpoEmpresa = z.infer<typeof cuerpoEmpresaSchema>;

/** La empresa guardada, tal como queda (texto recortado, vacío = `null`). */
export const respuestaEmpresaSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  cif: z.string(),
  nemotecnico: z.string().nullable(),
  direccion: z.string().nullable(),
  cp: z.string().nullable(),
  ciudad: z.string().nullable(),
  tramitadoraHps: z.enum(["Sí", "No"]),
  descripcion: z.string().nullable(),
});
export type RespuestaEmpresa = z.infer<typeof respuestaEmpresaSchema>;
