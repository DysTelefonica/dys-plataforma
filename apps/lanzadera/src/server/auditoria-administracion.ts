import type { Kysely } from "kysely";
import type { AuditoriaAdministracionTable, Database } from "./db.js";

/**
 * Anota una acción de administración en `auditoria_administracion`. Se llama dentro de la transacción del cambio:
 * sin la fila no hay cambio. El detalle nunca lleva correos, nombres, tokens ni hashes.
 */
export async function anotarAdministracion(
  db: Kysely<Database>,
  fila: {
    momento: Date;
    /** `null` cuando viene de una orden en el servidor. */
    actorId: number | null;
    accion: AuditoriaAdministracionTable["accion"];
    sujetoId: number;
    detalle?: Record<string, unknown>;
  },
): Promise<void> {
  await db
    .insertInto("auditoria_administracion")
    .values({
      momento: fila.momento,
      actor_id: fila.actorId,
      accion: fila.accion,
      sujeto_id: fila.sujetoId,
      detalle: fila.detalle ?? {},
    })
    .execute();
}
