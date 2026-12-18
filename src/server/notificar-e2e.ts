import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";
import { familiaDe } from "./e2e.js";

/**
 * PUERTO «aviso de cambio a E2E» — REQUISITO PREVIO DE LA CONVIVENCIA (issue #42).
 *
 * Tras confirmar `ExpedienteOperaciones.Registrar` (`classes/ExpedienteOperaciones.cls:569-583`), el
 * legacy llama a `modNotifyChangeE2E.NotifyChange(db, IDExpediente, 0)`
 * (`modules/modNotifyChangeE2E.bas:50-135`). Si el expediente está enlazado a E2E
 * (`E2EEnlacesService.EstaVinculado`), construye el JSON canónico de su familia, calcula su hash
 * FNV-1a32 y lo compara con `TbExpedientes.HashUltimaExportacion`; si difiere o falta, encola una
 * instantánea (`TipoOrigen = 'Auto'`, `IDUsuarioOrigen = 0`) en `TbE2ECola` y escribe
 * `TbExpedientes.HashActual`. El lote nocturno de E2E lee `HashActual` para detectar los cambios.
 *
 * Hay dos adaptadores. El real (`crearAdaptadorAvisoE2E`, `src/server/e2e-exportacion/aviso.ts`) hace lo
 * mismo con el contrato de entrega acordado con SANEAMIENTO: en una transacción propia y serializado con
 * el bloqueo de E2E, registra la fila ya «Enviado», entrega el JSON a la carpeta de entrada de E2E y
 * escribe `HashUltimaExportacion` y `HashActual` de la raíz; se activa con `E2E_CARPETA_ENTRADA`. El del
 * MVP (`adaptadorAvisoMvp`) NO escribe nada: no encola, no calcula el hash y no escribe `HashActual`;
 * contra datos reales, un cambio hecho desde la web no sería detectado por el lote nocturno. Se elige en
 * `buildApp`.
 *
 * Los avisos de varios expedientes a la vez (Cambiar Tipo) pasan por `avisarPorFamilia`, que calca
 * `NotificarCambioE2EPorFamilia` (`modNotifyChangeE2E.bas:186-248`).
 *
 * Como en el legacy, se llama DESPUÉS de confirmar la transacción y nunca es fatal: quien llama
 * registra el fallo y sigue, porque lo guardado ya está confirmado
 * (`On Error Resume Next`, `ExpedienteOperaciones.cls:577-583`).
 */
export type SolicitudAvisoE2E = {
  /** El expediente guardado. El legacy pasa `0` como usuario del cambio (`IDUsuarioOrigen` Null). */
  expediente: number;
  /**
   * El usuario que consta en el `meta` del JSON (el `Environ("USERNAME")` del legacy). Si quien llama no
   * lo da, el adaptador real usa un valor fijo: no entra en el hash.
   */
  usuario?: string;
  log: {
    info: (objeto: object, mensaje: string) => void;
    error: (objeto: object, mensaje: string) => void;
  };
};

export interface PuertoAvisoCambioE2E {
  avisar(solicitud: SolicitudAvisoE2E): Promise<void>;
}

/** Adaptador del MVP: solo deja una traza. NO vale contra datos reales. */
export const adaptadorAvisoMvp: PuertoAvisoCambioE2E = {
  async avisar(solicitud) {
    solicitud.log.info(
      { expediente: solicitud.expediente },
      "Aviso a E2E sin enviar: adaptador del MVP, HashActual no se escribe (requisito previo de la convivencia, issue #42)",
    );
  },
};

/**
 * El `meta.user` del JSON: el usuario de red del sujeto o, si no consta, su nombre (como el usuario de
 * los enlaces a E2E). Es el `Environ("USERNAME")` del legacy; no entra en el hash.
 */
export const usuarioDeAviso = (identidad: { usuarioRed: string | null; nombre: string }): string =>
  identidad.usuarioRed ?? identidad.nombre;

/**
 * `NotificarCambioE2EPorFamilia` (`modNotifyChangeE2E.bas:186-248`): una escritura que toca varios
 * expedientes avisa una vez por familia. Se salta los expedientes sin enlace vivo (`EstaVinculado`) y avisa
 * con el primero de los enlazados de cada raíz, en el orden dado. Nunca lanza: un fallo al descubrir las
 * familias se registra y no deshace lo ya confirmado.
 */
export async function avisarPorFamilia(
  db: Kysely<Database>,
  puerto: PuertoAvisoCambioE2E,
  {
    expedientes,
    usuario,
    log,
  }: Pick<SolicitudAvisoE2E, "usuario" | "log"> & {
    expedientes: number[];
  },
): Promise<void> {
  let elegidos: number[];
  try {
    elegidos = await db.transaction().execute(async (trx) => {
      const raices = new Set<number>();
      const primeros: number[] = [];
      for (const id of expedientes) {
        const enlazado = await sql`SELECT 1 FROM expedientes_legacy.tbe2eenlaces
          WHERE idexpediente = ${id} AND fechabaja IS NULL`.execute(trx);
        if (enlazado.rows.length === 0) continue;
        const raiz = (await familiaDe(trx, id))[0] as number;
        if (raices.has(raiz)) continue;
        raices.add(raiz);
        primeros.push(id);
      }
      return primeros;
    });
  } catch (error) {
    log.error({ expedientes, err: error }, "No se pudo descubrir la familia para avisar a E2E");
    return;
  }
  for (const expediente of elegidos) {
    try {
      await puerto.avisar({ expediente, ...(usuario !== undefined && { usuario }), log });
    } catch (error) {
      log.error({ expediente, err: error }, "No se pudo avisar del cambio a E2E");
    }
  }
}
