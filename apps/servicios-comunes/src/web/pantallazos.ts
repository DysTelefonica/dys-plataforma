import { estaRetirado, PANTALLAZO_MAX_BYTES, type TipoPantallazo } from "../shared/tablero";
import { fechaCorta } from "./fechas";

/** Aviso junto a cualquier zona para pegar pantallazos, mientras el entorno no admita datos reales. */
export const AVISO_DATOS_REALES =
  "Solo datos ficticios. Valen los pantallazos de las aplicaciones web de este entorno; los de Access en uso no, ni siquiera tapando los datos.";

/** El mismo aviso en el formulario de alta, que además cubre los nombres de personas. */
export const AVISO_DATOS_REALES_NOMBRES =
  "Solo datos ficticios. Valen los pantallazos de las aplicaciones web de este entorno; los de Access en uso no, ni siquiera tapando los datos. En nombres y textos, use nombres inventados o el papel («Tramitadora 1»).";

/**
 * El aviso que toca, o ninguno: solo se muestra si `/api/me` dice `datosReales: false`; un valor
 * que falta cuenta como falso (el esquema de `/api/me` ya lo rellena).
 */
export const avisoDatosReales = (
  datosReales: boolean | undefined,
  conNombres = false,
): string | null =>
  datosReales === true ? null : conNombres ? AVISO_DATOS_REALES_NOMBRES : AVISO_DATOS_REALES;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

const empieza = (cabecera: Uint8Array, firma: readonly number[]) =>
  firma.every((byte, i) => cabecera[i] === byte);

/** El tipo real por su contenido: el nombre y el tipo declarado no cuentan. */
export function tipoPorFirma(cabecera: Uint8Array): TipoPantallazo | null {
  if (empieza(cabecera, PNG)) return "image/png";
  if (empieza(cabecera, JPEG)) return "image/jpeg";
  return null;
}

export function formatearTamano(bytes: number): string {
  if (bytes < 1_048_576) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1_048_576).toFixed(1).replace(".", ",")} MB`;
}

export type Candidato = { nombre: string; bytes: number; cabecera: Uint8Array };
export type Evaluacion = { ok: true; tipo: TipoPantallazo } | { ok: false; mensaje: string };

/**
 * Ayuda del cliente antes de enviar; la comprobación real es la del servidor. `hay` es lo que ya
 * se ha preparado y `max` el cupo del lugar.
 */
export function evaluarFichero(candidato: Candidato, hay: number, max: number): Evaluacion {
  const { nombre } = candidato;
  if (hay >= max) {
    return {
      ok: false,
      mensaje: `Solo caben ${max} pantallazos aquí: «${nombre}» no se ha añadido. Quite alguno si quiere cambiarlo.`,
    };
  }
  const tipo = tipoPorFirma(candidato.cabecera);
  if (!tipo) {
    return {
      ok: false,
      mensaje: `«${nombre}» no es una imagen PNG ni JPEG. Se comprueba el contenido del fichero, no su nombre.`,
    };
  }
  if (candidato.bytes > PANTALLAZO_MAX_BYTES) {
    return {
      ok: false,
      mensaje: `«${nombre}» pesa ${formatearTamano(candidato.bytes)} y el máximo es 5 MB. Recórtela o reduzca su tamaño y vuelva a añadirla.`,
    };
  }
  return { ok: true, tipo };
}

/** Las capturas pegadas llegan como «image.png»: se les da un nombre que se pueda distinguir. */
export function nombreVisible(nombre: string, tipo: TipoPantallazo, orden: number): string {
  if (nombre && !/^image\.(png|jpe?g)$/i.test(nombre)) return nombre;
  return `captura-pegada-${orden}${tipo === "image/png" ? ".png" : ".jpg"}`;
}

type ConRetirada = { retiradoEn: string | null };

/** Los que se sirven: los retirados no cuentan ni para el límite ni para «n de 10». */
export const disponibles = <T extends ConRetirada>(lista: readonly T[]): T[] =>
  lista.filter((p) => !estaRetirado(p));

/**
 * A qué pantallazo se pasa desde `id` con Siguiente (1) o Anterior (-1): se saltan los retirados y se da la
 * vuelta. `null` si no hay otro que ver.
 */
export function vecino<T extends ConRetirada & { id: number }>(
  lista: readonly T[],
  id: number,
  paso: 1 | -1,
): T | null {
  const i = lista.findIndex((p) => p.id === id);
  for (let k = 1; k < lista.length; k++) {
    const candidato = lista[(((i + paso * k) % lista.length) + lista.length) % lista.length];
    if (candidato && !estaRetirado(candidato)) return candidato;
  }
  return null;
}

/** El pie de un pantallazo retirado: conserva su número en la lista y dice cuándo se retiró. */
export const pieRetirado = (numero: number, retiradoEn: string): string =>
  `Pantallazo ${numero} · ${fechaCorta(retiradoEn)}`;
