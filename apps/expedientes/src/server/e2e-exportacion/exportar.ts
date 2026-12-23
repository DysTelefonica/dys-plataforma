import { sql } from "kysely";
import { MENSAJES_E2E } from "../../shared/e2e.js";
import { MENSAJE_FALLO_ENTREGA, Rechazo, type Trx } from "../e2e.js";
import { generarJsonE2E } from "../e2e-json/index.js";
import { causaFalloEntrega, type PuertoEntregaE2E } from "../entrega-e2e/puerto.js";
import { ahoraEnMadrid } from "../ultimo-cambio.js";

/**
 * Registrar y entregar la instantánea de una familia: lo que comparten Enlazar
 * (`E2EQueue_EnqueueFamilySnapshot`, ManualE2EExport.bas:71-196, `index.ts`) y el aviso de cambio
 * (`NotifyChange`, modNotifyChangeE2E.bas:118-132, `aviso.ts`). Un único camino, con el contrato que
 * SANEAMIENTO pactó con Automatización (odd/tasks/e2e-exportador.md L13-L16), todo dentro de la
 * transacción de quien llama:
 *  1. Ordinal: `nextval` de la secuencia que es el DEFAULT de `TbE2ECola.OrdinalE2E` (nunca MAX+1: el
 *     Access y la web son dos escritores). Se pide ANTES de insertar porque el `meta` del JSON lleva el
 *     ordinal (`IDExportacion` e `IDBatch`) y el JSON se guarda en la misma fila.
 *  2. JSON y hash de la familia (`generarJsonE2E`), leídos en la transacción: ven los enlaces y los
 *     ordinales recién escritos.
 *  3. INSERT con ese ordinal explícito, protegido por un SAVEPOINT: si el índice único del ordinal
 *     rechaza el valor (23505; p. ej. una fila escrita por el Access por delante de la secuencia), se
 *     deshace solo el INSERT y se reintenta con el siguiente `nextval` (y su JSON), hasta 3 reintentos.
 *  4. `HashUltimaExportacion` de la raíz = `HashDetectado` (lo que escribía el drainer del legacy) y,
 *     solo si se pide (el aviso de cambio), `HashActual` de la raíz: el legacy lo escribe después de
 *     encolar (modNotifyChangeE2E.bas:125-132) y Enlazar no lo escribe.
 *  5. Entrega del fichero, lo último que puede fallar. Si falla, se lanza: la transacción entera se
 *     deshace, y con ella la fila y los hashes (la compensación «borrar la fila si falla la escritura»
 *     del contrato queda cubierta por el rollback, igual que el legacy deshace todo si falla el
 *     encolado, E2EEnlacesService.bas:138-142).
 *
 * Riesgo residual: el fichero se escribe antes del COMMIT. Si el commit falla después (caída de la
 * conexión o de la aplicación), queda un fichero en la carpeta sin fila. Es el mismo orden del contrato
 * de SANEAMIENTO (fila, fichero, borrar la fila si falla); el hueco no se puede cerrar sin un commit en
 * dos fases con el transporte. El nombre lleva el ordinal, que la secuencia no reutiliza, así que otra
 * exportación no puede chocar con él; el rechazo o proceso del fichero huérfano es de E2E. Tampoco se
 * deshace la secuencia: una exportación fallida deja un hueco en los ordinales de la cola.
 *
 * `insertarFilaColaE2E` (pasos 1 a 3) también lo usa «Exportar a E2E ahora» del Gestor E2E
 * (`src/server/e2e-gestor.ts`) con `Manual`/`Pendiente`: sin los pasos 4 y 5, porque la entrega es del drainer.
 *
 * Modo de pruebas de E2E (prefijo `TEST_` del nombre): la web no tiene modo de pruebas; no implementado.
 */

const SECUENCIA = "expedientes_legacy.tbe2ecola_ordinale2e_seq";
const INDICE_ORDINAL = "tbe2ecola_ux_tbe2ecola_ordinale2e";
const REINTENTOS = 3;

/** Solo el choque en el índice único del ordinal de la cola; otra violación sigue siendo un error. */
const esChoqueOrdinal = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === "23505" &&
  (error as { constraint?: unknown }).constraint === INDICE_ORDINAL;

