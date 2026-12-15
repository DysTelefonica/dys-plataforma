import { sql, type Transaction } from "kysely";
import type { Database } from "./db.js";

/*
 * Caché TbExpedientesConEntidades tras un cambio de tipo. El legacy llama a RegistrarExpEntidades
 * (ExpedienteOperaciones.cls:629-686 → ExpedienteEntidadOperaciones.Registrar :17-167) y esta
 * recalcula siempre la fila entera (ámbito Todo, :655-656); de todas sus columnas, la única que
 * depende del tipo es TipoParaLista (Expediente.cls:685-711: «AM» si EsAM, «C» si EsExpediente y,
 * para lotes y basados, vacío → NULL, :74-80 de ExpedienteEntidadOperaciones). Las demás salen de
 * datos que un cambio de tipo no toca, así que aquí solo se recalcula esa. Si el expediente no
 * tiene fila, se crea, como el AddNew del legacy (:57-62).
 */
export async function registrarTipoParaLista(
  trx: Transaction<Database>,
  idExpediente: number,
): Promise<void> {
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, tipoparalista)
    SELECT e.idexpediente,
           CASE WHEN lower(e.esam) = 'sí' THEN 'AM'
                WHEN lower(e.esexpediente) = 'sí' THEN 'C' END
    FROM expedientes_legacy.tbexpedientes e
    WHERE e.idexpediente = ${idExpediente}
    ON CONFLICT (idexpediente) DO UPDATE SET tipoparalista = EXCLUDED.tipoparalista`.execute(trx);
}
