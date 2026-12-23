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
 * Texto de un Double de VBA con el punto decimal (`Replace(JsonValue, ",", ".")`,
 * JsonConverter.bas:447-449; `VarBstrFromR8` de OLE). Regla, contrastada con la referencia `ext1`
 * (odd/contraste-paridad-42.md, L22 de odd/tasks/e2e-exportador.md):
 * - hasta 15 cifras significativas, redondeadas; la mantisa sin ceros finales;
 * - con e = exponente decimal del valor ya redondeado: plano si -15 <= e < 15
 *   (`999999999999999`, `0.0001`, `0.000000000000001`); científico si e >= 15 (`1E+15`, `1.5E+20`)
 *   o e <= -20 (`1E-20`, `1.5E-30`);
 * - científico: mantisa (`d` o `d.ddd`), `E`, signo `+`/`-` y exponente sin relleno de ceros;
 * - e entre -19 y -16 (valores en (1E-20, 1E-15)) la referencia no los cubre: se rechazan.
 * El redondeo a 15 cifras de valores como 0.1+0.2 o 1/3 y de los científicos con más de 3 cifras
 * (1234567890123456 -> 1.23456789012346E+15) sigue la regla de OLE, pero la referencia no los incluye.
 */
function numero(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`E2E: número no finito: ${n}`);
  if (n === 0) return "0";
  const [mantisa = "", exp = "0"] = Math.abs(n).toExponential(14).split("e");
  const digitos = mantisa.replace(".", "").replace(/0+$/, "");
  const e = Number(exp);
  const signo = n < 0 ? "-" : "";

  if (e >= 15 || e <= -20) {
    const m = digitos.length > 1 ? `${digitos[0]}.${digitos.slice(1)}` : digitos;
    return `${signo}${m}E${e < 0 ? "-" : "+"}${Math.abs(e)}`;
  }
  if (e < -15) {
    throw new Error(
      `E2E: ${n} está entre 1E-20 y 1E-15, que la referencia del legacy no contrasta`,
    );
  }
  if (e < 0) return `${signo}0.${"0".repeat(-e - 1)}${digitos}`;
  if (digitos.length <= e + 1) return `${signo}${digitos.padEnd(e + 1, "0")}`;
  return `${signo}${digitos.slice(0, e + 1)}.${digitos.slice(e + 1)}`;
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
