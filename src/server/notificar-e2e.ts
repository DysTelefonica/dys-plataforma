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
 * El adaptador del MVP (`adaptadorAvisoMvp`) NO escribe nada: no encola, no calcula el hash y no
 * escribe `HashActual`. Contra datos reales, un cambio hecho desde la web no sería detectado por el
 * lote nocturno hasta que exista el adaptador real (exportador JSON canónico y hash, EXP-169): por eso
 * es requisito previo de la convivencia, igual que la cola de exportación (`e2e.ts`). Cambiar de
 * adaptador es sustituir este objeto en `buildApp`.
 *
 * Como en el legacy, se llama DESPUÉS de confirmar la transacción y nunca es fatal: quien llama
 * registra el fallo y sigue, porque lo guardado ya está confirmado
 * (`On Error Resume Next`, `ExpedienteOperaciones.cls:577-583`).
 */
export type SolicitudAvisoE2E = {
  /** El expediente guardado. El legacy pasa `0` como usuario del cambio; el adaptador real hará lo mismo. */
  expediente: number;
  log: { info: (objeto: object, mensaje: string) => void };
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
