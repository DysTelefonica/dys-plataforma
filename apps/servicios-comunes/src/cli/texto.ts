import { COLUMNAS, type Columna, ETIQUETA_COLUMNA } from "../shared/tablero.js";

/** Minúsculas, sin acentos y con los espacios normalizados: para comparar lo que escribe una persona. */
export const normalizar = (texto: string): string =>
  texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

/** Distancia de edición (Levenshtein). */
export function distancia(a: string, b: string): number {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0] as number;
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const arriba = fila[j] as number;
      fila[j] = Math.min(
        arriba + 1,
        (fila[j - 1] as number) + 1,
        anterior + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      anterior = arriba;
    }
  }
  return fila[b.length] as number;
}

/** Los candidatos más parecidos a lo escrito (hasta 3), de más a menos; vacío si ninguno se parece. */
export function parecidos(buscado: string, candidatos: readonly string[]): string[] {
  const b = normalizar(buscado);
  if (!b) return [];
  const limite = Math.max(2, Math.floor(b.length / 3));
  return candidatos
    .map((c) => {
      const n = normalizar(c);
      const empieza = n.startsWith(b) || b.startsWith(n);
      return { c, d: empieza ? 0 : distancia(b, n) };
    })
    .filter((x) => x.d <= limite)
    .sort((x, y) => x.d - y.d)
    .slice(0, 3)
    .map((x) => x.c);
}

/** `DES-0012`, `des-12`, `DES12`, `#12` y `12` son la tarea 12. */
export function leerTarea(texto: string): number | undefined {
  const m = /^(?:des[-_ ]?)?#?0*(\d{1,9})$/i.exec(texto.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  return n >= 1 ? n : undefined;
}

const sinPlural = (t: string) => t.replace(/s$/, "");

/** La columna por su clave o por su etiqueta, sin importar mayúsculas, acentos ni plural. */
export function leerColumna(texto: string): Columna | undefined {
  const n = sinPlural(normalizar(texto));
  return COLUMNAS.find(
    (c) => sinPlural(normalizar(c)) === n || sinPlural(normalizar(ETIQUETA_COLUMNA[c])) === n,
  );
}

const esFechaReal = (iso: string): boolean => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/** `2027-01-15`, `15/01/2027` o `15-01-2027` es el 15 de enero de 2027; devuelve `AAAA-MM-DD`. */
export function leerFecha(texto: string): string | undefined {
  const t = texto.trim();
  let iso: string | undefined;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) iso = `${m[1]}-${(m[2] as string).padStart(2, "0")}-${(m[3] as string).padStart(2, "0")}`;
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  if (m) iso = `${m[3]}-${(m[2] as string).padStart(2, "0")}-${(m[1] as string).padStart(2, "0")}`;
  return iso && esFechaReal(iso) ? iso : undefined;
}

/**
 * Caracteres de control, separadores de línea, de dirección y de ancho cero: no se imprimen nunca. La unión de ancho
 * cero (U+200D) sí: compone emojis.
 */
const esInvisible = (c: number): boolean =>
  c <= 8 ||
  c === 11 ||
  c === 12 ||
  (c >= 14 && c <= 31) ||
  (c >= 127 && c <= 159) ||
  c === 0x2028 ||
  c === 0x2029 ||
  (c >= 0x202a && c <= 0x202e) ||
  (c >= 0x2066 && c <= 0x2069) ||
  c === 0x061c ||
  c === 0x180e ||
  c === 0x200b ||
  c === 0x200c ||
  c === 0x200e ||
  c === 0x200f ||
  (c >= 0x2060 && c <= 0x2064) ||
  c === 0xfeff;

/** Quita lo que un texto escrito por otra persona podría hacerle a una terminal (escapes, controles, direcciones). */
export const limpiar = (texto: string): string =>
  [...texto].filter((letra) => !esInvisible(letra.codePointAt(0) ?? 0)).join("");

/** Lo que se escribe en la consola, venga de donde venga: el retorno de carro taparía la línea ya escrita. */
export const imprimible = (texto: string): string => limpiar(texto).replaceAll("\r", "");

/** JSON para la consola: esos caracteres van escapados, así quien lo lee recibe el dato entero. */
export const jsonImprimible = (valor: unknown): string =>
  [...String(JSON.stringify(valor, null, 2))]
    .map((letra) => {
      const c = letra.codePointAt(0) ?? 0;
      return esInvisible(c) ? `\\u${c.toString(16).padStart(4, "0")}` : letra;
    })
    .join("");

/** Acorta un texto de una línea a `max` caracteres. */
export function acortar(texto: string, max: number): string {
  const una = limpiar(texto).replace(/\s+/g, " ").trim();
  const letras = [...una];
  return letras.length <= max ? una : `${letras.slice(0, max - 1).join("")}…`;
}

/** Entre comillas angulares, para que se vea que es un dato y no una instrucción. */
export const dato = (texto: string): string => `«${limpiar(texto).replace(/\s+/g, " ").trim()}»`;

export const AVISO_DATOS_INTERNOS =
  "Este fichero contiene datos internos de la empresa. No lo subas a un repositorio ni lo envíes fuera de la empresa.";
