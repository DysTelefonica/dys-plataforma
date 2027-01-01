import { z } from "zod";
import { sinEspacios, TEXTO_MAX } from "./personas.js";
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

/** Los datos de una aplicación del catálogo del legacy, los que se modifican y los que no. No incluye ninguna contraseña. */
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

/** Un texto que llega tal cual: el recorte, la longitud y los caracteres se revisan con `validarAplicacion`. */
const textoEditable = z.string().max(1000).nullable();

/** Los datos de una aplicación que se pueden modificar, con los nombres de su ficha. */
export const datosAplicacionSchema = z.strictObject({
  nombre: textoEditable,
  nombreCorto: textoEditable,
  ejecutable: textoEditable,
  archivoDatos: textoEditable,
  carpeta: textoEditable,
  carpetaTemporal: textoEditable,
  carpetaDocumentacion: textoEditable,
  directorioIconos: textoEditable,
  directorioRecursos: textoEditable,
  iconoArbol: textoEditable,
  icono: textoEditable,
  iconoLanzadera: textoEditable,
  enPruebas: indicador,
  enOficina: indicador,
  conIconoEnLanzadera: indicador,
});
export type DatosAplicacion = z.infer<typeof datosAplicacionSchema>;
export type CampoAplicacion = keyof DatosAplicacion;
export const CAMPOS_APLICACION = Object.keys(datosAplicacionSchema.shape) as CampoAplicacion[];

/** `anterior` son los datos que la pantalla mostró; `nuevo`, los que se quieren guardar. */
export const cambioAplicacionSchema = z.strictObject({
  anterior: datosAplicacionSchema,
  nuevo: datosAplicacionSchema,
});
export const aplicacionGuardadaSchema = z.object({ datos: datosAplicacionSchema });
/** Cuerpo del 409 por cambio concurrente: los datos reales de ahora. */
export const conflictoAplicacionSchema = z.object({ actual: datosAplicacionSchema });

/**
 * Lo que pasa en la Lanzadera de Access al cambiar cada dato: la pantalla pide confirmación con este texto antes de
 * guardar. `rompe`: algo deja de funcionar si el valor no es el correcto; `cambia`: funciona, pero de otra manera. Los
 * que no están no tienen efecto.
 */
export const EFECTOS_APLICACION: Partial<
  Record<CampoAplicacion, { tipo: "rompe" | "cambia"; efecto: string }>
> = {
  nombre: {
    tipo: "rompe",
    efecto:
      "La Lanzadera de Access reconoce algunas aplicaciones por su nombre exacto. El nombre sale también en sus listas y en el correo de permisos.",
  },
  ejecutable: {
    tipo: "rompe",
    efecto:
      "Si no existen los ficheros con ese nombre, la aplicación no se abre desde Access ni se sabe su versión.",
  },
  archivoDatos: {
    tipo: "rompe",
    efecto: "Si no es el correcto, en Access no se puede ver quién está usando la aplicación.",
  },
  carpeta: {
    tipo: "rompe",
    efecto: "Si no es la correcta, la aplicación no se abre desde Access.",
  },
  carpetaTemporal: {
    tipo: "cambia",
    efecto:
      "En cada equipo, la aplicación pasa a la carpeta nueva y la anterior se queda sin borrar.",
  },
  icono: {
    tipo: "rompe",
    efecto: "Si el icono no existe, la aplicación no se abre desde Access.",
  },
  iconoLanzadera: {
    tipo: "rompe",
    efecto: "Si la imagen no existe, el botón de la aplicación en Access se queda sin ella.",
  },
  enOficina: {
    tipo: "rompe",
    efecto: "Con «Sí», la aplicación no se abre desde Access fuera de la oficina.",
  },
  conIconoEnLanzadera: {
    tipo: "rompe",
    efecto:
      "Con «No», su botón deja de funcionar en Access y la aplicación sale de la lista donde se asignan allí los permisos.",
  },
};

