import type { FastifyReply, FastifyRequest } from "fastify";
import { METODOS_SEGUROS } from "./acceso.js";

export const SOLO_LECTURA = "Solo lectura: estás viendo como otra persona";
export const FALTA_CONFIRMACION = "Confirma la acción: falta la cabecera X-Confirmar-Actuar.";

/**
 * Reglas de escritura durante una suplantación, para `onRequest` (después de `registrarAcceso`):
 * - «ver»: toda escritura da 403;
 * - «actuar»: toda escritura exige `X-Confirmar-Actuar: 1` (si no, 428).
 * La auditoría de ambas personas es de la aplicación: `request.identidad.suplantacion` trae el
 * `actor` (quien actúa de verdad) y el `sujeto` (la persona vista).
 */
export async function exigirEscrituraPermitida(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const suplantacion = request.identidad?.suplantacion;
  if (!suplantacion || METODOS_SEGUROS.has(request.method)) return;
  if (suplantacion.modo === "ver") return reply.code(403).send({ error: SOLO_LECTURA });
  if (request.headers["x-confirmar-actuar"] !== "1") {
    return reply.code(428).send({ error: FALTA_CONFIRMACION });
  }
}
