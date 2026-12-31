import { sql } from "kysely";
import { MENSAJES_E2E } from "../../shared/e2e.js";
import { Rechazo, type Trx } from "../e2e.js";
import { generarJsonE2E } from "../e2e-json/index.js";
import { ahoraEnMadrid } from "../ultimo-cambio.js";

/**
 * Encolar la instantánea de una familia en `TbE2ECola` (`E2EQueue_EnqueueFamilySnapshot`,
 * ManualE2EExport.bas:78-160): el único camino de Enlazar (`index.ts`), el aviso de cambio (`aviso.ts`) y
 * «Exportar a E2E ahora» (`src/server/e2e-gestor.ts`), dentro de la transacción de quien llama:
 *  1. Ordinal: `nextval` del contador único de la cola, la identidad de `TbReservaOrdinalE2ECola`, de la
 *     que también lo toman el Access y el valor por defecto de `TbE2ECola.OrdinalE2E` (nunca MAX+1). Se
 *     pide ANTES de insertar porque el `meta` del JSON lleva el ordinal (`IDExportacion` e `IDBatch`) y el
 *     JSON se guarda en la misma fila. La web solo usa la secuencia, no la tabla de reserva.
 *  2. JSON y hash de la familia (`generarJsonE2E`), leídos en la transacción: ven los enlaces y los
 *     ordinales recién escritos.
 *  3. INSERT con ese ordinal explícito, protegido por un SAVEPOINT: si el índice único del ordinal
 *     rechaza el valor (23505; p. ej. una fila escrita a mano por delante de la secuencia), se
 *     deshace solo el INSERT y se reintenta con el siguiente `nextval` (y su JSON), hasta 3 reintentos.
 *
 * La fila queda «Pendiente». La entrega, el estado «Enviado», `FechaProcesado` y `HashUltimaExportacion`
 * de la raíz son del proceso de Automatización: la web no los escribe.
 */

const SECUENCIA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";
const INDICE_ORDINAL = "tbe2ecola_ux_tbe2ecola_ordinale2e";
const REINTENTOS = 3;

/** Solo el choque en el índice único del ordinal de la cola; otra violación sigue siendo un error. */
const esChoqueOrdinal = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === "23505" &&
  (error as { constraint?: unknown }).constraint === INDICE_ORDINAL;

/** Lo que escribe una fila de `TbE2ECola` (`E2EQueue_InsertColaRow`, ManualE2EExport.bas:180-216). */
export type FilaColaE2E = {
  /** La raíz de la familia: a ella se asocia la fila de la cola. */
  raiz: number;
  /** Los ids de la familia, ya con su OrdinalE2E asignado. */
  ids: number[];
  tipoOrigen: "Auto" | "Manual";
  /** `IDUsuarioOrigen`: `null` si no hay usuario (el legacy escribe Null cuando es <= 0, ManualE2EExport.bas:201). */
  idUsuario: number | null;
  /** El usuario que consta en el `meta` del JSON. */
  usuario: string;
  log: { info: (objeto: object, mensaje: string) => void };
};

export async function insertarFilaColaE2E(
  trx: Trx,
  instante: Date,
  fila: FilaColaE2E,
): Promise<{ idCola: number; ordinal: number; hash: string }> {
  const fecha = ahoraEnMadrid(instante);

  for (let intento = 0; ; intento++) {
    const ordinal = Number(
      (await sql<{ n: string }>`SELECT nextval(${SECUENCIA}::regclass) AS n`.execute(trx)).rows[0]
        ?.n,
    );
    const { json, hash } = await generarJsonE2E(trx, fila.ids, {
      generadoEn: instante,
      usuario: fila.usuario,
      ordinal,
    });

    await sql`SAVEPOINT cola_e2e`.execute(trx);
    try {
      const { rows } = await sql<{ idcola: number }>`INSERT INTO expedientes_legacy.tbe2ecola
        (idexpediente, ordinale2e, hashdetectado, fechadeteccion, tipoorigen, estado,
         idusuarioorigen, jsongenerado, estadoimportacion)
        VALUES (${fila.raiz}, ${ordinal}, ${hash}, ${fecha}::timestamp(0),
                ${fila.tipoOrigen}, 'Pendiente', ${fila.idUsuario}, ${json}, 'Pendiente')
        RETURNING idcola`.execute(trx);
      await sql`RELEASE SAVEPOINT cola_e2e`.execute(trx);
      return { idCola: (rows[0] as { idcola: number }).idcola, ordinal, hash };
    } catch (error) {
      await sql`ROLLBACK TO SAVEPOINT cola_e2e`.execute(trx);
      if (!esChoqueOrdinal(error)) throw error;
      if (intento >= REINTENTOS) throw new Rechazo(409, MENSAJES_E2E.choqueOrdinal);
      fila.log.info(
        { raiz: fila.raiz, ordinal, intento: intento + 1 },
        "Ordinal de la cola de E2E ya ocupado: se reintenta con el siguiente de la secuencia",
      );
    }
  }
}
