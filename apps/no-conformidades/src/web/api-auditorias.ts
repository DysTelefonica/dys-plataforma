import { z } from "zod";
import { TIPOS_NC } from "../shared/auditorias";
import type {
  AuditoriaEliminada,
  AuditoriaGuardada,
  ValoresAuditoria,
} from "../shared/edicion-auditoria";
import {
  altaNcAuditoriaSchema,
  type EdicionNcAuditoria,
  type NcAuditoriaCreada,
  type NcAuditoriaEditada,
  type OpcionesAltaNcAuditoria,
  type ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria";
import type { Me } from "../shared/me";
import { escribir, pedir } from "./api";

/* Lo que se escribe en las auditorías y en los datos generales de sus no conformidades. Lo demás, en api-ficha.ts. */

const auditoriaGuardada: z.ZodType<AuditoriaGuardada> = z.object({
  id: z.number(),
  nombre: z.string(),
});
const auditoriaEliminada: z.ZodType<AuditoriaEliminada> = z.object({
  ficherosNoEliminados: z.number(),
  aviso: z.string().nullable(),
});

export const crearAuditoria = (me: Me, valores: ValoresAuditoria) =>
  escribir(me, "POST", "/api/auditorias", valores, auditoriaGuardada);
export const editarAuditoria = (
  me: Me,
  id: number,
  cuerpo: { base: ValoresAuditoria; valores: ValoresAuditoria },
) => escribir(me, "PUT", `/api/auditorias/${id}`, cuerpo, auditoriaGuardada);
export const borrarAuditoria = (
  me: Me,
  id: number,
  cuerpo: { base: ValoresAuditoria; documentos: number[] },
) => escribir(me, "DELETE", `/api/auditorias/${id}`, cuerpo, auditoriaEliminada);

const creada = z.object({ id: z.number(), numero: z.string(), tipo: z.string() });
const ncCreada: z.ZodType<NcAuditoriaCreada> = creada;
const ncEditada: z.ZodType<NcAuditoriaEditada> = creada.extend({
  estadoAntes: z.string().nullable(),
  estado: z.string().nullable(),
  aviso: z.string().nullable(),
});
const opciones: z.ZodType<OpcionesAltaNcAuditoria> = z.object({
  tipos: z.array(z.object({ valor: z.enum(TIPOS_NC), nombre: z.string() })),
  puntosNorma: z.array(z.string()),
  responsables: z.array(z.object({ id: z.number(), valor: z.string(), nombre: z.string() })),
});
const edicion: z.ZodType<EdicionNcAuditoria> = z.object({
  auditoria: z.string(),
  numero: z.string(),
  valores: z.record(altaNcAuditoriaSchema.keyof(), z.string()),
});

export const fetchOpcionesAltaNc = (signal?: AbortSignal) =>
  pedir("/api/nc-auditoria/alta/opciones", opciones, signal);
export const crearNcAuditoria = (me: Me, auditoria: string, valores: ValoresNcAuditoria) =>
  escribir(me, "POST", `/api/auditorias/${auditoria}/nc`, valores, ncCreada);
export const fetchEdicionNcAuditoria = (id: number, signal?: AbortSignal) =>
  pedir(`/api/nc-auditoria/${id}/edicion`, edicion, signal);
export const guardarNcAuditoria = (
  me: Me,
  id: number,
  cambio: { base: ValoresNcAuditoria; valores: ValoresNcAuditoria; numero?: string },
) => escribir(me, "PUT", `/api/nc-auditoria/${id}`, cambio, ncEditada);
