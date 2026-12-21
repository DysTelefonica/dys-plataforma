import type { Download, Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de los informes Excel de la búsqueda (docs/uat/casos-informes-excel.json, casos XU*). Datos de
 * docs/uat/preparacion-informes-excel.sql: diez expedientes «UAT informes» (ids 9901-9910, Nº Exp UAT-IN-01
 * a UAT-IN-10). La preparación se aplica aquí y no en global-setup: esos expedientes cambiarían los totales
 * de las demás partes. Ningún caso escribe datos: se pueden ejecutar solos y en cualquier orden.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-informes-excel.sql"));

const BUSQUEDA = "q=UAT%20informes";
const lista = (page: Page, id: "am" | "lo" | "ba") => page.locator(`.bq-lc-${id}`);
const botonExcel = (page: Page, id: "am" | "lo" | "ba") =>
  lista(page, id)
    .getByRole("toolbar")
    .getByRole("button", { name: /Exportar a Excel/ });
const dialogo = (page: Page) => page.getByRole("dialog", { name: "Tipo de consulta" });

const CABECERAS_SIMPLE = [
  "Contratistas",
  "Tipo",
  "Título",
  "Nº Exp. Corto",
  "Ejército",
  "Estado",
  "Fecha Inicio",
  "Fecha Fin",
  "Jefe Proyecto",
  "Calidad",
  "Seguridad",
  "EnlazadoE2E",
  "OrdinalE2E",
];

type Celda = ExcelJS.CellValue;
async function leer(descarga: Download) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile((await descarga.path()) as string);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("El libro no tiene hoja");
  const cabeceras = (hoja.getRow(1).values as Celda[]).slice(1) as string[];
  const filas: Record<string, Celda>[] = [];
  hoja.eachRow((fila, n) => {
    if (n > 1) {
      filas.push(Object.fromEntries(cabeceras.map((c, i) => [c, fila.getCell(i + 1).value])));
    }
  });
  return { wb, hoja, cabeceras, filas, hojas: wb.worksheets.length };
}

/** Pulsa el botón de la lista, elige el tipo (por defecto no toca la elección) y descarga el libro. */
async function exportar(page: Page, abrir: () => Promise<void>, elegir?: "Completa" | "Simple") {
  await abrir();
  await expect(dialogo(page)).toBeVisible();
  if (elegir) await dialogo(page).getByLabel(`Consulta ${elegir}`).check();
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  return { descarga, libro: await leer(descarga) };
}

/** Los Nº Exp que muestra una lista, en orden. */
const codigosDe = (page: Page, id: "am" | "lo" | "ba") =>
  lista(page, id).locator("tbody tr").locator("td span.num.bq-tx").allTextContents();

const TITULOS_UNIFICADO = [
  "UAT informes: acuerdo marco",
  "UAT informes: lote",
  "UAT informes: basado completo",
  "UAT informes: basado sin enlace E2E",
  "UAT informes: basado directo uno",
  "UAT informes: individual AGEDYS genérico",
  "UAT informes: acuerdo marco dos",
  "UAT informes: lote dos",
  "UAT informes: basado del lote dos",
  "UAT informes: basado directo dos",
];

test(titulo("XU01"), async ({ page }) => {
  let descargas = 0;
  page.on("download", () => descargas++);
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(3);

  await botonExcel(page, "am").click();
  await expect(dialogo(page)).toBeVisible();
  await expect(dialogo(page).getByLabel("Consulta Completa")).not.toBeChecked();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU01", "dialogo-tipo-de-consulta");

  await dialogo(page).getByRole("button", { name: "Salir" }).click();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toHaveCount(0);
  expect(descargas).toBe(0);
  await foto(page, "XU01", "dialogo-cerrado-sin-descarga");
});

