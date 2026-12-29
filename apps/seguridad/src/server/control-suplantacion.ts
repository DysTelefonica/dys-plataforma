import { exigirEscrituraPermitida, rutaDe } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import type { Database } from "./db.js";

/**
 * Audits requests executed while viewing or acting as another user, and enforces impersonation write
 * rules (no writes in `ver` mode; confirmed writes in `actuar` mode). Runs right after
 * `registrarAcceso` so rejected requests are audited too. If insertion fails, the request fails
 * closed with 500 before reaching any handler.
 */
export function registrarControlSuplantacion(app: FastifyInstance, db: Kysely<Database>): void {
  app.addHook("onRequest", async (request, reply) => {
    const s = request.identidad?.suplantacion;
    if (!s) return;
    await db
      .insertInto("seguridad.auditoria")
      .values({
        momento: new Date(),
        // Store numeric identifiers only; never names or emails.
        actor_id: Number(s.actor.id),
        sujeto_id: Number(s.sujeto.id),
        modo: s.modo,
        metodo: request.method,
        ruta: rutaDe(request),
        correlacion: request.traceContext.correlation_id,
      })
      .execute();
    await exigirEscrituraPermitida(request, reply);
  });
}
