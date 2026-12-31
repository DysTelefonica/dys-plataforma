import { z } from "zod";
import { juridicasSchema } from "./buscador.js";
import { esIdTipoValido } from "./tipos.js";

export const enteroPositivoParam = (etiqueta: string) =>
  z
    .string()
    .regex(/^[1-9]\d*$/, `${etiqueta} no válido.`)
    .transform(Number)
    .refine((n) => Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647, {
      message: `${etiqueta} fuera de rango.`,
    });

const idTipoParam = z
  .string()
  .regex(/^\d+$/, "Identificador de tipo no válido.")
  .transform(Number)
  .refine(esIdTipoValido, { message: "El tipo de registro no existe en el catálogo." });

/** Path parameters for `GET /api/registros/:idTipo/:id`. */
export const paramsFichaRegistroSchema = z.object({
  idTipo: idTipoParam,
  id: enteroPositivoParam("Identificador de registro"),
});

/** Path parameters for `GET /api/registros/:idTipo/:id/adjuntos/:idAdjunto`. */
export const paramsAdjuntoRegistroSchema = paramsFichaRegistroSchema.extend({
  idAdjunto: enteroPositivoParam("Identificador de adjunto"),
});

/** Path parameters for `GET /api/ayuda-documental/:formulario/:archivo`. */
export const paramsAyudaDocumentalSchema = z.object({
  formulario: z.string().trim().min(1, "Formulario requerido.").max(255),
  archivo: z.string().trim().min(1, "Archivo requerido.").max(255),
});

/** Query of `GET /api/ayuda-documental`: the advanced search, with or without a type, or the form of a type. */
export const consultaAyudaDocumentalSchema = z.discriminatedUnion(
  "pantalla",
  [
    z.object({ pantalla: z.literal("busqueda"), tipo: idTipoParam.optional() }),
    z.object({ pantalla: z.literal("registro"), tipo: idTipoParam }),
  ],
  { error: "Pantalla no válida." },
);
export type PantallaConAyuda = z.infer<typeof consultaAyudaDocumentalSchema>["pantalla"];

export const campoEspecificoSchema = z.object({
  columna: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(["texto", "lista", "fecha"]),
  valor: z.string().nullable(),
});
export type CampoEspecifico = z.infer<typeof campoEspecificoSchema>;

export const adjuntoFichaSchema = z.object({
  id: z.number().int(),
  nombreLocal: z.string().nullable(),
  nombreAlmacen: z.string().nullable(),
  fecha: z.string().nullable(),
  encriptado: z.boolean(),
});
export type AdjuntoFicha = z.infer<typeof adjuntoFichaSchema>;

export const relacionFichaSchema = z.object({
  idRelacion: z.number().int(),
  idTipo: z.number().int(),
  tipoAlias: z.string(),
  idRegistro: z.number().int(),
  asunto: z.string().nullable(),
  fecha: z.string().nullable(),
  direccion: z.enum(["origen", "destino"]),
});
export type RelacionFicha = z.infer<typeof relacionFichaSchema>;

export const documentoAyudaSchema = z.object({
  formulario: z.string(),
  archivo: z.string(),
});
export type DocumentoAyuda = z.infer<typeof documentoAyudaSchema>;

/** Response payload for `GET /api/ayuda-documental`. */
export const respuestaAyudaDocumentalSchema = z.object({
  documentos: z.array(documentoAyudaSchema),
});
export type RespuestaAyudaDocumental = z.infer<typeof respuestaAyudaDocumentalSchema>;

/** Response payload for `GET /api/registros/:idTipo/:id`. */
export const fichaRegistroSchema = z.object({
  id: z.number().int(),
  idTipo: z.number().int(),
  tipoNombre: z.string(),
  tipoAlias: z.string(),
  asunto: z.string(),
  fecha: z.string().nullable(),
  etiquetaFecha: z.string(),
  fechaRegistro: z.string().nullable(),
  usuarioRegistra: z.string().nullable(),
  notas: z.string().nullable(),
  juridicas: juridicasSchema,
  camposEspecificos: z.array(campoEspecificoSchema),
  adjuntos: z.array(adjuntoFichaSchema),
  relaciones: z.array(relacionFichaSchema),
  documentosAyuda: z.array(documentoAyudaSchema),
  almacenDisponible: z.boolean(),
});
export type FichaRegistro = z.infer<typeof fichaRegistroSchema>;
