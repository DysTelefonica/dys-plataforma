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

/*
 * Caché TbExpedientesConEntidades tras enlazar o desvincular de E2E. El legacy ejecuta
 * ExpedienteEntidadOperaciones.Registrar con el ámbito E2E para cada miembro de la familia
 * (E2EEnlacesService.bas:128-135 y :209-216); ese bloque (ExpedienteEntidadOperaciones.cls:133-141)
 * escribe solo dos columnas: OrdinalE2E (el de TbExpedientes, NULL si no tiene; texto en la caché) y
 * EnlazadoE2E, «Sí» si hay un enlace vivo (FechaBaja nula) y «No» si no. Un miembro sin enlace pero
 * con un ordinal residual conserva ese ordinal. Si el expediente no tiene fila, se crea solo con
 * esas columnas: BRECHA DE PARIDAD provisional (el legacy la crea entera, con ámbito Todo, :57-62,
 * y otros fronts leen sus cadenas). Se cierra al portar «RegistrarExpEntidades (Todo)» con el
 * formulario completo del expediente; mientras, cada fila parcial creada deja una traza.
 */
export async function registrarEnlaceE2E(
  trx: Transaction<Database>,
  idsExpedientes: number[],
  log: { warn: (objeto: object, mensaje: string) => void },
): Promise<void> {
  const { rows } = await sql<{ id: number; creada: boolean }>`
    INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, enlazadoe2e, ordinale2e)
    SELECT e.idexpediente,
           CASE WHEN EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
                             WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL)
                THEN 'Sí' ELSE 'No' END,
           e.ordinale2e::text
    FROM expedientes_legacy.tbexpedientes e
    WHERE e.idexpediente = ANY(${idsExpedientes}::int[])
    ON CONFLICT (idexpediente) DO UPDATE
      SET enlazadoe2e = EXCLUDED.enlazadoe2e, ordinale2e = EXCLUDED.ordinale2e
    RETURNING idexpediente AS id, (xmax = 0) AS creada`.execute(trx);
  const parciales = rows.filter((r) => r.creada).map((r) => r.id);
  if (parciales.length > 0) {
    log.warn(
      { expedientes: parciales },
      "TbExpedientesConEntidades: fila parcial creada solo con las columnas E2E (brecha de paridad)",
    );
  }
}
