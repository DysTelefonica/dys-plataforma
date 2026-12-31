import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type APIRequestContext,
  type Browser,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import ExcelJS from "exceljs";
import { PARTES } from "./partes";

export { expect };

export const EVIDENCIAS = join(import.meta.dirname, ".resultados", "evidencias");
mkdirSync(EVIDENCIAS, { recursive: true });

export const CUENTAS = {
  tecnico: "consulta01@ejemplo.invalid",
  tramitadora: "tramitadora01@ejemplo.invalid",
  tramitadora2: "tramitadora02@ejemplo.invalid",
  tramitadora3: "tramitadora03@ejemplo.invalid",
  tramitadora4: "tramitadora04@ejemplo.invalid",
  admin: "administradora01@ejemplo.invalid",
} as const;

const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);
const clientesEnvueltos = new WeakSet<APIRequestContext>();
const navegadoresEnvueltos = new WeakSet<Browser>();

function declaraOrigen(headers?: Record<string, string>): boolean {
  if (!headers) return false;
  return Object.keys(headers).some((clave) => {
    const k = clave.toLowerCase();
    return k === "sec-fetch-site" || k === "origin";
  });
}

function conMismoOrigen<T extends { headers?: Record<string, string> } | undefined>(options: T): T {
  if (declaraOrigen(options?.headers)) return options;
  return {
    ...options,
    headers: {
      ...options?.headers,
      "sec-fetch-site": "same-origin",
    },
  } as T;
}

/**
 * Playwright `request` / `page.request` no envían `Sec-Fetch-Site` ni `Origin` por defecto;
 * añadimos `sec-fetch-site: same-origin` en escrituras API salvo que la prueba ya declare origen.
 */
function envolverApi(api: APIRequestContext): APIRequestContext {
  if (clientesEnvueltos.has(api)) return api;
  clientesEnvueltos.add(api);
  for (const metodo of ["post", "put", "patch", "delete"] as const) {
    const original = api[metodo].bind(api);
    api[metodo] = ((url, options) =>
      original(url, conMismoOrigen(options))) as (typeof api)[typeof metodo];
  }
  const fetchOriginal = api.fetch.bind(api);
  api.fetch = ((urlOrRequest, options) => {
    const metodo = (
      options?.method ?? (typeof urlOrRequest === "string" ? "GET" : urlOrRequest.method())
    ).toUpperCase();
    return fetchOriginal(
      urlOrRequest,
      METODOS_SEGUROS.has(metodo) ? options : conMismoOrigen(options),
    );
  }) as typeof api.fetch;
  return api;
}

/** Como `test` de Playwright, con la dirección de la aplicación que levanta `global-setup.ts`. */
export const test = base.extend({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright exige el patrón de desestructuración
  baseURL: async ({}, use) => {
    await use(process.env.UAT_BASE_URL);
  },
  browser: [
    async ({ browser }, use) => {
      if (!navegadoresEnvueltos.has(browser)) {
        navegadoresEnvueltos.add(browser);
        const newContextOriginal = browser.newContext.bind(browser);
        browser.newContext = (async (...args) => {
          const contexto = await newContextOriginal(...args);
          envolverApi(contexto.request);
          return contexto;
        }) as typeof browser.newContext;
      }
      await use(browser);
    },
    { scope: "worker" },
  ],
  request: async ({ request }, use) => {
    await use(envolverApi(request));
  },
  page: async ({ page }, use) => {
    envolverApi(page.request);
    await use(page);
  },
});

export async function iniciarSesion(page: Page, cuenta: keyof typeof CUENTAS) {
  await page.goto("/");
  await page.getByLabel("Correo electrónico").fill(CUENTAS[cuenta]);
  // La contraseña la genera `global-setup.ts` en cada ejecución (SEED_PASSWORD / SEED_ADMIN_PASSWORD).
  const clave = cuenta === "admin" ? process.env.UAT_PASSWORD_ADMIN : process.env.UAT_PASSWORD;
  if (!clave) throw new Error("UAT_PASSWORD y UAT_PASSWORD_ADMIN los define uat/global-setup.ts");
  await page.getByLabel("Contraseña").fill(clave);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
}

