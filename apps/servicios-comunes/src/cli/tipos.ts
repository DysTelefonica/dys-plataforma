import type { Alcance } from "../shared/maquinas.js";

/*
 * La forma de los datos con los que se define cada orden. De ellos salen el análisis de argumentos, la ayuda y
 * la guía: ninguna de las tres tiene su propia copia de lo que una orden acepta.
 */

export type TipoArg =
  | "texto"
  | "entero"
  | "fecha"
  /** `DES-0012`, `des-12` o `12`. */
  | "tarea"
  /** La clave de la columna o su etiqueta. */
  | "columna"
  | "ruta"
  | "bandera";

export type Arg = {
  /** Sin guiones y sin acentos: `aplicacion` es `--aplicacion`. */
  nombre: string;
  tipo: TipoArg;
  ayuda: string;
  /** Valor de ejemplo, el que sale en la ayuda. */
  ejemplo?: string;
  obligatorio?: boolean;
  /** Forma que debe tener el texto (claves de aplicación, repositorios): se avisa antes de llamar al servidor. */
  formato?: { patron: RegExp; mensaje: string };
  /** Se puede repetir, y cada valor admite varios separados por comas. */
  repetible?: boolean;
  /** Otros nombres que se aceptan sin quejarse. */
  alias?: string[];
};

/** Un ejemplo que se ejecuta de verdad en las pruebas; lo que escribe se graba en `salidas.json`. */
export type Ejemplo = { orden: string };

export type GrupoOrden = "consultar" | "escribir" | "informar" | "ayuda";

export type Orden = {
  nombre: string;
  grupo: GrupoOrden;
  /** Una línea: qué hace. */
  resumen: string;
  /** Cuándo usarla, en una frase. */
  cuando: string;
  /** Alcance del cliente que necesita; `null` si no necesita ninguno. */
  alcance: Alcance | null;
  /** Si cambia algo en el servidor: admite `--simular`. */
  escribe: boolean;
  posicionales: Arg[];
  opciones: Arg[];
  ejemplos: Ejemplo[];
  errores: { cuando: string; solucion: string }[];
  /** Otras palabras que alguien podría escribir; se proponen, nunca se ejecutan. */
  sinonimos: string[];
  /** Rutas de la API que esta orden cubre (`POST /api/tareas`). La prueba de cobertura las lee. */
  rutas: string[];
  /** Cosas que la gente espera de esta orden y que no existen. */
  noHace?: string[];
};
