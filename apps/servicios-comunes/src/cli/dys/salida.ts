import { acortar, dato } from "../texto.js";

/*
 * Cómo se enseña lo que viene de fuera. Todo texto de fuera (títulos, comentarios, nombres, la respuesta de un
 * servidor) sale como dato: una línea, sin secuencias de terminal ni caracteres de control, entre « y », y nunca
 * dentro de una orden propuesta. La salida es genérica: no sabe de ninguna aplicación.
 */

const ANSI =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: justo lo que se quita
  /\u001b\[[0-?]*[ -/]*[@-~]|\u009b[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;

export const sinAnsi = (texto: string): string => texto.replace(ANSI, "");

/** Un texto de fuera como una sola línea limpia y acotada. */
export const linea = (texto: string, max = 120): string => acortar(sinAnsi(texto), max);

/** Un texto de fuera como dato: entre « y ». */
export const externo = (texto: string, max = 120): string => dato(linea(texto, max));

export const MAX_ELEMENTOS = 20;
export const MAX_CAMPOS = 30;
const CAMPOS_POR_LINEA = 4;

function escalar(v: unknown): string | undefined {
  if (typeof v === "string") return externo(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v === null) return "(vacío)";
  return undefined;
}

function resumen(v: unknown): string {
  if (Array.isArray(v)) return v.length === 1 ? "1 elemento" : `${v.length} elementos`;
  if (typeof v === "object" && v !== null) {
    const n = Object.keys(v).length;
    return n === 1 ? "1 campo" : `${n} campos`;
  }
  return "";
}

function lineaDe(elemento: unknown): string {
  if (typeof elemento === "object" && elemento !== null && !Array.isArray(elemento)) {
    // Textos y números primero: un «cierto» o un vacío no dice qué es cada elemento (el objeto entero los enseña).
    const campos = Object.entries(elemento).flatMap(([k, v]) => {
      const s = escalar(v);
      return s === undefined
        ? []
        : [
            {
              texto: `${linea(k, 40)}: ${s}`,
              claro: typeof v === "string" || typeof v === "number",
            },
          ];
    });
    const claros = campos.filter((c) => c.claro);
    const partes = (claros.length > 0 ? claros : campos).map((c) => c.texto);
    return partes.length > 0 ? partes.slice(0, CAMPOS_POR_LINEA).join(" · ") : resumen(elemento);
  }
  return escalar(elemento) ?? resumen(elemento);
}

/** Lo que dice una respuesta, corto: un campo por línea, o una línea por elemento; lo anidado, resumido. */
export function presentar(datos: unknown, todo: boolean): string[] {
  if (Array.isArray(datos)) {
    if (datos.length === 0) return ["No hay ningún elemento."];
    const vistos = todo ? datos : datos.slice(0, MAX_ELEMENTOS);
    const lineas = [`${resumen(datos)}:`, ...vistos.map((e) => `- ${lineaDe(e)}`)];
    if (vistos.length < datos.length)
      lineas.push(
        `Faltan ${datos.length - vistos.length} por ver: añada --todo para verlos todos.`,
      );
    return lineas;
  }
  if (typeof datos === "object" && datos !== null) {
    const campos = Object.entries(datos);
    if (campos.length === 0) return ["No hay ningún campo."];
    const vistos = todo ? campos : campos.slice(0, MAX_CAMPOS);
    const lineas = vistos.map(([k, v]) => `${linea(k, 40)}: ${escalar(v) ?? resumen(v)}`);
    if (vistos.length < campos.length)
      lineas.push(`Faltan ${campos.length - vistos.length} campos por ver: añada --todo.`);
    if (vistos.some(([, v]) => typeof v === "object" && v !== null && Object.keys(v).length > 0))
      lineas.push("Lo que sale como «elementos» o «campos» se ve entero con --json.");
    return lineas;
  }
  return [escalar(datos) ?? "(sin contenido)"];
}

export const plural = (n: number, uno: string, varios: string): string =>
  `${n} ${n === 1 ? uno : varios}`;