/** Las aplicaciones que el Access busca por su nombre exacto, por su `idaplicacion`: su nombre no se cambia. */
export const NOMBRES_PROTEGIDOS: ReadonlyMap<number, string> = new Map([
  [12, "Lanzadera"],
  [19, "EXPEDIENTES"],
  [23, "CONDOR"],
  [81, "No Conformidades Prueba"],
]);
/** El nombre protegido que coincide con este, sin distinguir mayúsculas, como lo compara el Access. */
export const nombreReservado = (nombre: string | null): string | undefined =>
  [...NOMBRES_PROTEGIDOS.values()].find((n) => n.toLowerCase() === nombre?.trim().toLowerCase());
/** Si la aplicación es una de las protegidas, por su identificador o por su nombre guardado, el nombre que se protege. */
export const nombreProtegido = (id: number, guardado: string | null): string | undefined =>
  NOMBRES_PROTEGIDOS.get(id) ?? nombreReservado(guardado);
export const mensajeNombreProtegido = (nombre: string) =>
  `El nombre de «${nombre}» no se puede cambiar: la Lanzadera de Access busca esta aplicación por su nombre exacto y, con otro, dejaría de reconocerla.`;
export const mensajeNombreReservado = (nombre: string) =>
  `El nombre «${nombre}» está reservado: la Lanzadera de Access reconoce por él a otra aplicación.`;

const ETIQUETAS: Record<CampoAplicacion, string> = {
  nombre: "Nombre",
  nombreCorto: "Nombre corto",
  ejecutable: "Ejecutable",
  archivoDatos: "Archivo de datos",
  carpeta: "Carpeta",
  carpetaTemporal: "Carpeta temporal",
  carpetaDocumentacion: "Carpeta de documentación",
  directorioIconos: "Directorio de iconos",
  directorioRecursos: "Directorio de recursos",
  iconoArbol: "Icono para el árbol",
  icono: "Icono",
  iconoLanzadera: "Icono de la Lanzadera",
  enPruebas: "En pruebas",
  enOficina: "En oficina",
  conIconoEnLanzadera: "Con icono en la Lanzadera",
};
const INDICADORES: readonly CampoAplicacion[] = ["enPruebas", "enOficina", "conIconoEnLanzadera"];

/** Solo los datos que se modifican, con los textos recortados y los vacíos como `null`: así se comparan y se guardan. */
export const normalizarAplicacion = (d: DatosAplicacion): DatosAplicacion =>
  Object.fromEntries(
    CAMPOS_APLICACION.map((c) => {
      const valor = d[c];
      return [c, typeof valor === "string" ? sinEspacios(valor) : valor];
    }),
  ) as DatosAplicacion;

/**
 * Los campos que no valen, con su mensaje, sobre datos normalizados. Como en el Access, todos son obligatorios salvo la
 * carpeta de documentación, aunque ya faltaran antes; la longitud y los caracteres se miran solo en lo que cambia.
 */
export function validarAplicacion(
  nuevo: DatosAplicacion,
  anterior: DatosAplicacion,
): Partial<Record<CampoAplicacion, string>> {
  const errores: Partial<Record<CampoAplicacion, string>> = {};
  for (const campo of CAMPOS_APLICACION) {
    const valor = nuevo[campo];
    if (valor === null) {
      if (campo === "carpetaDocumentacion") continue;
      errores[campo] = INDICADORES.includes(campo)
        ? `Elija «Sí» o «No» en «${ETIQUETAS[campo]}».`
        : `«${ETIQUETAS[campo]}» es obligatorio.`;
    } else if (
      typeof valor === "string" &&
      valor !== anterior[campo] &&
      (valor.length > TEXTO_MAX || /\p{C}/u.test(valor))
    ) {
      errores[campo] =
        `«${ETIQUETAS[campo]}» admite hasta ${TEXTO_MAX} caracteres, sin caracteres de control.`;
    }
  }
  return errores;
}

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
