import { z } from "zod";

/** Released version of this application, as registered in the version history. */
export const versionAplicacionSchema = z.object({
  idVersion: z.number().int(),
  version: z.string(),
  descripcion: z.string().nullable(),
  principal: z.string().nullable(),
  fechaInicio: z.string().nullable(),
  fechaFin: z.string().nullable(),
});

/** GET /api/versiones: `versiones` holds every version name for the filter, regardless of filters. */
export const versionesRespuestaSchema = z.object({
  versiones: z.array(z.string()),
  elementos: z.array(versionAplicacionSchema),
});
export type VersionesRespuesta = z.infer<typeof versionesRespuestaSchema>;

/** GET /api/versiones/:id. Documents are file names only: stored paths never leave the server. */
export const informeVersionSchema = versionAplicacionSchema.extend({
  requisitosPrevios: z.string().nullable(),
  cambiosDeErrores: z.number().int(),
  cambiosDeMejoras: z.number().int(),
  cambios: z.array(
    z.object({
      idCambio: z.number().int(),
      codigo: z.string(),
      nombre: z.string().nullable(),
      descripcion: z.string().nullable(),
      esError: z.string().nullable(),
      esMejora: z.string().nullable(),
      documentos: z.array(z.string()),
    }),
  ),
});
export type InformeVersion = z.infer<typeof informeVersionSchema>;
