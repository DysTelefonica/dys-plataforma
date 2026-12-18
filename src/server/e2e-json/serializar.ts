/**
 * Serialización del JSON canónico E2E, idéntica a la del legacy.
 *
 * Reproduce `JsonConverter.ConvertToJson` (00_EXPEDIENTES, src/modules/JsonConverter.bas:201-458 y
 * `json_Encode` :680-739) tal como lo usa `ExpedienteJsonExporter.GenerateE2ECanonicalJsonForCsv`
 * (src/modules/ExpedienteJsonExporter.bas:574-645) con el formato `JsonE2EResponsablesComoLista`
 * apagado (= main; L12 de odd/tasks/e2e-exportador.md). Solo se construye el formato apagado.
 *
 * Estas funciones son puras: no leen la BD ni el reloj.
 */

/** Lo que cabe en un `Scripting.Dictionary`/`Collection` del legacy: el orden de claves es el de inserción. */
export type ValorJsonE2E =
  | null
  | string
  | number
  | ValorJsonE2E[]
  | { [clave: string]: ValorJsonE2E };

/** Un elemento de `data[]`: el diccionario de `BuildE2ECanonicalRowDict` (ExpedienteJsonExporter.bas:410-478). */
export type MiembroE2E = { [clave: string]: ValorJsonE2E };

/**
 * Los datos de `meta` que no salen de la BD (ExpedienteJsonExporter.bas:556-571).
 *
 * En producción la web pasará: `generadoEn` = el instante de la llamada; `usuario` = el usuario de la
 * sesión (el legacy escribe el `USERNAME` de Windows del puesto; es volátil y queda fuera del hash);
 * `ordinal` = el OrdinalE2E que se va a encolar (el legacy lo usa como `IDExportacion` e `IDBatch`).
 */
export type MetaE2E = { generadoEn: Date; usuario: string; ordinal: number };

const MADRID = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/**
 * `Format$(Now, "yyyy-mm-dd\Thh:nn:ss") & ".000Z"` (ExpedienteJsonExporter.bas:560): la hora local del
 * puesto (Madrid) escrita con sufijo `Z`, aunque no sea UTC.
 */
function generatedAt(instante: Date): string {
  const p = Object.fromEntries(MADRID.formatToParts(instante).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.000Z`;
}

/** `GetE2EBatchMetadataDictionary` (ExpedienteJsonExporter.bas:562-571). */
function meta(total: number, m: MetaE2E): MiembroE2E {
  return {
    apiVersion: "1.0",
    generatedAt: generatedAt(m.generadoEn),
    generator: "ExportadorJSON v1.0",
    user: m.usuario,
    totalExpedientes: total,
    IDExportacion: m.ordinal,
    IDBatch: m.ordinal,
  };
}

/**
 * `CStr` de un Double de VBA, con el punto decimal (`Replace(JsonValue, ",", ".")`, JsonConverter.bas:449):
 * 15 cifras significativas como máximo. VBA pasa a notación científica fuera de [1E-3, 1E15); ese
 * formato no está contrastado con el legacy, así que se rechaza en lugar de arriesgar una divergencia.
 */
function numero(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`E2E: número no finito: ${n}`);
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-3) {
    throw new Error(`E2E: ${n} se escribiría en notación científica y no está contrastada`);
  }
  return String(Number(n.toPrecision(15)));
}

/**
 * `json_Encode` (JsonConverter.bas:680-739): escapa `"`, `\`, \b, \f, \n, \r, \t y el resto de
 * controles como `\uXXXX` en mayúsculas. No escapa `/` (EscapeSolidus apagado) ni lo no ASCII.
 */
const ESCAPES: Record<string, string> = {
  '"': '\\"',
  "\\": "\\\\",
  "\b": "\\b",
  "\f": "\\f",
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
};
const escapar = (s: string): string =>
  s.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: son justo los caracteres a escapar
    /["\\\u0000-\u001f]/g,
    (c) => ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
  );

/**
 * `json_StringIsLargeNumber` (JsonConverter.bas:754-780): un texto de 16 a 100 caracteres formado solo
 * por `.`, dígitos, `E` o `e` se escribe sin comillas, como número.
 */
const esNumeroGrande = (s: string): boolean =>
  s.length >= 16 && s.length <= 100 && /^[0-9.Ee]+$/.test(s);

function texto(s: string): string {
  return esNumeroGrande(s) ? s : `"${escapar(s)}"`;
}

const CRLF = "\r\n";

/**
 * `ConvertToJson(valor, "  ")` con `sangria` (1 espacio por nivel: `String$(n, "  ")` solo repite el
 * primer carácter y los finales de línea son `vbNewLine`), o sin ella. Las claves no se escapan.
 */
function convertir(v: ValorJsonE2E, sangria: boolean, nivel: number): string {
  if (v === null) return "null";
  if (typeof v === "string") return texto(v);
  if (typeof v === "number") return numero(v);

  const esArray = Array.isArray(v);
  const abre = esArray ? "[" : "{";
  const cierra = esArray ? "]" : "}";
  const items = esArray
    ? v.map((x) => convertir(x, sangria, nivel + 1))
    : Object.entries(v).map(
        ([k, x]) => `"${k}":${sangria ? " " : ""}${convertir(x, sangria, nivel + 1)}`,
      );
  if (!sangria) return abre + items.join(",") + cierra;

  const dentro = " ".repeat(nivel + 1);
  // Como el legacy: una colección o diccionario vacío también lleva el salto de línea antes de cerrar.
  return `${abre}${items.map((x) => CRLF + dentro + x).join(",")}${CRLF}${" ".repeat(nivel)}${cierra}`;
}

/** El valor guardado en `TbE2ECola.JSONGenerado` (`GenerateE2ECanonicalJsonForCsv`, :574-645). */
export function serializarJsonE2E(miembros: MiembroE2E[], m: MetaE2E): string {
  return convertir({ meta: meta(miembros.length, m), data: miembros }, true, 0);
}

/** Texto compacto (sin sangría) de un valor: la forma que se hashea. */
export const serializarCompacto = (v: ValorJsonE2E): string => convertir(v, false, 0);
