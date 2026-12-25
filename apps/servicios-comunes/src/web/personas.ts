import { NOMBRE_PERSONA_MAX, PERSONAS_MAX, sinInvisibles } from "../shared/tablero";
import { sinAcentos } from "./busqueda";

/** Mismo criterio que el servidor: no se repite un nombre aunque cambien las mayúsculas. */
const clave = (nombre: string) => nombre.toLocaleLowerCase("es");

export type ResultadoAnadir = { lista: string[]; errores: string[] };

/**
 * Añade los nombres que haya en `entrada` (varios si van separados por comas). Cada nombre se
 * limpia de espacios; los vacíos se ignoran. Un nombre repetido, demasiado largo o que pasaría
 * del máximo no se añade y se explica; el resto sí.
 */
export function anadirNombres(
  actual: readonly string[],
  entrada: string,
  max: number = PERSONAS_MAX,
): ResultadoAnadir {
  const lista = [...actual];
  const errores: string[] = [];
  for (const crudo of entrada.split(",")) {
    const nombre = crudo.trim().replace(/\s+/g, " ");
    if (!nombre) continue;
    if (lista.some((n) => clave(n) === clave(nombre))) {
      errores.push(`«${nombre}» ya está en la lista.`);
    } else if (nombre.length > NOMBRE_PERSONA_MAX) {
      errores.push(`Un nombre admite como máximo ${NOMBRE_PERSONA_MAX} caracteres.`);
    } else if (!sinInvisibles(nombre)) {
      errores.push("Un nombre lleva un carácter invisible que no se puede guardar.");
    } else if (lista.length >= max) {
      errores.push(`Como máximo ${max} nombres: «${nombre}» no se ha añadido.`);
    } else {
      lista.push(nombre);
    }
  }
  return { lista, errores };
}

export const quitarNombre = (lista: readonly string[], nombre: string): string[] =>
  lista.filter((n) => n !== nombre);

type ConPersonas = { solicitantes: readonly string[]; resolutores: readonly string[] };

/**
 * Nombres ya usados en las tareas cargadas, para no escribir el mismo de varias formas. Primero
 * los más usados; se omiten los ya elegidos y los que no contienen lo escrito (sin acentos).
 */
export function sugerencias(
  tareas: readonly ConPersonas[],
  escrito: string,
  elegidos: readonly string[],
  limite = 8,
): string[] {
  const cuenta = new Map<string, { nombre: string; usos: number }>();
  for (const t of tareas) {
    for (const nombre of [...t.solicitantes, ...t.resolutores]) {
      const k = clave(nombre);
      const previo = cuenta.get(k);
      if (previo) previo.usos++;
      else cuenta.set(k, { nombre, usos: 1 });
    }
  }
  const ya = new Set(elegidos.map(clave));
  const buscado = sinAcentos(escrito.trim());
  return [...cuenta.values()]
    .filter((c) => !ya.has(clave(c.nombre)) && sinAcentos(c.nombre).includes(buscado))
    .sort((a, b) => b.usos - a.usos || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, limite)
    .map((c) => c.nombre);
}

/** Para una tarjeta: los primeros nombres y cuántos quedan («+n»). */
export function resumirPersonas(
  nombres: readonly string[],
  visibles = 2,
): { primeros: string[]; resto: number } {
  return { primeros: nombres.slice(0, visibles), resto: Math.max(0, nombres.length - visibles) };
}

/** `autor` solo se dice («Dada de alta por») cuando no es uno de los solicitantes. */
export function altaPor(autor: string, solicitantes: readonly string[]): string | null {
  return solicitantes.some((s) => clave(s) === clave(autor)) ? null : autor;
}

export const mismasPersonas = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((n, i) => n === b[i]);

export type Personas = { solicitantes: string[]; resolutores: string[] };

/** Cuerpo de `PUT /personas`: solo las listas que han cambiado (la que no viene no se toca). */
export function cambiosPersonas(antes: Personas, despues: Personas) {
  return {
    ...(!mismasPersonas(antes.solicitantes, despues.solicitantes) && {
      solicitantes: despues.solicitantes,
    }),
    ...(!mismasPersonas(antes.resolutores, despues.resolutores) && {
      resolutores: despues.resolutores,
    }),
  };
}
