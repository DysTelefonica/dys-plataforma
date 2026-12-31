import { z } from "zod";
import { modoSchema } from "./suplantacion.js";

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

const personaQueUsaSchema = z.object({
  nombre: z.string(),
  correo: z.string(),
  ultimaEntrada: z.string(),
  /** Con quién actúa ahora en esa aplicación, o a quién ve; `null`: en su propio nombre. */
  suplantacion: z.object({ modo: modoSchema, nombre: z.string() }).nullable(),
});
export type PersonaQueUsa = z.infer<typeof personaQueUsaSchema>;

/** Quién usa una aplicación. De la que sigue en Access, la web no lo sabe. */
export const usoAplicacionSchema = z.discriminatedUnion("estado", [
  z.object({ estado: z.literal("web"), personas: z.array(personaQueUsaSchema) }),
  z.object({ estado: z.literal("access") }),
]);
export type UsoAplicacion = z.infer<typeof usoAplicacionSchema>;
