import { z } from "zod";

/*
 * Enlazar a E2E / Desvincular de E2E (legacy `FormExpedientesGestion.EnlazarDesvincular`,
 * :3773-3830): el servidor alterna según el estado del expediente pulsado y responde cuántos
 * expedientes de su familia cambian, con los mensajes del legacy.
 */

/** Lo que devuelve `POST /api/expedientes/:id/e2e`. */
export const respuestaE2eSchema = z.object({
  accion: z.enum(["enlazar", "desvincular"]),
  /** Expedientes de la familia enlazados o dados de baja (no el tamaño de la familia). */
  cantidad: z.number().int().nonnegative(),
  /** Estado del expediente pulsado tras la operación. */
  enlazado: z.boolean(),
});
export type RespuestaE2e = z.infer<typeof respuestaE2eSchema>;

/** Lo que devuelve `GET /api/expedientes/:id/e2e` (`E2EEnlacesService.EstaVinculado`). */
export const estadoE2eSchema = z.object({ enlazado: z.boolean() });
export type EstadoE2e = z.infer<typeof estadoE2eSchema>;

/** El texto del MsgBox del legacy (`.cls:3815-3818`). */
export const mensajeResultado = (r: Pick<RespuestaE2e, "accion" | "cantidad">): string =>
  `${r.cantidad} expedientes ${r.accion === "enlazar" ? "vinculados a" : "desvinculados de"} E2E`;

export const MENSAJES_E2E = {
  soloPerfil: "Solo las personas tramitadoras pueden enlazar o desvincular expedientes de E2E.",
  idNoValido: "El identificador del expediente no es válido.",
  noEncontrado: "Expediente no encontrado.",
  sinLanzadera:
    "No se puede enlazar ni desvincular: su cuenta no tiene identificador de la Lanzadera y el enlace con E2E lo registra. No se ha cambiado nada.",
  choqueOrdinal:
    "Otra operación de E2E ha reservado a la vez el mismo número de orden. No se ha cambiado nada: vuelva a intentarlo.",
  sinFamilia: "Ningún ID corresponde a un expediente existente.",
} as const;
