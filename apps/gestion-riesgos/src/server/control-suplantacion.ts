import { exigirEscrituraPermitida, rutaDe } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import type { Database } from "./db.js";

/**
 * Audits every request made under "Ver como" or "Actuar como" and enforces write rules:
 * view mode blocks all writes (403); act mode requires explicit confirmation (428).
 * Registered right after `registrarAcceso` so even rejected requests are audited.
 * If the audit insert fails, the request fails with 500 and is not handled.
 */
export function registrarControlSuplantacion(app: FastifyInstance, db: Kysely<Database>): void {
  app.addHook("onRequest", async (request, reply) => {
    const s = request.identidad?.suplantacion;
    if (!s) return;
    await db
      .insertInto("gestionriesgos.auditoria")
      .values({
        momento: new Date(),
        // Store numeric identifiers only; never store names.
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
