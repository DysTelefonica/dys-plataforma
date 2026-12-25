import type { TipoPantallazo } from "../shared/tablero";

/** Un pantallazo preparado para subir, con lo que se sabe de su subida. */
export type Elemento = {
  id: string;
  nombre: string;
  tipo: TipoPantallazo;
  bytes: number;
  archivo: Blob;
  /** Dirección local para la miniatura, mientras no se ha enviado. */
  vista?: string;
  estado: "pendiente" | "subido" | "fallido";
  /** Por qué falló la última vez (solo con `estado` «fallido»). */
  error?: string;
};

/** Sube uno; rechaza con el motivo si falla. */
export type SubirUno = (elemento: Elemento) => Promise<void>;

/**
 * Sube de uno en uno, en orden, los que aún no están subidos. Un fallo no detiene a los demás y no
 * toca a los ya subidos: un reintento llama otra vez y solo repite los que faltan.
 */
export async function subirPendientes(
  elementos: readonly Elemento[],
  subir: SubirUno,
  mensaje: (error: unknown) => string,
  alCambiar?: (elementos: readonly Elemento[]) => void,
): Promise<Elemento[]> {
  let actual = elementos.map((e) => ({ ...e }));
  for (let i = 0; i < actual.length; i++) {
    const elemento = actual[i];
    if (!elemento || elemento.estado === "subido") continue;
    try {
      await subir(elemento);
      actual = reemplazar(actual, i, { ...elemento, estado: "subido", error: undefined });
    } catch (error) {
      actual = reemplazar(actual, i, { ...elemento, estado: "fallido", error: mensaje(error) });
    }
    alCambiar?.(actual);
  }
  return actual;
}

const reemplazar = (lista: Elemento[], i: number, nuevo: Elemento): Elemento[] =>
  lista.map((e, j) => (i === j ? nuevo : e));

export type EstadoAlta = { tareaId: number | null; elementos: readonly Elemento[] };

/**
 * Crea la tarea una sola vez y sube sus pantallazos. Si `crear` falla, no hay tarea y el estado no
 * cambia. Si falla la subida de alguno, la tarea y los ya subidos se conservan en el estado devuelto:
 * volver a llamar con él no crea otra tarea y solo sube los que faltan.
 */
export async function avanzarAlta(
  estado: EstadoAlta,
  crear: () => Promise<number>,
  subir: (tareaId: number, elemento: Elemento) => Promise<void>,
  mensaje: (error: unknown) => string,
  alCambiar?: (estado: EstadoAlta) => void,
): Promise<EstadoAlta> {
  const tareaId = estado.tareaId ?? (await crear());
  alCambiar?.({ tareaId, elementos: estado.elementos });
  const elementos = await subirPendientes(
    estado.elementos,
    (e) => subir(tareaId, e),
    mensaje,
    (lista) => alCambiar?.({ tareaId, elementos: lista }),
  );
  return { tareaId, elementos };
}

export const faltan = (elementos: readonly Elemento[]): Elemento[] =>
  elementos.filter((e) => e.estado !== "subido");

/** Evita que un doble clic lance dos veces la misma operación: mientras una corre, las demás no hacen nada. */
export function unaALaVez<A extends unknown[], R>(
  funcion: (...argumentos: A) => Promise<R>,
): (...argumentos: A) => Promise<R | undefined> {
  let ocupada = false;
  return async (...argumentos) => {
    if (ocupada) return undefined;
    ocupada = true;
    try {
      return await funcion(...argumentos);
    } finally {
      ocupada = false;
    }
  };
}
