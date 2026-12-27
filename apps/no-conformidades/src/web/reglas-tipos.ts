import { textoEscrito } from "../shared/texto";
import { tipoSchema } from "../shared/tipos-proyecto";
import { ErrorApi } from "./api";
import { conflictoDe } from "./edicion-ficha";
import type { LoHecho } from "./Hecho";

/* Las reglas de la pantalla de los tipos, sin nada de React. */

export const enCuantas = (usos: number): string =>
  usos === 0 ? "Ninguna" : usos === 1 ? "1 no conformidad" : `${usos} no conformidades`;

/** Del Access puede haber alguno guardado sin nombre. */
export const llamado = (nombre: string): string => nombre || "Sin nombre";

/** Lo que les pasa a las que lo usan al cambiarle el nombre. */
export function efectoDelCambio(usos: number): string | undefined {
  if (usos === 0) return undefined;
  return usos === 1
    ? "La no conformidad que lo usa pasará a tener el nombre nuevo."
    : `Las ${usos} no conformidades que lo usan pasarán a tener el nombre nuevo.`;
}

/** El nombre que se envía o por qué no vale. `base`, el que tiene, si ya existe; que se repita lo dice el servidor. */
export function leerNombre(
  escrito: string,
  base?: string,
): { nombre: string; error?: never } | { nombre?: never; error: string } {
  const { data, error } = tipoSchema.safeParse({ nombre: escrito });
  if (!data) return { error: error.issues[0]?.message ?? "" };
  return base !== undefined && data.nombre === textoEscrito.parse(base)
    ? { error: "No hay cambios que guardar" }
    : data;
}

/** Lo ha eliminado otra persona mientras se le cambiaba el nombre: lo escrito no se pierde. */
export const yaNoEsta = (escrito: string): LoHecho => ({
  tono: "amb",
  hecho: "No se ha grabado: este tipo ya no está.",
  ademas: `Lo ha eliminado otra persona. Había escrito «${escrito}»: si hace falta, añádalo de nuevo.`,
});

/** Por qué no se ha eliminado. */
export function noEliminado(error: unknown, hoy?: string): LoHecho {
  const conflicto = conflictoDe(error, hoy);
  if (conflicto) {
    return {
      tono: "amb",
      hecho: conflicto.frase.replace("No se ha grabado", "No se ha eliminado"),
      ademas: `Ahora se llama «${conflicto.ahora.nombre}». Si todavía quiere eliminarlo, pulse otra vez «Eliminar».`,
    };
  }
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 404) {
    return {
      tono: "amb",
      hecho: "Este tipo ya no está.",
      ademas: "Lo ha eliminado otra persona.",
    };
  }
  return texto
    ? { tono: "amb", hecho: "No se ha eliminado.", ademas: texto }
    : { tono: "red", hecho: "No se ha podido eliminar. Vuelva a intentarlo." };
}