export type SolicitudExportacionE2E = {
  /** La raíz de la familia: a ella se asocia la fila de la cola. */
  raiz: number;
  /** Los ids de la familia, ya con su OrdinalE2E asignado. */
  ids: number[];
  tipoOrigen: "Auto";
  /** `IDUsuarioOrigen`: `null` si no hay usuario (el legacy escribe Null cuando es <= 0, ManualE2EExport.bas:134). */
  idUsuario: number | null;
  /** El usuario que consta en el `meta` del JSON. */
  usuario: string;
  /** Escribir también `HashActual` de la raíz (solo el aviso de cambio). */
  escribirHashActual: boolean;
  /** Lo que se deshace si falla la entrega, para el registro («el enlace», «la exportación»). */
  operacion: string;
  log: {
    info: (objeto: object, mensaje: string) => void;
    error: (objeto: object, mensaje: string) => void;
  };
};

export type OpcionesExportacionE2E = {
  entrega: PuertoEntregaE2E;
  ahora: () => Date;
};

/** Lo que escribe una fila de `TbE2ECola` (`E2EQueue_InsertColaRow`, ManualE2EExport.bas:172-208). */
export type FilaColaE2E = {
  /** La raíz de la familia: a ella se asocia la fila de la cola. */
  raiz: number;
  /** Los ids de la familia, ya con su OrdinalE2E asignado. */
  ids: number[];
  tipoOrigen: "Auto" | "Manual";
  /**
   * «Enviado» (la web ya entrega el fichero: `FechaProcesado` = ahora) o «Pendiente» (la fila que deja
   * «Exportar a E2E ahora», como el Access: `FechaProcesado` nula, la entrega la hace el drainer).
   */
  estado: "Enviado" | "Pendiente";
  idUsuario: number | null;
  usuario: string;
  log: SolicitudExportacionE2E["log"];
};

/**
 * Los pasos 1 a 3 del contrato (arriba): ordinal de la secuencia, JSON y hash de la familia, e INSERT con
 * SAVEPOINT y reintento ante un choque del ordinal. Lo comparten la exportación al enlazar y al avisar de
 * un cambio (`exportarFamiliaE2E`) y «Exportar a E2E ahora» (`src/server/e2e-gestor.ts`).
 */
export async function insertarFilaColaE2E(
  trx: Trx,
  instante: Date,
  fila: FilaColaE2E,
): Promise<{ idCola: number; ordinal: number; hash: string; json: string }> {
  const fecha = ahoraEnMadrid(instante);
  const procesada = fila.estado === "Enviado" ? fecha : null;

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
         fechaprocesado, idusuarioorigen, jsongenerado, estadoimportacion)
        VALUES (${fila.raiz}, ${ordinal}, ${hash}, ${fecha}::timestamp(0),
                ${fila.tipoOrigen}, ${fila.estado}, ${procesada}::timestamp(0),
                ${fila.idUsuario}, ${json}, 'Pendiente')
        RETURNING idcola`.execute(trx);
      await sql`RELEASE SAVEPOINT cola_e2e`.execute(trx);
      return { idCola: (rows[0] as { idcola: number }).idcola, ordinal, hash, json };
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

export async function exportarFamiliaE2E(
  trx: Trx,
  { entrega, ahora }: OpcionesExportacionE2E,
  solicitud: SolicitudExportacionE2E,
): Promise<{ ordinal: number; hash: string }> {
  const instante = ahora();
  const fecha = ahoraEnMadrid(instante);

  const { ordinal, hash, json } = await insertarFilaColaE2E(trx, instante, {
    raiz: solicitud.raiz,
    ids: solicitud.ids,
    tipoOrigen: solicitud.tipoOrigen,
    estado: "Enviado",
    idUsuario: solicitud.idUsuario,
    usuario: solicitud.usuario,
    log: solicitud.log,
  });

  // Los hashes de la raíz se guardan antes de entregar: así la entrega es lo último que puede fallar
  // y, si falla, el rollback deshace también estas actualizaciones.
  await sql`UPDATE expedientes_legacy.tbexpedientes SET hashultimaexportacion = ${hash}
    WHERE idexpediente = ${solicitud.raiz}`.execute(trx);
  if (solicitud.escribirHashActual) {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET hashactual = ${hash}
      WHERE idexpediente = ${solicitud.raiz}`.execute(trx);
  }

  const nombre = `${solicitud.raiz}_${ordinal}_${fecha.replace(/[- :]/g, "")}.json`;
  try {
    await entrega.entregar({ nombre, contenido: json });
  } catch (error) {
    solicitud.log.error(
      {
        event_code: "e2e.entrega.fallida",
        raiz: solicitud.raiz,
        ordinal,
        nombre,
        causa: causaFalloEntrega(error),
        error: String(error),
      },
      `No se pudo entregar el JSON a la carpeta de entrada de E2E: se deshace ${solicitud.operacion}`,
    );
    throw new Rechazo(502, MENSAJE_FALLO_ENTREGA);
  }
  return { ordinal, hash };
}