export async function abrirFicha(page: Page, id: number, pestana?: string) {
  await page.goto(`/expedientes/${id}${pestana ? `?pestana=${pestana}` : ""}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-");
}

export async function abrirBusqueda(page: Page, consulta?: string) {
  await page.goto(`/expedientes${consulta ? `?${consulta}` : ""}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda de expedientes" }),
  ).toBeVisible();
  await expect(page.locator(".bq-trio")).toBeVisible();
}

/** Contador de capturas por caso: `U05-1-slug.webp`, `U05-2-slug.webp`… */
const contadores = new Map<string, number>();

function siguienteRuta(id: string, slug: string): string {
  const n = (contadores.get(id) ?? 0) + 1;
  contadores.set(id, n);
  return join(EVIDENCIAS, `${id}-${n}-${slug}.webp`);
}

/** Tamaño de la ventana solo para la captura (`ancho` y `alto` en píxeles); después se restaura. */
export type TamanoFoto = { ancho?: number; alto?: number };

/**
 * Captura la página entera. Con `tam`, la ventana cambia de tamaño solo para la foto (una tabla ancha o una
 * lista con scroll propio no caben en 1366×768 y la captura cortaría lo que el caso afirma) y se restaura.
 * Con una ventana modal abierta se captura lo que se ve (la ventana y su velo): en una captura de página entera el
 * velo solo cubre la altura de la ventana del navegador y la ventana queda a mitad de la página.
 */
export async function foto(page: Page, id: string, slug: string, tam?: TamanoFoto) {
  const ruta = siguienteRuta(id, slug);
  const original = page.viewportSize();
  if (tam && original) {
    await page.setViewportSize({
      width: tam.ancho ?? original.width,
      height: tam.alto ?? original.height,
    });
    // Dos fotogramas: las listas virtualizadas repintan su ventana al cambiar el tamaño.
    await page.evaluate(
      () => new Promise((fin) => requestAnimationFrame(() => requestAnimationFrame(fin))),
    );
  }
  try {
    const conVentanaModal = await page.getByRole("dialog").first().isVisible();
    await page.screenshot({ path: ruta, quality: 80, fullPage: !conVentanaModal });
  } finally {
    if (tam && original) await page.setViewportSize(original);
  }
}

/** Una celda de un libro de Excel, tal como la lee `exceljs`. */
export type CeldaLibro = ExcelJS.CellValue;

