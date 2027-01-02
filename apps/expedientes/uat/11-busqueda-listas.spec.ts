import type { Page } from "@playwright/test";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

const lista = (page: Page, id: "am" | "lo" | "ba") => page.locator(`.bq-lc-${id}`);
const filaId = (page: Page, idLista: "am" | "lo" | "ba", idExp: number) =>
  lista(page, idLista).locator(`tbody tr[data-id="${idExp}"]`);
const mostrarEstado = (page: Page, valor: "Sí" | "No") =>
  page.locator("fieldset.bq-modo").getByLabel(valor, { exact: true });

test(`${titulo("BU11")} [EXP-033/lista-de-acuerdos-marco-y-expedientes] [EXP-036/contadores-de-resultados]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await expect(lista(page, "am").locator("h2")).toHaveText(
    "Acuerdos Marco y los Expedientes individuales",
  );
  await expect(lista(page, "lo").locator("h2")).toHaveText("Lotes");
  await expect(lista(page, "ba").locator("h2")).toHaveText("Basados");

  const nAm = await lista(page, "am").locator("tbody tr").count();
  const nLo = await lista(page, "lo").locator("tbody tr").count();
  const nBa = await lista(page, "ba").locator("tbody tr").count();
  expect(nAm).toBeGreaterThan(0);
  expect(nLo).toBeGreaterThan(0);
  expect(nBa).toBeGreaterThan(0);

  await expect(lista(page, "am").locator(".bq-n")).toHaveText(String(nAm));
  await expect(lista(page, "lo").locator(".bq-n")).toHaveText(String(nLo));
  await expect(lista(page, "ba").locator(".bq-n")).toHaveText(String(nBa));

  const tally = page.locator(".bq-tally li b");
  await expect(tally.nth(0)).toHaveText(String(nAm));
  await expect(tally.nth(1)).toHaveText(String(nLo));
  await expect(tally.nth(2)).toHaveText(String(nBa));
  await expect(tally.nth(3)).toHaveText(String(nAm + nLo + nBa));
  await foto(page, "BU11", "tres-columnas-y-contadores");
});

test(`${titulo("BU12")} [EXP-034/lista-de-lotes]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // AM 4 (EXP-2025-0004) tiene 3 lotes: 20 (HPS), 21 (FUERA/null) y 22 (DEFENSA/Sí).
  await filaId(page, "am", 4).click();
  await expect(lista(page, "lo").locator("h2")).toHaveText(
    "Lotes del Acuerdo Marco: EXP-2025-0004",
  );
  await expect(lista(page, "ba").locator("h2")).toHaveText(
    "Basados del Acuerdo Marco: EXP-2025-0004",
  );
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(3);
  await expect(filaId(page, "lo", 20)).toBeVisible();
  await expect(filaId(page, "lo", 21)).toBeVisible();
  await expect(filaId(page, "lo", 22)).toBeVisible();
  await foto(page, "BU12", "am-4-lotes-sin-filtrar");

  // AM 8 (EXP-2024-0008) tiene 2 basados directos: 101 (DEFENSA) y 142 (HPS).
  await filaId(page, "am", 8).click();
  await expect(lista(page, "ba").locator("h2")).toHaveText(
    "Basados del Acuerdo Marco: EXP-2024-0008",
  );
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(2);
  await expect(filaId(page, "ba", 101)).toBeVisible();
  await expect(filaId(page, "ba", 142)).toBeVisible();
  await foto(page, "BU12", "am-8-basados-directos");
});

test(titulo("BU13"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  const filasAmAntes = await lista(page, "am").locator("tbody tr").count();
  expect(filasAmAntes).toBeGreaterThan(1);

  await filaId(page, "am", 4).click();
  await expect(filaId(page, "lo", 22)).toBeVisible();
  await filaId(page, "lo", 22).click();

  // Defecto legacy corregido: AM no se estrecha porque AM 4 ya es el padre del lote 22.
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(filasAmAntes);
  await expect(lista(page, "am").locator("h2")).toHaveText(
    "Acuerdos Marco y los Expedientes individuales",
  );
  await expect(filaId(page, "am", 4)).toHaveAttribute("aria-selected", "true");
  await expect(lista(page, "ba").locator("h2")).toHaveText("Basados del Lote: 22");
  await expect(filaId(page, "ba", 122)).toBeVisible();
  await foto(page, "BU13", "lote-no-estrecha-am-seleccionado");
});

test(titulo("BU14"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // Sin seleccionar AM, pulsamos Lote 11 (padre = AM 1, EXP-2024-0001).
  await filaId(page, "lo", 11).click();
  await expect(lista(page, "am").locator("h2")).toHaveText("Acuerdo Marco del Lote: 11");
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(1);
  await expect(filaId(page, "am", 1)).toBeVisible();
  await expect(lista(page, "ba").locator("h2")).toHaveText("Basados del Lote: 11");
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(2);
  await expect(filaId(page, "ba", 114)).toBeVisible();
  await expect(filaId(page, "ba", 150)).toBeVisible();
  await foto(page, "BU14", "lote-estrecha-am-y-titula-basados");
});

