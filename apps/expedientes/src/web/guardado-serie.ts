/** Envía ya cada guardado que esperaba su turno (`enviar` cancela su propia espera). */
export function vaciarEsperas(esperas: Map<string, unknown>, enviar: (clave: string) => void) {
  for (const clave of [...esperas.keys()]) enviar(clave);
}

/**
 * Serializa los guardados por clave: solo uno en vuelo por clave y, mientras
 * tanto, solo el último valor pedido queda pendiente. Así el servidor termina
 * siempre con el último estado aunque un PUT anterior sea más lento.
 * La promesa devuelta termina cuando se ha guardado el valor pedido (o uno más reciente).
 */
export function serializarGuardados<V>(guardar: (clave: string, valor: V) => Promise<void>) {
  const enCurso = new Map<string, Promise<void>>();
  const pendientes = new Map<string, V>();

  return (clave: string, valor: V): Promise<void> => {
    const actual = enCurso.get(clave);
    if (actual) {
      pendientes.set(clave, valor);
      return actual;
    }
    const ciclo = (async () => {
      let siguiente = valor;
      try {
        for (;;) {
          let fallo: unknown;
          let fallido = false;
          try {
            await guardar(clave, siguiente);
          } catch (error) {
            fallo = error;
            fallido = true;
          }
          if (pendientes.has(clave)) {
            siguiente = pendientes.get(clave) as V;
            pendientes.delete(clave);
            continue;
          }
          if (fallido) throw fallo;
          return;
        }
      } finally {
        enCurso.delete(clave);
        pendientes.delete(clave);
      }
    })();
    enCurso.set(clave, ciclo);
    return ciclo;
  };
}
