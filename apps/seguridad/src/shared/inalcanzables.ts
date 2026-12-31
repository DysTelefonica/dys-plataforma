import { z } from "zod";

export const MOTIVOS_INALCANZABLE = ["sin-nombre", "clave-invalida", "no-encontrado"] as const;
export type MotivoInalcanzable = (typeof MOTIVOS_INALCANZABLE)[number];

export const ETIQUETA_MOTIVO_INALCANZABLE: Readonly<Record<MotivoInalcanzable, string>> =
  Object.freeze({
    "sin-nombre": "Sin nombre de archivo en almacén",
    "clave-invalida": "Nombre de archivo no válido",
    "no-encontrado": "Archivo no encontrado en el almacén",
  });

export const elementoInalcanzableSchema = z.object({
  idAdjunto: z.number().int(),
  idTipo: z.number().int(),
  tipoAlias: z.string(),
  tabla: z.string(),
  idRegistro: z.number().int(),
  asunto: z.string().nullable(),
  nombreLocal: z.string().nullable(),
  nombreAlmacen: z.string().nullable(),
  fechaAdjunto: z.string().nullable(),
  encriptado: z.boolean(),
  motivo: z.enum(MOTIVOS_INALCANZABLE),
});
export type ElementoInalcanzable = z.infer<typeof elementoInalcanzableSchema>;

/** Response payload for `POST /api/anexos-inalcanzables/comprobar`. */
export const respuestaInalcanzablesSchema = z.object({
  comprobadoEn: z.string(),
  totalRevisados: z.number().int().min(0),
  totalAccesibles: z.number().int().min(0),
  totalInalcanzables: z.number().int().min(0),
  elementos: z.array(elementoInalcanzableSchema),
});
/** Response payload for `GET /api/anexos-inalcanzables/recuento`. */
export const recuentoInalcanzablesSchema = respuestaInalcanzablesSchema.pick({
  totalRevisados: true,
  totalAccesibles: true,
  totalInalcanzables: true,
});
export type RespuestaInalcanzables = z.infer<typeof respuestaInalcanzablesSchema>;
