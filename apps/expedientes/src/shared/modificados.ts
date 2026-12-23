import { z } from "zod";
import { esNumerico } from "./expediente-dominio.js";

/*
 * Alta, edición y baja de los modificados desde la ficha: el cuerpo de `POST` y `PUT
 * /api/expedientes/:id/modificados` y los mensajes de `ExpedienteOperaciones.RegistrarModificado`
 * (`classes/ExpedienteOperaciones.cls:1877-1960`), `ExpedienteModificadoOperaciones.Registrar`
 * (`classes/ExpedienteModificadoOperaciones.cls:16-98`) y `Form_FormModificado.cls:59`. Los campos son
 * los de `ExpedienteModificado.cls`: NModificado, FechaFirmaModificado, FechaFinModificado y
 * Descripcion; lo que el legacy llama «vacío» llega como `""`, `null` o ausente.
 */

/** La columna `nmodificado` de `tbexpedientesmodificados` es `varchar(255)`. */
export const MAX_NUMERO_MODIFICADO = 255;

export const MENSAJES_MODIFICADOS = {
  soloPerfil: "Solo las personas tramitadoras pueden modificar los modificados del expediente.",
  /** `ExpedienteOperaciones.cls:1895` y `ExpedienteModificadoOperaciones.cls:27`. */
  descripcionObligatoria: "La Descripción es obligatoria",
  /** Alta (`ExpedienteOperaciones.cls:1896`). */
  numeroObligatorioAlta: "El número de modificado es obligatorio",
  /** Edición (`ExpedienteModificadoOperaciones.cls:31`). */
  numeroObligatorioEdicion: "Se ha de indicar el número de modificado",
  /** `Form_FormModificado.cls:59`. */
  sinCambios: "No hay cambios que guardar",
  /** `ExpedienteModificadoOperaciones.cls:40`. */
  descripcionRepetida: "Ya existe un modificado para este expediente con la misma descripción",
  /** `ExpedienteModificadoOperaciones.cls:56`. */
  firmaRepetida: "Ya existe un Modificado para este expediente con la misma fecha de firma",
  /** `Form_FormModificado.cls:150`. */
  noEncontrado: "No se ha podido encontrar el Modificado registrado",
  numeroLargo: `El número de modificado no puede superar los ${MAX_NUMERO_MODIFICADO} caracteres.`,
  firmaNoValida: "La fecha de firma del modificado no es válida.",
  finNoValida: "La fecha de fin del modificado no es válida.",
} as const;

/** `IsNumeric(.NModificado)`: lo mismo que usa el dominio para el resto de campos numéricos. */
export const esNumeroDeModificado = (valor: string): boolean => esNumerico(valor);

/** `Option Compare Database`: las comparaciones de texto no distinguen mayúsculas. */
export const igualEnVba = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export const modificadoSchema = z.strictObject({
  numero: z.string().nullish(),
  descripcion: z.string().nullish(),
  firma: z.string().nullish(),
  fin: z.string().nullish(),
});
export type CuerpoModificado = z.infer<typeof modificadoSchema>;
