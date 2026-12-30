import type { ConfirmacionPendiente } from "@dys/ui/Campana";
import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { z } from "zod";
import type { Me } from "../shared/auth";
import { ApiError, enviarResolucionConfirmacion, fetchConfirmacionesRuta } from "./api";

/**
 * Aplicaciones con flujo de confirmación explícita en la campana de la Lanzadera.
 * La consulta la hace el navegador directamente contra cada aplicación, nunca el servidor de la Lanzadera.
 */
export const APLICACIONES_CON_CONFIRMACIONES = [
  { clave: "lanzadera", base: "" },
  { clave: "tablero", base: "/desarrollo" },
] as const;

export type AplicacionConConfirmaciones = {
  clave: string;
  base: string;
};

export type AccionConfirmacion = "confirmar" | "rechazar";

/** Tiempo máximo de espera por aplicación al consultar confirmaciones pendientes. */
export const PLAZO_CONFIRMACIONES_MS = 3_000;

/** Cadencia de sondeo de confirmaciones pendientes (misma que avisos). */
export const INTERVALO_CONFIRMACIONES_MS = 60_000;

const confirmacionServidorSchema = z.object({
  id: z.number().int().positive(),
  aplicacion: z.string().trim().min(1),
  tareaId: z.number().int().positive().nullish(),
  texto: z.string().trim().min(1),
  creadoEn: z.string().min(1),
  caducaEn: z.string().min(1),
});

export const respuestaConfirmacionesSchema = z.object({
  confirmaciones: z.array(confirmacionServidorSchema),
});

const errorConfirmacionSchema = z.object({
  error: z.string().trim().min(1).optional(),
  codigo: z.string().trim().min(1).optional(),
});

const MENSAJES_POR_CODIGO: Readonly<Record<string, string>> = {
  confirmacion_caducada: "La solicitud de confirmación ha caducado.",
  confirmacion_obsoleta: "La solicitud ya no está vigente porque el dato ha cambiado.",
  confirmacion_ya_resuelta: "Esta solicitud ya había sido resuelta.",
};

/**
 * Aplicaciones habilitadas para consultar confirmaciones de la persona actual.
 * Durante cualquier suplantación devuelve lista vacía: nunca se sondean confirmaciones ajenas.
 */
export function aplicacionesConConfirmaciones(
  me: Pick<Me, "aplicaciones" | "esAdmin" | "suplantacion">,
  servicios: Pick<ServiciosComunes, "tablero">,
  catalogo: readonly AplicacionConConfirmaciones[] = APLICACIONES_CON_CONFIRMACIONES,
): AplicacionConConfirmaciones[] {
  if (me.suplantacion !== null) return [];
  return catalogo.filter((app) => {
    if (app.clave === "lanzadera") return me.esAdmin;
    if (app.clave === "tablero") return servicios.tablero;
    return me.aplicaciones.some((a) => a.clave === app.clave && a.url !== null);
  });
}

/** Ruta base de la aplicación de origen a partir de la clave compuesta `<origen>:<id>`. */
export function baseDeConfirmacion(
  clave: string,
  catalogo: readonly AplicacionConConfirmaciones[] = APLICACIONES_CON_CONFIRMACIONES,
): string | null {
  const sep = clave.indexOf(":");
  const origen = sep === -1 ? clave : clave.slice(0, sep);
  return catalogo.find((a) => a.clave === origen)?.base ?? null;
}

/**
 * Consulta confirmaciones pendientes de todas las aplicaciones indicadas.
 * - Si hay suplantación activa, devuelve `[]` sin lanzar peticiones.
 * - Cualquier error de una aplicación (403, 404, 5xx, red, tiempo agotado o formato inesperado) se ignora
 *   de forma aislada devolviendo `[]` para esa aplicación, sin romper la campana ni las demás.
 */
export async function fetchConfirmaciones({
  suplantando,
  aplicaciones,
  plazoMs = PLAZO_CONFIRMACIONES_MS,
}: {
  suplantando: boolean;
  aplicaciones: readonly AplicacionConConfirmaciones[];
  plazoMs?: number;
}): Promise<ConfirmacionPendiente[]> {
  if (suplantando || aplicaciones.length === 0) return [];

  const listas = await Promise.all(
    aplicaciones.map(async (app): Promise<ConfirmacionPendiente[]> => {
      try {
        const crudo = await fetchConfirmacionesRuta(app.base, plazoMs);
        const { confirmaciones } = respuestaConfirmacionesSchema.parse(crudo);
        return confirmaciones.map((item) => ({
          clave: `${app.clave}:${item.id}`,
          id: item.id,
          aplicacion: item.aplicacion,
          texto: item.texto,
          creadoEn: item.creadoEn,
          caducaEn: item.caducaEn,
        }));
      } catch {
        return [];
      }
    }),
  );

  return listas.flat();
}

/** Envía la confirmación o el rechazo a la aplicación de origen. */
export async function resolverConfirmacion(
  item: ConfirmacionPendiente,
  accion: AccionConfirmacion,
  catalogo: readonly AplicacionConConfirmaciones[] = APLICACIONES_CON_CONFIRMACIONES,
): Promise<void> {
  const base = baseDeConfirmacion(item.clave, catalogo);
  if (base === null) {
    throw new Error("No se reconoce la aplicación de origen de esta confirmación.");
  }
  await enviarResolucionConfirmacion(base, item.id, accion);
}

/** Traduce un error al confirmar o rechazar a un mensaje claro en castellano formal. */
export function mensajeErrorConfirmacion(error: unknown, accion: AccionConfirmacion): string {
  if (error instanceof ApiError) {
    const parsed = errorConfirmacionSchema.safeParse(error.cuerpo);
    if (parsed.success) {
      if (parsed.data.error) return parsed.data.error;
      const porCodigo = parsed.data.codigo ? MENSAJES_POR_CODIGO[parsed.data.codigo] : undefined;
      if (porCodigo) return porCodigo;
    }
    if (error.status === 410) return MENSAJES_POR_CODIGO.confirmacion_caducada ?? "";
    if (error.status === 409) return MENSAJES_POR_CODIGO.confirmacion_obsoleta ?? "";
  }
  return accion === "confirmar"
    ? "No se ha podido confirmar la solicitud. Inténtelo de nuevo."
    : "No se ha podido rechazar la solicitud. Inténtelo de nuevo.";
}

/** Configuración de consulta para TanStack Query; aislada por persona y desactivada durante suplantación. */
export function consultaDeConfirmaciones(
  me: Pick<Me, "usuario" | "aplicaciones" | "esAdmin" | "suplantacion">,
  servicios: Pick<ServiciosComunes, "tablero">,
  catalogo: readonly AplicacionConConfirmaciones[] = APLICACIONES_CON_CONFIRMACIONES,
) {
  const suplantando = me.suplantacion !== null;
  const aplicaciones = aplicacionesConConfirmaciones(me, servicios, catalogo);
  const claves = aplicaciones.map((a) => a.clave).join(",");
  return {
    queryKey: ["confirmaciones", me.usuario.id, suplantando, claves] as const,
    queryFn: () => fetchConfirmaciones({ suplantando, aplicaciones }),
    enabled: !suplantando && aplicaciones.length > 0,
    refetchInterval: INTERVALO_CONFIRMACIONES_MS,
    retry: false,
    gcTime: 0,
  };
}
