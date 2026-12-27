import { z } from "zod";
import { TIPOS_AUDITORIA } from "./auditorias.js";
import type { Cambiada } from "./edicion-proyecto.js";

/*
 * Crear, cambiar y eliminar una auditoría. Sus documentos propios van en `/api/auditorias/:id/documentos`, con los
 * contratos de documentos-proyecto.ts. Lo guardado, el nombre y cuántas no conformidades y documentos tiene salen de
 * `GET /api/auditorias`.
 */

/** AAAA-MM-DD, de un día que existe. */
const inicio = z.iso.date("Ponga la fecha de inicio");
const fin = z.iso.date("Ponga la fecha final");

/** `POST /api/auditorias`, con lo que se dice de cada campo que falta o no vale. */
export const auditoriaSchema = z
  .object({ tipo: z.enum(TIPOS_AUDITORIA, "Elija el tipo"), fechaInicio: inicio, fechaFin: fin })
  .refine((a) => a.fechaInicio <= a.fechaFin, {
    path: ["fechaInicio"],
    message: "No puede ser posterior a la fecha final",
    // También si falla el tipo: se dice todo a la vez.
    when: ({ value }) => z.object({ fechaInicio: inicio, fechaFin: fin }).safeParse(value).success,
  });
export type DatosAuditoria = z.infer<typeof auditoriaSchema>;
export type CampoAuditoria = keyof DatosAuditoria;

/** Los tres campos como están guardados; sin valor, "". */
export type ValoresAuditoria = Record<CampoAuditoria, string>;

/** Los tres campos que se miraban. */
export const baseAuditoriaSchema = z.object({
  base: z.record(auditoriaSchema.keyof(), z.string()),
});
/** `DELETE`: además, los documentos que se estaban viendo, que se van con ella. */
export const borradoAuditoriaSchema = baseAuditoriaSchema.extend({
  documentos: z.array(z.number().int()),
});
/** `PUT`: además, los que se quieren guardar, que se comprueban como en el alta. */
export const edicionAuditoriaSchema = baseAuditoriaSchema.extend({
  valores: z.looseObject({}).catch({}),
});

/** El 201 del alta y el 200 de la edición. */
export type AuditoriaGuardada = { id: number; nombre: string };
/** El 409 cuando otra persona la ha cambiado. No hay histórico: `quien` y `cuando` son siempre `null`. */
export type AuditoriaCambiada = Cambiada<{ valores: ValoresAuditoria }>;
/** El de `DELETE`, también si ya no tiene los mismos documentos: los que hay ahora. */
export type AuditoriaCambiadaAlBorrar = Cambiada<{
  valores: ValoresAuditoria;
  documentos: number[];
}>;
/** El 200 de `DELETE`. La auditoría ya no está; si quedan ficheros suyos en la carpeta, `aviso` dice por qué. */
export type AuditoriaEliminada = { ficherosNoEliminados: number; aviso: string | null };
