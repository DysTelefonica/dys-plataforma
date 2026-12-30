export {
  type Dato,
  datoSchema,
  type Ejemplo,
  ejemploSchema,
  type Limites,
  limitesSchema,
  METODOS,
  type MetodoOrden,
  NIVELES,
  type Nivel,
  nivelSchema,
  type Orden,
  type Ordenes,
  ordenesSchema,
  ordenSchema,
  RUTA_ORDENES,
  SITIOS_DATO,
  TIPOS_DATO,
  VERSION_ORDENES,
} from "@dys/identidad/ordenes";

/** Las partes de Expedientes: el ámbito de un token personal (`expedientes.<parte>:<nivel>`). */
export const PARTES_EXPEDIENTES = [
  "expedientes",
  "suministradores",
  "documentos",
  "tareas",
] as const;
export type ParteExpedientes = (typeof PARTES_EXPEDIENTES)[number];
