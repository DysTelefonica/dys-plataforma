import type { Fetch } from "../cliente.js";

/*
 * `dys`: un solo programa para todas las aplicaciones. Todo lo que necesita del exterior llega en `EntornoDys`, así
 * las pruebas lo ejecutan dentro del mismo proceso y `main.ts` es lo único que toca el sistema.
 */

export const VERSION_DYS = "0.1.0";

/** Lo que `entrar` guarda: la dirección de la Lanzadera (el nombre de usuario de la credencial) y el token. */
export type Credencial = { direccion: string; token: string };

/** Dónde vive el token. Una implementación que falla lanza `ErrorAlmacen`; nunca se guarda en un fichero. */
export type Almacen = {
  leer(): Promise<Credencial | undefined>;
  guardar(credencial: Credencial): Promise<void>;
  /** `true` si había algo que quitar. */
  quitar(): Promise<boolean>;
};

export type EntornoDys = {
  fetch: Fetch;
  /** Salida estándar. */
  out(texto: string): void;
  /** Error estándar. */
  err(texto: string): void;
  ahora(): Date;
  almacen: Almacen;
  /** Solo si la entrada y la salida son una terminal de verdad: el único caso en que se puede pedir el token. */
  terminal: boolean;
  /** Pide el token sin enseñarlo. Solo se llama si `terminal`. */
  pedirToken(): Promise<string>;
};
