import { exigirEscrituraPermitida, rutaDe } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import type { Database } from "./db.js";

/**
 * Auditoría de lo que se hace viendo o actuando como otra persona, y sus reglas de escritura: viendo, ninguna;
 * actuando, solo confirmada. Va justo después de `registrarAcceso` y antes de cualquier otro rechazo, para anotarlos
 * todos. Cada petición añade una fila, que no se vuelve a tocar: cómo terminó está en el registro, con la misma
 * correlación. Si no se puede añadir, la petición responde 500 y no se atiende.
 */
export function registrarControlSuplantacion(app: FastifyInstance, db: Kysely<Database>): void {
  app.addHook("onRequest", async (request, reply) => {
    const s = request.identidad?.suplantacion;
    if (!s) return;
    await db
      .insertInto("noconformidades.auditoria")
      .values({
        momento: new Date(),
        // Solo los identificadores: los nombres no se guardan.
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
