/**
 * PUERTO «entregar un JSON a E2E» (issue #42, decisión del propietario L13 de
 * `odd/tasks/e2e-exportador.md`): la web deja el JSON de la familia en la carpeta de entrada de E2E,
 * donde un hook de E2E lo procesa o lo rechaza. El transporte hasta esa carpeta queda detrás de este
 * puerto: hoy un volumen (`carpeta.ts`), mañana un FTP u otra vía, sin tocar a quien entrega.
 *
 * Quien llama pone el nombre final del fichero y el texto exacto del JSON; el puerto no construye
 * nombres ni JSON. SIN CABLEAR: aún no hay quien lo use (falta el constructor del JSON canónico).
 */
export type EntregaE2E = {
  /** Nombre final del fichero: solo un nombre simple que termine en `.json`, sin ruta. */
  nombre: string;
  /** Texto exacto del JSON; se entrega tal cual, sin reserializar ni añadir salto de línea. */
  contenido: string;
};

export interface PuertoEntregaE2E {
  /**
   * Entrega el fichero. Un reintento con el mismo nombre y los mismos bytes termina bien (idempotente);
   * con el mismo nombre y otros bytes lanza y deja intacto lo ya entregado. Cualquier fallo lanza.
   */
  entregar(entrega: EntregaE2E): Promise<void>;
}
