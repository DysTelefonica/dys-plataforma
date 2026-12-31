import { type Kysely, sql } from "kysely";
import type { Database } from "../db.js";
import { asignarOrdinalesFaltantes, CLAVE_BLOQUEO_E2E, familiaDe, type Trx } from "../e2e.js";
import { generarJsonE2E } from "../e2e-json/index.js";
import type { PuertoAvisoCambioE2E, SolicitudAvisoE2E } from "../notificar-e2e.js";
import { insertarFilaColaE2E } from "./exportar.js";

/**
 * Adaptador real de `PuertoAvisoCambioE2E`: calca `NotifyChange`
 * (modNotifyChangeE2E.bas:50-135).
 *
 *  1. Si el expediente avisado no está enlazado a E2E (`EstaVinculado`: un enlace sin `FechaBaja`), no
 *     hace nada (:61).
 *  2. Raíz y familia (`DescubrirFamilia`, :65-79); a los miembros sin `OrdinalE2E` se les asigna un
 *     `nextval` de `tbexpedientes_ordinale2e_seq` en orden de id, con huecos y sin MAX+1 (L28;
 *     `AssignMissingOrdinals`, E2EFamilyExportHelper.bas:60-117, que el JSON del legacy invoca en
 *     ExpedienteJsonExporter.bas:385) y se conserva aunque el hash no
 *     cambie; después JSON y hash con ordinal 0 (:88-96): el hash no depende del `meta`, así que sirve
 *     para comparar sin gastar un valor de la secuencia.
 *  3. Si `HashUltimaExportacion` de la raíz no está vacío y es igual al hash, no hace nada (:111).
 *  4. Si no, encola la familia como Enlazar (`insertarFilaColaE2E`: fila `Auto`/`Pendiente`, con
 *     `IDUsuarioOrigen` Null) y, solo entonces, escribe `HashActual` de la raíz (:118-132). La entrega y
 *     `HashUltimaExportacion` son de Automatización: hasta que entrega, cada aviso deja otra fila.
 *
 * Transacción propia, DESPUÉS del COMMIT del negocio (como el legacy, que lo llama tras `CommitTrans`):
 * lo guardado nunca se deshace. Ordena los bloqueos igual que Enlazar (las filas de la familia por id y
 * después el bloqueo de aviso de E2E) para no interbloquearse con él. Nunca lanza (el legacy: `On Error
 * GoTo ErrorHandler` sin propagar, :56 y :135-138): cualquier fallo se registra con nivel ERROR y se deja
 * pasar.
 */

/** Usuario del `meta` del JSON cuando quien avisa no lo da; no entra en el hash. */
const USUARIO_POR_DEFECTO = "expedientes-web";

export type OpcionesAvisoE2E = { db: Kysely<Database>; ahora: () => Date };

/** `NotifyChange` dentro de la transacción. */
async function notificarCambio(
  trx: Trx,
  ahora: () => Date,
  solicitud: SolicitudAvisoE2E,
): Promise<void> {
  const { expediente } = solicitud;
  const enlazado = await sql`SELECT 1 FROM expedientes_legacy.tbe2eenlaces
    WHERE idexpediente = ${expediente} AND fechabaja IS NULL`.execute(trx);
  if (enlazado.rows.length === 0) return;

  const familia = await familiaDe(trx, expediente);
  const raiz = familia[0] as number;
  await sql`SELECT idexpediente FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${familia}::int[]) ORDER BY idexpediente FOR UPDATE`.execute(trx);
  await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_E2E}))`.execute(trx);

  // El legacy asigna los OrdinalE2E que faltan al construir el JSON (ExpedienteJsonExporter.bas:385) y lo
  // confirma antes de comparar el hash (:392-396): persiste aunque el hash no haya cambiado.
  await asignarOrdinalesFaltantes(trx, familia);

  const usuario = solicitud.usuario ?? USUARIO_POR_DEFECTO;
  const { hash } = await generarJsonE2E(trx, familia, {
    generadoEn: ahora(),
    usuario,
    ordinal: 0,
  });
  const ultimo = (
    await sql<{ h: string | null }>`SELECT hashultimaexportacion AS h
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${raiz}`.execute(trx)
  ).rows[0]?.h;
  if (ultimo && ultimo === hash) return;

  const fila = await insertarFilaColaE2E(trx, ahora(), {
    raiz,
    ids: familia,
    tipoOrigen: "Auto",
    idUsuario: null,
    usuario,
    log: solicitud.log,
  });
  await sql`UPDATE expedientes_legacy.tbexpedientes SET hashactual = ${fila.hash}
    WHERE idexpediente = ${raiz}`.execute(trx);
  solicitud.log.info(
    { expediente, raiz, ordinal: fila.ordinal },
    "Cambio de un expediente enlazado encolado para E2E",
  );
}

export function crearAdaptadorAvisoE2E({ db, ahora }: OpcionesAvisoE2E): PuertoAvisoCambioE2E {
  return {
    async avisar(solicitud) {
      try {
        await db.transaction().execute((trx) => notificarCambio(trx, ahora, solicitud));
      } catch (error) {
        solicitud.log.error(
          { expediente: solicitud.expediente, err: error },
          "No se pudo encolar para E2E el cambio del expediente: lo guardado se mantiene",
        );
      }
    },
  };
}
