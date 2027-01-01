import type { Readable } from "node:stream";

/**
 * PUERTO de almacenamiento de los anexos (L2 de `odd/tasks/anexos.md`): guardar (o recibir y después confirmar o
 * descartar), leer en flujo, borrar y preguntar si existe, siempre por una CLAVE derivada (en expedientes, `ANEXOS/<id con 5 cifras>/<nombre>`,
 * véase `claveAnexo` en `src/shared/anexos.ts` de la aplicación). Hoy hay un adaptador de carpeta (`fs.ts`); si algún día se pide
 * otro almacén (objetos), lo que cambia es el adaptador, no quien lo usa. Lo que cualquier adaptador debe
 * cumplir lo fija `src/contrato.ts` (exportado como `@dys/almacen-ficheros/contrato`).
 *
 * El puerto no valida nombres ni extensiones (eso es de `motivoNombreAnexoNoValido`) ni toca la base de datos;
 * solo rechaza una clave que no sea una ruta relativa simple.
 */

/** Por qué falló una operación, para el registro y las respuestas (sin contenido ni rutas del servidor). */
export type CausaAlmacenAnexos =
  | "no-existe"
  | "ya-existe"
  | "clave-invalida"
  | "raiz-inexistente"
  | "demasiado-grande"
  /** No llegó ningún dato en el plazo pedido (`sinDatosMs`): quien enviaba se ha parado. */
  | "sin-datos"
  /** No se ha podido saber si está o qué tamaño tiene: no es lo mismo que «no-existe». */
  | "error-lectura"
  | "error-escritura";

export class ErrorAlmacenAnexos extends Error {
  constructor(
    readonly causa: CausaAlmacenAnexos,
    mensaje: string,
    opciones?: ErrorOptions,
  ) {
    super(mensaje, opciones);
    this.name = "ErrorAlmacenAnexos";
  }
}

export type OpcionesGuardar = {
  /** Si la clave ya existe: `false` (por defecto) falla con «ya-existe»; `true` la sustituye entera o nada. */
  sobrescribir?: boolean;
  /** Tamaño máximo en bytes: al pasarlo falla con «demasiado-grande» y no queda nada con esa clave. */
  maxBytes?: number;
  /**
   * Plazo sin que llegue ningún dato: pasado, falla con «sin-datos» y no queda nada. Cuenta desde el último trozo
   * recibido, no desde el principio, así que una línea lenta pero continua no se corta. Sin él, espera sin límite.
   */
  sinDatosMs?: number;
};

/**
 * Un contenido ya recibido por entero, aún sin publicar bajo su clave. Mientras no se confirma, nadie lo ve y lo
 * que hubiera bajo la clave sigue igual.
 */
export interface RecepcionAlmacenAnexos {
  /** Los bytes recibidos. */
  readonly bytes: number;
  /**
   * Lo pone bajo su clave de golpe: sin `sobrescribir`, vuelve a comprobar que siga libre y, si no, falla con
   * «ya-existe». Si falla, no queda nada recibido y lo que hubiera sigue igual.
   */
  confirmar(): Promise<void>;
  /** Tira lo recibido si no se ha confirmado. No falla, se puede repetir y no toca lo ya confirmado. */
  descartar(): Promise<void>;
}

export interface PuertoAlmacenAnexos {
  /**
   * Guarda el flujo bajo la clave. El contenido nunca es visible a medias: o aparece entero o no aparece, y al
   * sobrescribir, ante un fallo queda el contenido anterior. Devuelve los bytes guardados. Un nombre que Windows
   * reserva (CON, NUL, COM1…) se rechaza con «clave-invalida»; leer, borrar y preguntar no lo rechazan.
   */
  guardar(
    clave: string,
    contenido: Readable,
    opciones?: OpcionesGuardar,
  ): Promise<{ bytes: number }>;
  /**
   * Recibe el flujo entero (con las mismas opciones y errores que `guardar`) sin publicarlo todavía: quien llama lo
   * confirma o lo descarta después. `guardar` es `recibir` y `confirmar`. Si falla, no queda nada recibido.
   */
  recibir(
    clave: string,
    contenido: Readable,
    opciones?: OpcionesGuardar,
  ): Promise<RecepcionAlmacenAnexos>;
  /** El contenido en flujo, ya empezado a leer, y su tamaño; «no-existe» si no hay nada con esa clave. */
  leer(clave: string): Promise<{ flujo: Readable; bytes: number }>;
  /** Quita lo que haya con esa clave; si no hay nada, termina bien. */
  borrar(clave: string): Promise<void>;
  existe(clave: string): Promise<boolean>;
}

const esDeControl = (c: string) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f;

/**
 * Si el texto lleva un carácter prohibido en Windows (`\ / : * ? " < > |`) o de control. Es la misma regla que
 * `llevaCaracteresProhibidos` de `src/shared/anexos.ts` de expedientes: el paquete no puede importar de la
 * aplicación, y esa copia también la usa el navegador (que no debe cargar este paquete).
 */
const llevaCaracteresProhibidos = (texto: string): boolean =>
  [...texto].some((c) => esDeControl(c) || '\\/:*?"<>|'.includes(c));

/**
 * Los tramos de una clave `a/b/c`: ruta relativa, sin tramos vacíos, `.` ni `..`, ni caracteres prohibidos en
 * Windows, ni acabados en punto o espacio, que Windows quita: `a.pdf.` sería el mismo fichero que `a.pdf`. Lanza «clave-invalida» si no lo es.
 */
export function tramosDeClave(clave: string): string[] {
  const tramos = typeof clave === "string" ? clave.split("/") : [];
  const valida =
    tramos.length >= 1 &&
    tramos.every(
      (t) => t !== "" && !/[. ]$/.test(t) && t.length <= 255 && !llevaCaracteresProhibidos(t),
    );
  if (!valida) throw new ErrorAlmacenAnexos("clave-invalida", "La clave del anexo no es válida.");
  return tramos;
}
