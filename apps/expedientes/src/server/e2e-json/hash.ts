import { type MiembroE2E, serializarCompacto, type ValorJsonE2E } from "./serializar.js";

/**
 * Claves que no entran en el hash (`E2EHashService.IsExcludedHashKey`, 00_EXPEDIENTES
 * src/modules/E2EHashService.bas:142-148); se comparan sin distinguir mayúsculas.
 */
const CLAVES_EXCLUIDAS = new Set([
  "meta",
  "idexpediente",
  "idexpedientepadre",
  "ordinale2e",
  "hashactual",
  "hashultimaexportacion",
  "idexportacion",
  "batchid",
]);

/** `CloneObjectForHash`: copia sin las claves excluidas, en cualquier nivel. */
function sinClavesExcluidas(v: ValorJsonE2E): ValorJsonE2E {
  if (Array.isArray(v)) return v.map(sinClavesExcluidas);
  if (v !== null && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => !CLAVES_EXCLUIDAS.has(k.toLowerCase()))
        .map(([k, x]) => [k, sinClavesExcluidas(x)]),
    );
  }
  return v;
}

/**
 * El payload que se hashea: `data[]` sin las claves excluidas y sin sangría
 * (`GetCanonicalPayloadHashForJson`, E2EHashService.bas:17-52). El legacy lo obtiene releyendo el JSON
 * guardado; aquí se parte directamente de los miembros, que dan los mismos bytes.
 */
export const payloadCanonicoE2E = (miembros: MiembroE2E[]): string =>
  serializarCompacto(sinClavesExcluidas(miembros));

const MODULO = 1000000007;
const MULTIPLICADOR = 16777619;
const SEMILLA = 216613626;

/**
 * `E2EHashService.Fnv1a32Hex` (E2EHashService.bas:150-171). No es un FNV-1a real: por cada byte UTF-8
 * `h = ((h + b) * 16777619) mod 1000000007`, calculado en Double como el VBA. El producto pierde
 * precisión por encima de 2^53 y el resto (`%` de JavaScript es un fmod exacto) equivale al de VBA,
 * que lo calcula en precisión extendida; con aritmética entera exacta el resultado sería otro. Se
 * devuelve con 10 dígitos y ceros a la izquierda.
 */
export function hashE2E(payload: string): string {
  let h = SEMILLA;
  for (const b of Buffer.from(payload, "utf8")) h = ((h + b) * MULTIPLICADOR) % MODULO;
  return String(h).padStart(10, "0");
}
