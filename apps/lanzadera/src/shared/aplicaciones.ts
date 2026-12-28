import { z } from "zod";

const texto = z.string().nullable();
/** Los indicadores «Sí» / «No» del legacy; `null`: sin valor. */
const indicador = z.boolean().nullable();

export const resumenAplicacionSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  nombreCorto: z.string(),
  titulo: texto,
});
export type ResumenAplicacion = z.infer<typeof resumenAplicacionSchema>;

export const aplicacionesAdminSchema = z.object({ aplicaciones: z.array(resumenAplicacionSchema) });

/** Los datos de una aplicación del catálogo del legacy, de solo lectura. No incluye ninguna contraseña. */
export const fichaAplicacionSchema = resumenAplicacionSchema.extend({
  ejecutable: texto,
  archivoDatos: texto,
  carpeta: texto,
  carpetaTemporal: texto,
  carpetaDocumentacion: texto,
  directorioIconos: texto,
  directorioAyuda: texto,
  directorioRecursos: texto,
  urlDirectorioIconos: texto,
  iconoArbol: texto,
  icono: texto,
  iconoLanzadera: texto,
  comando: texto,
  funcionPublicacion: texto,
  enPruebas: indicador,
  enOficina: indicador,
  conIconoEnLanzadera: indicador,
});
export type FichaAplicacion = z.infer<typeof fichaAplicacionSchema>;
