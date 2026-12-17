import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

export { expect };

export const EVIDENCIAS = join(import.meta.dirname, "..", "docs", "uat", "evidencias");
mkdirSync(EVIDENCIAS, { recursive: true });

/** Contraseña de desarrollo de las cuentas sintéticas (solo local y pruebas). */
const CLAVE = "CONTRASENA-DE-PRUEBA";
export const CUENTAS = {
  tecnico: "persona.prueba16@ejemplo.invalid",
  tramitadora: "persona.prueba06@ejemplo.invalid",
  admin: "persona.prueba01@ejemplo.invalid",
} as const;

/** Como `test` de Playwright, con la dirección de la aplicación que levanta `global-setup.ts`. */
export const test = base.extend({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright exige el patrón de desestructuración
  baseURL: async ({}, use) => {
    await use(process.env.UAT_BASE_URL);
  },
});

export async function iniciarSesion(page: Page, cuenta: keyof typeof CUENTAS) {
  await page.goto("/");
  await page.getByLabel("Correo electrónico").fill(CUENTAS[cuenta]);
  await page.getByLabel("Contraseña").fill(CLAVE);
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

/** Contador de capturas por caso: `U05-1-slug.png`, `U05-2-slug.png`… */
const contadores = new Map<string, number>();

export async function foto(page: Page, id: string, slug: string) {
  const n = (contadores.get(id) ?? 0) + 1;
  contadores.set(id, n);
  await page.screenshot({ path: join(EVIDENCIAS, `${id}-${n}-${slug}.png`), fullPage: true });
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
const CASOS: Caso[] = ["casos-ficha.json", "casos-busqueda.json", "casos-alta.json"].flatMap(
  (archivo) => {
    const ruta = join(import.meta.dirname, "..", "docs", "uat", archivo);
    return existsSync(ruta) ? (JSON.parse(readFileSync(ruta, "utf8")) as Caso[]) : [];
  },
);

/** Título del test: el id del caso y su título tal como figura en `casos-<parte>.json`. */
export function titulo(id: string): string {
  const caso = CASOS.find((c) => c.id === id);
  if (!caso)
    throw new Error(
      `El caso ${id} no existe en casos-ficha.json, casos-busqueda.json ni casos-alta.json`,
    );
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