const esc = (t: string) =>
  t
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function textoCelda(v: CeldaLibro): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    const dos = (n: number) => String(n).padStart(2, "0");
    return `${dos(v.getUTCDate())}/${dos(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  }
  if (typeof v === "object")
    return "formula" in v ? `[fórmula] ${String(v.formula)}` : JSON.stringify(v);
  return String(v);
}

export type VistaLibro = {
  /** El nombre del archivo descargado. */
  archivo: string;
  hoja: string;
  cabeceras: string[];
  filas: Record<string, CeldaLibro>[];
  /** Con más columnas que estas, la vista pasa a «una columna por línea» (si no, la tabla no cabe). */
  maxColumnas?: number;
  /** Cuántas filas se pintan (las primeras y las últimas); el resto se resume. */
  maxFilas?: number;
  /** Líneas de lo comprobado en el archivo (tipo de celda, formato…), bajo la tabla. */
  notas?: string[];
};

function htmlLibro(v: VistaLibro): string {
  const maxFilas = v.maxFilas ?? 30;
  const maxColumnas = v.maxColumnas ?? 14;
  const visibles =
    v.filas.length <= maxFilas
      ? v.filas
      : [...v.filas.slice(0, maxFilas - 5), ...v.filas.slice(-5)];
  const omitidas = v.filas.length - visibles.length;
  const resumen = `<p class="r">Archivo descargado <b>${esc(v.archivo)}</b> · hoja «${esc(v.hoja)}» · ${v.filas.length} filas de datos × ${v.cabeceras.length} columnas${omitidas > 0 ? ` · se muestran ${visibles.length} (se omiten ${omitidas} del medio)` : ""}</p>`;
  let tabla: string;
  if (v.cabeceras.length <= maxColumnas) {
    tabla = `<table><thead><tr><th class="n">#</th>${v.cabeceras.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${visibles
      .map(
        (f, i) =>
          `<tr><td class="n">${i + 1 + (omitidas > 0 && i >= maxFilas - 5 ? omitidas : 0)}</td>${v.cabeceras.map((c) => `<td>${esc(textoCelda(f[c]))}</td>`).join("")}</tr>`,
      )
      .join("")}</tbody></table>`;
  } else {
    tabla = `<table><thead><tr><th class="n">Col.</th><th>Cabecera</th>${visibles.map((_, i) => `<th>Fila ${i + 1}</th>`).join("")}</tr></thead><tbody>${v.cabeceras
      .map(
        (c, j) =>
          `<tr><td class="n">${j + 1}</td><th>${esc(c)}</th>${visibles.map((f) => `<td>${esc(textoCelda(f[c]))}</td>`).join("")}</tr>`,
      )
      .join("")}</tbody></table>`;
  }
  const notas = v.notas?.length
    ? `<ul>${v.notas.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`
    : "";
  return `<!doctype html><html lang="es"><meta charset="utf-8"><style>
body{font:13px/1.35 "Segoe UI",Arial,sans-serif;margin:16px;color:#111;background:#fff}
.r{margin:0 0 10px;font-size:14px}table{border-collapse:collapse}th,td{border:1px solid #9aa;padding:3px 8px;text-align:left;vertical-align:top;white-space:pre-wrap}
thead th{background:#e3edf7}tbody th{background:#f0f4f8}.n{color:#567;text-align:right;background:#f6f6f6}ul{margin:10px 0 0;padding-left:20px}
</style><body>${resumen}${tabla}${notas}</body></html>`;
}

/**
 * Captura lo que contiene un libro de Excel descargado, leído del propio archivo, en una pestaña aparte con el
 * ancho que haga falta: una captura de la aplicación no enseña el contenido de un archivo.
 */
export async function fotoLibro(page: Page, id: string, slug: string, vista: VistaLibro) {
  const ruta = siguienteRuta(id, slug);
  const visor = await page.context().newPage();
  try {
    await visor.setViewportSize({ width: 1700, height: 600 });
    await visor.setContent(htmlLibro(vista));
    await visor.screenshot({ path: ruta, quality: 80, fullPage: true });
  } finally {
    await visor.close();
  }
}

export function idDe(titulo: string): string {
  return titulo.split(" ")[0] ?? titulo.slice(0, 3);
}

/** `hoy` + `meses` en `dd/mm/aaaa` (como el legacy, sin pasar del último día del mes). */
export function fechaMasMeses(meses: number, base = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth() + meses, 1);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(base.getDate(), ultimo));
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

type Caso = { id: string; titulo: string; audiencia: string; pasos: string[]; esperado: string };
const CASOS: Caso[] = PARTES.map((p) => p.casos).flatMap((archivo) => {
  const ruta = join(import.meta.dirname, "datos", archivo);
  return existsSync(ruta) ? (JSON.parse(readFileSync(ruta, "utf8")) as Caso[]) : [];
});

/** Título del test: el id del caso y su título tal como figura en `casos-<parte>.json`. */
export function titulo(id: string): string {
  const caso = CASOS.find((c) => c.id === id);
  if (!caso) throw new Error(`El caso ${id} no existe en ${PARTES.map((p) => p.casos).join(", ")}`);
  return `${id} · ${caso.titulo}`;
}

/** El valor (`dd`) de un campo de solo lectura de la ficha, por su etiqueta exacta. */
export function valorCampo(page: Page, etiqueta: string) {
  return page
    .locator(".fi-campo")
    .filter({ has: page.locator("dt", { hasText: new RegExp(`^${etiqueta}$`) }) })
    .locator("dd");
}

export const pestana = (page: Page, nombre: string) =>
  page.getByRole("tab", { name: nombre, exact: true });

/** Fila de una tabla de la ficha que contiene el texto dado. */
export const fila = (page: Page, texto: string | RegExp) =>
  page.locator(".fi-tabla tbody tr").filter({ hasText: texto });

/** El libro descargado: cabeceras de la primera hoja y una fila por expediente, como `{ cabecera: valor }`. */
export async function leerLibro(ruta: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ruta);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("El libro no tiene hoja");
  const cabeceras = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1) as string[];
  const filas: Record<string, ExcelJS.CellValue>[] = [];
  hoja.eachRow((fila, n) => {
    if (n > 1) {
      filas.push(Object.fromEntries(cabeceras.map((c, i) => [c, fila.getCell(i + 1).value])));
    }
  });
  return { wb, hoja, cabeceras, filas, hojas: wb.worksheets.length };
}