test(`${titulo("BU15")} [EXP-035/lista-de-basados]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // Basado 148 cuelga del Lote 14, cuyo AM es el 2 (EXP-2024-0002).
  await filaId(page, "ba", 148).click();
  await expect(lista(page, "lo").locator("h2")).toHaveText("Lotes del CB: EXP-2026-0148");
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(1);
  await expect(filaId(page, "lo", 14)).toBeVisible();
  await expect(lista(page, "am").locator("h2")).toHaveText("Acuerdo Marco del CB: EXP-2026-0148");
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(1);
  await expect(filaId(page, "am", 2)).toBeVisible();
  await foto(page, "BU15", "basado-muestra-lote-y-am-del-lote");
});

test(titulo("BU16"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "ba", 148).click();
  const strip = page.locator(".bq-strip");
  await expect(strip.locator(".bq-cad")).toContainText("EXP-2024-0002");
  // La franja nombra el lote por el número que consta en su ficha: 14 en la semilla y 02 desde que U12
  // le asigna el número «02» (la ficha se ejecuta antes que el buscador).
  await expect(strip.locator(".bq-cad")).toContainText(/Lote (02|14)/);
  await expect(strip.locator(".bq-cad")).toContainText("Basado EXP-2026-0148");
  await expect(strip.getByRole("button", { name: "Abrir ficha" })).toBeEnabled();
  await foto(page, "BU16", "franja-ruta-seleccion");

  // Esc limpia selección
  await filaId(page, "ba", 148).focus();
  await filaId(page, "ba", 148).press("Escape");
  await expect(strip).toContainText("Seleccione un acuerdo marco, un lote o un basado");
  await expect(lista(page, "am").locator("h2")).toHaveText(
    "Acuerdos Marco y los Expedientes individuales",
  );

  // Detalle abre ficha
  await filaId(page, "am", 4).click();
  await lista(page, "am").getByRole("button", { name: "Detalle" }).click();
  await expect(page).toHaveURL(/\/expedientes\/4$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-2025-0004");
  await foto(page, "BU16", "ficha-abierta-desde-detalle");

  // Doble clic abre ficha
  await page.goBack();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await filaId(page, "am", 4).dblclick();
  await expect(page).toHaveURL(/\/expedientes\/4$/);

  // Enter abre ficha
  await page.goBack();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await filaId(page, "am", 4).focus();
  await filaId(page, "am", 4).press("Enter");
  await expect(page).toHaveURL(/\/expedientes\/4$/);
});

test(titulo("BU17"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 4).click();
  await expect(lista(page, "lo").locator("h2")).toHaveText(
    "Lotes del Acuerdo Marco: EXP-2025-0004",
  );

  // Cambiar criterio limpia selección y sincronía
  await page.getByLabel("Estado").selectOption("Ejecución");
  await expect(page.locator(".bq-strip")).toContainText(
    "Seleccione un acuerdo marco, un lote o un basado",
  );
  await expect(lista(page, "lo").locator("h2")).toHaveText("Lotes");
  await foto(page, "BU17", "criterio-limpia-seleccion");

  // Separador redimensiona con flechas y restablece con Home
  const sep = page.getByRole("separator", { name: /Acuerdos Marco y Lotes/ });
  const inicial = Number(await sep.getAttribute("aria-valuenow"));
  await sep.focus();
  await sep.press("ArrowRight");
  await sep.press("ArrowRight");
  const ensanchado = Number(await sep.getAttribute("aria-valuenow"));
  expect(ensanchado).toBeGreaterThan(inicial);
  await foto(page, "BU17", "separador-redimensionado");

  await sep.press("Home");
  await expect(sep).toHaveAttribute("aria-valuenow", String(inicial));
});

test(`${titulo("BU18")} [EXP-030/mostrar-el-estado-en-las-listas]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await expect(mostrarEstado(page, "Sí")).toBeChecked();
  for (const id of ["am", "lo", "ba"] as const) {
    await expect(lista(page, id).locator("th", { hasText: "Estado" })).toBeVisible();
    await expect(lista(page, id).locator("th", { hasText: "FInicial" })).toHaveCount(0);
  }
  await foto(page, "BU18", "mostrar-estado-si");

  await mostrarEstado(page, "No").click();
  for (const id of ["am", "lo", "ba"] as const) {
    await expect(lista(page, id).locator("th", { hasText: "Estado" })).toHaveCount(0);
    await expect(lista(page, id).locator("th", { hasText: "FInicial" })).toBeVisible();
    await expect(lista(page, id).locator("th", { hasText: "FFinal" })).toBeVisible();
  }
  await foto(page, "BU18", "mostrar-estado-no");

  await page.reload();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await expect(mostrarEstado(page, "No")).toBeChecked();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toBeVisible();

  // Restaurar a «Sí»
  await mostrarEstado(page, "Sí").click();
  await expect(lista(page, "am").locator("th", { hasText: "Estado" })).toBeVisible();
});

test(titulo("BU19"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await expect(mostrarEstado(page, "Sí")).toBeChecked();
  await filaId(page, "lo", 11).click();
  await expect(lista(page, "am").locator("h2")).toHaveText("Acuerdo Marco del Lote: 11");
  await expect(lista(page, "am").locator("th", { hasText: "Estado" })).toBeVisible();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toHaveCount(0);
  await expect(filaId(page, "am", 1)).toContainText("En ejecución");
  await foto(page, "BU19", "estrechar-am-respeta-mostrar-estado");
});