test(titulo("XU02"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const enLista = await codigosDe(page, "ba");
  expect(enLista).toHaveLength(5);

  await botonExcel(page, "ba").click();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU02", "simple-preseleccionada");
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-expedientes-\d{8}\.xlsx$/);
  const { cabeceras, filas, hojas } = await leer(descarga);
  expect(hojas).toBe(1);
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => `EXP-${f["Nº Exp. Corto"]}`)).toEqual(enLista);
  expect(new Set(filas.map((f) => f["Nº Exp. Corto"])).size).toBe(5);
  const sinEnlace = filas.find((f) => f["Título"] === "UAT informes: basado sin enlace E2E");
  expect(sinEnlace?.Seguridad).toBe("N/A");
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()}.`,
  );
  await foto(page, "XU02", "excel-descargado");
});

test(titulo("XU03"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const { libro } = await exportar(page, () => botonExcel(page, "ba").click(), "Completa");
  await foto(page, "XU03", "excel-descargado");

  expect(libro.cabeceras).toHaveLength(54);
  expect(libro.cabeceras.slice(-2)).toEqual(["EnlazadoE2E", "OrdinalE2E"]);
  const completo = libro.filas.find((f) => f["Título"] === "UAT informes: basado completo");
  expect(completo?.["Jefe Proyecto"]).toBe(
    "Ana Informes JP (JP)|Beto Informes Preventa (Preventa)|Cleo Informes Técnica (Técnico)|Dani Informes Doble (JP) (Preventa)",
  );
  expect(completo?.EnlazadoE2E).toBe("Sí");
  expect(completo?.OrdinalE2E).toBe(4001);
  const sinEnlace = libro.filas.find((f) => f["Título"] === "UAT informes: basado sin enlace E2E");
  expect(sinEnlace?.EnlazadoE2E).toBe("No");
  expect(sinEnlace?.OrdinalE2E ?? null).toBeNull();
});

test(titulo("XU04"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await page.getByRole("link", { name: "Abrir como técnico" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await page.locator("#bt-q").fill("UAT informes");
  await page.locator("#bt-q").press("Enter");
  await expect(page.locator("table.bt-tb tbody tr[data-id]")).toHaveCount(10);

  await page.getByRole("button", { name: "Exportar" }).click();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU04", "dialogo-tipo-de-consulta");
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-simplificada-\d{8}\.xlsx$/);
  const { cabeceras, filas } = await leer(descarga);
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => f["Nº Exp. Corto"])).toEqual(
    Array.from({ length: 10 }, (_, i) => `UAT-IN-${String(i + 1).padStart(2, "0")}`),
  );
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()} con 10 expedientes, por id.`,
  );
  await foto(page, "XU04", "excel-descargado");
});

test(titulo("XU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const boton = page.getByRole("button", { name: "Informe Unificado" });
  await expect(boton).toHaveAttribute(
    "title",
    "Va a generar un excel partiendo de los registros padres con los hijos en sus posiciones correspondientes",
  );
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await boton.click();
      await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
      await foto(page, "XU05", "dialogo-tipo-de-consulta");
      await dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click();
    })(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^informe-unificado-\d{8}\.xlsx$/);
  const { cabeceras, filas } = await leer(descarga);
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => f["Título"])).toEqual(TITULOS_UNIFICADO);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()}.`,
  );
  await foto(page, "XU05", "informe-unificado-descargado");
});

test(titulo("XU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, `${BUSQUEDA}&contratista=UATINF`);
  await expect(page.getByLabel("Contratista")).toHaveValue("UATINF");
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(1);
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(0);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(2);
  await foto(page, "XU06", "busqueda-con-contratista");

  const { libro } = await exportar(
    page,
    () => page.getByRole("button", { name: "Informe Unificado" }).click(),
    "Simple",
  );
  expect(libro.filas.map((f) => f["Título"])).toEqual([
    "UAT informes: acuerdo marco",
    "UAT informes: basado directo uno",
    "UAT informes: basado completo",
  ]);
  await foto(page, "XU06", "informe-unificado-con-criterio");
});

test(titulo("XU07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const { libro } = await exportar(page, () => botonExcel(page, "ba").click());
  expect(libro.cabeceras[5]).toBe("Estado");
  expect(libro.cabeceras).not.toContain("ESTADOCalculadoTexto");
  const fila = libro.filas.findIndex((f) => f["Título"] === "UAT informes: basado completo");
  expect(fila).toBeGreaterThanOrEqual(0);
  for (const [nombre, dia] of [
    ["Fecha Inicio", "2026-01-31"],
    ["Fecha Fin", "2027-03-05"],
  ] as const) {
    const col = libro.cabeceras.indexOf(nombre) + 1;
    const celda = libro.hoja.getRow(fila + 2).getCell(col);
    expect(celda.value).toBeInstanceOf(Date);
    expect((celda.value as Date).toISOString().slice(0, 10)).toBe(dia);
    expect(celda.numFmt).toBe("dd/mm/yyyy");
  }
  await foto(page, "XU07", "excel-descargado");
});
