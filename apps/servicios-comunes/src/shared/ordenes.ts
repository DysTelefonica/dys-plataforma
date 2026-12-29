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

/** Las partes del tablero: el ámbito de un token, lo que la persona deja hacer al programa. */
export const PARTES = ["tareas", "vinculos", "aprobar", "catalogo", "informes"] as const;
export type Parte = (typeof PARTES)[number];
