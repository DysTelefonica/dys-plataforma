/** Información del último despliegue de la aplicación actual, leída de su `/api/healthz`. */
export type InfoDespliegue = {
  /** Marca ISO 8601 en UTC tal como la devuelve el servidor. */
  iso: string;
  /** Formato breve en hora de Madrid: `dd/mm HH:mm`. */
  corto: string;
  /** Texto completo para `title` o pie del selector en móvil. */
  detalle: string;
  /** Commit corto (7 caracteres) si el servidor declara uno distinto de `dev`. */
  commit: string | null;
};

const LIMITE_MS = 3_000;
const ES_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const SIN_COMMIT = new Set(["", "dev", "uat", "test", "recorrido"]);

const esObjeto = (dato: unknown): dato is Record<string, unknown> =>
  typeof dato === "object" && dato !== null && !Array.isArray(dato);

/**
 * Construye la ruta relativa al `healthz` de la aplicación actual a partir de `BASE_URL` de Vite
 * (`/` en Lanzadera, `/expedientes/` en Expedientes, `/nc/` en No Conformidades, `/desarrollo/` en Desarrollo).
 */
export function urlSalud(base?: string): string {
  const cruda = base ?? (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const limpia = cruda.endsWith("/") ? cruda : `${cruda}/`;
  return `${limpia}api/healthz`;
}

/** Formatea una marca ISO de despliegue en hora de `Europe/Madrid`. `null` si falta o no es una fecha válida. */
export function formatearDespliegue(iso: unknown, commit?: unknown): InfoDespliegue | null {
  if (typeof iso !== "string") return null;
  const texto = iso.trim();
  if (!ES_ISO.test(texto)) return null;
  const ms = Date.parse(texto);
  if (!Number.isFinite(ms)) return null;
  const fecha = new Date(ms);

  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(fecha)
      .map((p) => [p.type, p.value]),
  );

  const corto = `${partes.day}/${partes.month} ${partes.hour}:${partes.minute}`;
  const commitTexto = typeof commit === "string" ? commit.trim() : "";
  const commitCorto = SIN_COMMIT.has(commitTexto) ? null : commitTexto.slice(0, 7);
  const detalleBase = `Último despliegue: ${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
  const detalle = commitCorto ? `${detalleBase} · ${commitCorto}` : detalleBase;

  return { iso: texto, corto, detalle, commit: commitCorto };
}

/**
 * Consulta el `/api/healthz` de la aplicación actual para mostrar la fecha y hora del último despliegue.
 * Nunca falla ni escribe en consola: devuelve `null` si no contesta o no trae una fecha válida.
 */
export async function consultarDespliegue(
  url: string = urlSalud(),
  limite: number = LIMITE_MS,
): Promise<InfoDespliegue | null> {
  try {
    const res = await fetch(url, {
      credentials: "same-origin",
      redirect: "error",
      headers: { "x-peticion-de-fondo": "1" },
      signal: AbortSignal.timeout(limite),
    });
    if (!res.ok) return null;
    const cuerpo: unknown = await res.json();
    if (!esObjeto(cuerpo)) return null;
    return formatearDespliegue(cuerpo.despliegue, cuerpo.commit);
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<InfoDespliegue | null>>();

/** Consulta compartida por ruta para que Cabecera y SelectorAplicaciones no repitan peticiones. */
export function consultarDespliegueCompartido(
  url: string = urlSalud(),
): Promise<InfoDespliegue | null> {
  const existente = cache.get(url);
  if (existente) return existente;
  const promesa = consultarDespliegue(url);
  cache.set(url, promesa);
  return promesa;
}

/** Solo para pruebas. */
export function limpiarCacheDespliegue(): void {
  cache.clear();
}
