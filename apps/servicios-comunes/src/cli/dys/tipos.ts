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

/** El `Path` del usuario tal como está en el registro: su texto sin expandir y su tipo, que hay que conservar. */
export type PathUsuario = { valor: string; tipo: "String" | "ExpandString" };

/**
 * Dónde se instala `dys` y el `Path` de usuario. Solo existe en Windows; las pruebas lo ejecutan en cualquier
 * sistema con una carpeta temporal y un Path en memoria. Una implementación que falla lanza `ErrorInstalador`.
 */
export type Instalador = {
  /** La carpeta de instalación: `%LOCALAPPDATA%\Programs\dys`. */
  carpeta: string;
  /** `undefined` si el usuario no tiene ningún valor `Path`. */
  leerPath(): Promise<PathUsuario | undefined>;
  escribirPath(path: PathUsuario): Promise<void>;
};

/** Lo que devuelve cada orden de `dys`: los datos (para `--json`), el texto, la orden siguiente y los avisos. */
export type Resultado = { datos: unknown; texto: string[]; siguiente: string[]; avisos: string[] };

/** Datos de una PR leídos de GitHub (el título es texto externo no fiable). */
export type PrGitHub = {
  numero: number;
  estado: string;
  commit: string | null;
  fechaUnion: string | null;
  titulo: string;
};

/** Consulta externa de git/GitHub para `dys sincronizar`, inyectable en pruebas. */
export type SincronizadorGit = {
  leerPr: (repositorio: string, numero: number) => Promise<PrGitHub | null>;
  contieneCommit: (commitPr: string, commitDesplegado: string) => Promise<boolean | null>;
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
  /** `undefined` fuera de Windows: `dys` solo se instala allí. */
  instalador: Instalador | undefined;
  /** El fichero `.cjs` que se está ejecutando. */
  programa: string;
  /** Consulta de PR y commits locales para `dys sincronizar`. */
  sincronizador?: SincronizadorGit;
};
