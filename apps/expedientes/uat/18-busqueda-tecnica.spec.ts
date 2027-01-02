import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import {
  expect,
  foto as fotoBase,
  fotoLibro,
  iniciarSesion,
  leerLibro,
  test,
  titulo,
} from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la Búsqueda Simplificada del técnico (uat/datos/casos-busqueda-tecnica.json, casos TU*). Datos de
 * uat/datos/preparacion-busqueda-tecnica.sql: diez expedientes «UAT técnica» (ids 9701-9710, Nº Exp
 * UAT-TC-01 a UAT-TC-10), dos empresas, una jefa de proyecto y 2.100 expedientes de relleno. La preparación
 * se aplica aquí y no en global-setup: esos expedientes cambiarían los totales de las demás partes. Ningún
 * caso escribe datos: se pueden ejecutar solos y en cualquier orden.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-busqueda-tecnica.sql"));

/** La lista tiene su propio scroll: en 1366×768 queda la última fila cortada, así que las fotos usan una ventana más alta. */
const foto = (page: Page, id: string, slug: string) => fotoBase(page, id, slug, { alto: 1000 });

const SIN_FILAS = "No hay filas que exportar ni abrir.";
const PALABRA = "UAT técnica";
const TODOS_UAT = Array.from({ length: 10 }, (_, i) => `UAT-TC-${String(i + 1).padStart(2, "0")}`);

const grid = (page: Page) => page.getByRole("grid", { name: "Lista de Expedientes Filtrados" });
const filas = (page: Page) => page.locator("table.bt-tb tbody tr[data-id]");
const fila = (page: Page, codigo: string) =>
  filas(page).filter({ has: page.getByText(codigo, { exact: true }) });
const chips = (page: Page) => page.getByRole("list", { name: "Criterios activos" }).locator("li");
const contador = (page: Page) => page.locator("#bt-h");

/** Los Nº Exp de las filas pintadas, en orden. */
const codigos = (page: Page) => filas(page).locator("td:nth-child(2)").allTextContents();
const esperarFilas = (page: Page, esperado: string[]) =>
  expect.poll(() => codigos(page), { timeout: 15_000 }).toEqual(esperado);

/** El número de «Lista de Expedientes Filtrados (n)». */
async function total(page: Page): Promise<number> {
  const texto = (await contador(page).locator(".num").textContent()) ?? "";
  return Number(texto.replaceAll(".", ""));
}

async function abrir(page: Page, cuenta: "tecnico" | "tramitadora" | "admin" = "tecnico") {
  await iniciarSesion(page, cuenta);
  await page.getByRole("link", { name: "Abrir como técnico" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await expect(contador(page).locator(".num")).toBeVisible();
}

async function palabraClave(page: Page, texto: string, conIntro = true) {
  await page.locator("#bt-q").fill(texto);
  if (conIntro) await page.locator("#bt-q").press("Enter");
}

const verTodos = (page: Page, criterio: string) =>
  page.getByRole("button", { name: `Ver Todos: ${criterio}`, exact: true });

test(`${titulo("TU01")} [EXP-042/busqueda-simplificada-en-solo-lectura]`, async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  const entrada = page.getByRole("link", { name: "Abrir como técnico" });
  await expect(entrada).not.toContainText("Próximamente");
  await entrada.click();
  await expect(page).toHaveURL(/\/expedientes\/tecnico$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await expect(page.getByText("Solo lectura", { exact: true })).toBeVisible();
  for (const etiqueta of ["q", "estado", "codexp", "miembro", "empresa"]) {
    await expect(page.locator(`#bt-${etiqueta}`)).toBeVisible();
  }
  for (const criterio of ["Palabra clave", "Estado", "Nº Exp", "Miembro del proyecto", "Empresa"]) {
    await expect(verTodos(page, criterio)).toBeDisabled();
  }
  await expect(page.getByRole("button", { name: "Ver Todos", exact: true })).toBeDisabled();
  await expect(page.getByText("Sin criterios: se muestran todos los expedientes.")).toBeVisible();
  await expect(contador(page)).toContainText("Lista de Expedientes Filtrados (");
  await expect(page.getByRole("button", { name: "Detalle" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Exportar" })).toBeEnabled();
  await foto(page, "TU01", "pantalla-inicial");
});

test(`${titulo("TU02")} [EXP-006/ver-la-aplicacion-como-la-ve-un-tecnico]`, async ({ page }) => {
  await abrir(page, "tramitadora");
  await expect(page.getByText("Solo lectura", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Guardar|Nuevo|Eliminar/ })).toHaveCount(0);
  const deTramitadora = await total(page);
  await foto(page, "TU02", "tramitadora");

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await abrir(page, "tecnico");
  await expect(page.getByText("Solo lectura", { exact: true })).toBeVisible();
  expect(await total(page)).toBe(deTramitadora);
  await foto(page, "TU02", "tecnico");
});

test(`${titulo("TU03")} [EXP-047/lista-de-expedientes]`, async ({ page }) => {
  await abrir(page);
  const n = await total(page);
  expect(n).toBeGreaterThan(2000);
  for (const columna of [
    "Tipo",
    "Nº Exp",
    "Título",
    "F. inicio",
    "F. fin",
    "F. fin garantía",
    "Estado",
  ]) {
    await expect(
      grid(page).getByRole("columnheader", { name: columna, exact: true }),
    ).toBeVisible();
  }
  await expect(page.getByText("Orden: por id")).toBeVisible();
  await expect(page.locator(".bt-pos")).toContainText(/^Filas 1–\d+ de /);
  await foto(page, "TU03", "inicio-de-la-lista");

  await grid(page).focus();
  await page.keyboard.press("End");
  const formateado = (await contador(page).locator(".num").textContent()) ?? "";
  await expect(page.locator(".bt-pos")).toContainText(`–${formateado} de ${formateado}`);
  await foto(page, "TU03", "final-de-la-lista");
});

test(`${titulo("TU04")} [EXP-044/palabra-clave]`, async ({ page }) => {
  await abrir(page);
  await palabraClave(page, "avila UAT TECNICA", false);
  await esperarFilas(page, ["UAT-TC-01"]);
  await expect(chips(page)).toHaveText([/Palabra clave: «avila UAT TECNICA»/]);
  await foto(page, "TU04", "palabras-sueltas");

  await palabraClave(page, "uat-tc-05");
  await esperarFilas(page, ["UAT-TC-05"]);
  await foto(page, "TU04", "por-nemotecnico-con-intro");

  await palabraClave(page, "9706");
  await esperarFilas(page, ["UAT-TC-06"]);
  await foto(page, "TU04", "por-id");
});

test(`${titulo("TU05")} [EXP-045/filtro-por-estado]`, async ({ page }) => {
  await abrir(page);
  await palabraClave(page, PALABRA);
  await esperarFilas(page, TODOS_UAT);
  await page.locator("#bt-estado").selectOption({ label: "En ejecución" });
  await esperarFilas(page, ["UAT-TC-02"]);
  await expect(fila(page, "UAT-TC-02").locator(".bq-tipo")).toHaveText("L");
  await expect(chips(page)).toContainText(["Palabra clave: «UAT técnica»", "Estado: En ejecución"]);
  await foto(page, "TU05", "en-ejecucion-el-lote-guarda-oferta");

  await page.locator("#bt-estado").selectOption({ label: "Oferta" });
  await esperarFilas(page, ["UAT-TC-05"]);
  await foto(page, "TU05", "oferta-sin-el-lote");
});

test(`${titulo("TU06")} [EXP-217/filtro-por-n-de-expediente]`, async ({ page }) => {
  await abrir(page);
  const n = await total(page);
  await page.locator("#bt-codexp").fill("uat-tc-0");
  await expect(page.getByText("No existe ese Nº Exp: elija uno de la lista.")).toBeVisible();
  expect(await total(page)).toBe(n);
  await foto(page, "TU06", "codigo-que-no-existe");

  await page.locator("#bt-codexp").fill("uat-tc-02");
  await esperarFilas(page, ["UAT-TC-02"]);
  await expect(chips(page)).toHaveText([/Nº Exp: UAT-TC-02/]);
  await expect(fila(page, "UAT-TC-02").locator(".bq-tipo")).toHaveText("L");
  await foto(page, "TU06", "codigo-igual");
});

test(`${titulo("TU07")} [EXP-218/filtro-por-jefe-de-proyecto]`, async ({ page }) => {
  await abrir(page);
  await page.locator("#bt-miembro").selectOption({ label: "Técnica Uat 01" });
  await esperarFilas(page, ["UAT-TC-02", "UAT-TC-03"]);
  await expect(chips(page)).toHaveText([/Miembro del proyecto: Técnica Uat 01/]);
  await foto(page, "TU07", "jefa-de-proyecto");
});

test(`${titulo("TU08")} [EXP-219/filtro-por-empresa]`, async ({ page }) => {
  await abrir(page);
  const textos = () => page.locator("#bt-empresa option").allTextContents();
  await expect
    .poll(textos)
    .toEqual(expect.arrayContaining(["UAT Técnica Beta, S.L.|UATALFA", "UATALFA"]));
  const opciones = await textos();
  expect(opciones).not.toContain("UAT Técnica Beta, S.L.");
  await page.locator("#bt-empresa").selectOption({ label: "UATALFA" });
  await esperarFilas(page, ["UAT-TC-02", "UAT-TC-03", "UAT-TC-05"]);
  await foto(page, "TU08", "una-empresa");

  await page.locator("#bt-empresa").selectOption({ label: "UAT Técnica Beta, S.L.|UATALFA" });
  await esperarFilas(page, ["UAT-TC-02"]);
  await foto(page, "TU08", "cadena-de-dos-empresas");
});

test(titulo("TU09"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, PALABRA);
  await page.locator("#bt-estado").selectOption({ label: "En ejecución" });
  await esperarFilas(page, ["UAT-TC-02"]);
  await expect(chips(page)).toHaveCount(2);
  await foto(page, "TU09", "dos-criterios");

  await verTodos(page, "Estado").click();
  await esperarFilas(page, TODOS_UAT);
  await expect(chips(page)).toHaveText([/Palabra clave/]);
  await expect(verTodos(page, "Estado")).toBeDisabled();
  await expect(page.locator("#bt-estado")).toHaveValue("");
  await foto(page, "TU09", "estado-en-todos");
});

test(`${titulo("TU10")} [EXP-046/restablecer-todos-los-filtros]`, async ({ page }) => {
  await abrir(page);
  const n = await total(page);
  await page.locator("#bt-empresa").selectOption({ label: "UATALFA" });
  await page.locator("#bt-estado").selectOption({ label: "Cerrado" });
  await esperarFilas(page, ["UAT-TC-03"]);
  await expect(chips(page)).toHaveCount(2);
  await foto(page, "TU10", "dos-chips");

  await page.getByRole("button", { name: /^Quitar «Empresa: UATALFA»/ }).click();
  await expect(chips(page)).toHaveText([/Estado: Cerrado/]);
  await expect(page.locator("#bt-empresa")).toHaveValue("");
  // Todos los «Cerrado» (la lista es virtual: con «Fin» se llega al final, donde está UAT-TC-03).
  await expect.poll(() => total(page)).toBeGreaterThan(1);
  await grid(page).focus();
  await page.keyboard.press("End");
  await expect(fila(page, "UAT-TC-03")).toBeVisible();
  await foto(page, "TU10", "chip-quitado");

  await page.getByRole("button", { name: "Ver Todos", exact: true }).click();
  await expect(chips(page)).toHaveText(["Sin criterios: se muestran todos los expedientes."]);
  await expect.poll(() => total(page)).toBe(n);
  await foto(page, "TU10", "ver-todos-general");
});

test(titulo("TU11"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, "zzzz sin coincidencias");
  await expect(contador(page)).toContainText("Lista de Expedientes Filtrados (0)");
  await expect(page.getByText("Ningún expediente coincide con los criterios")).toBeVisible();
  await expect(page.getByText("Pruebe con otras palabras o quite algún criterio.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Exportar" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Detalle" })).toBeDisabled();
  await expect(page.locator("#bt-why")).toHaveText(SIN_FILAS);
  await foto(page, "TU11", "cero-resultados");

  await page.getByRole("button", { name: "Ver Todos", exact: true }).first().click();
  await expect.poll(() => total(page)).toBeGreaterThan(2000);
});

test(titulo("TU12"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, PALABRA);
  await esperarFilas(page, TODOS_UAT);
  const tipos = await filas(page).locator(".bq-tipo").allTextContents();
  expect(tipos).toEqual(["AM", "L", "B", "B", "C", "C", "C", "C", "C", "C"]);
  await expect(
    fila(page, "UAT-TC-01").locator("td:last-child").getByRole("img", { name: "No aplica" }),
  ).toHaveText("--");
  await expect(
    fila(page, "UAT-TC-10").locator("td:last-child").getByRole("img", { name: "Sin dato" }),
  ).toBeVisible();
  await expect(fila(page, "UAT-TC-02").locator("td:last-child")).toHaveText("En ejecución");
  await foto(page, "TU12", "tipos-y-estados");
});

test(titulo("TU13"), async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole("button", { name: "Detalle" })).toBeDisabled();
  await palabraClave(page, PALABRA);
  await esperarFilas(page, TODOS_UAT);

  await fila(page, "UAT-TC-02").click();
  await foto(page, "TU13", "fila-seleccionada");
  await page.getByRole("button", { name: "Detalle" }).click();
  await expect(page).toHaveURL(/\/expedientes\/9702$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await foto(page, "TU13", "ficha-con-detalle");

  await page.getByRole("link", { name: "Volver a la búsqueda simplificada" }).click();
  await expect(page.locator("#bt-q")).toHaveValue(PALABRA);
  await esperarFilas(page, TODOS_UAT);

  await fila(page, "UAT-TC-03").dblclick();
  await expect(page).toHaveURL(/\/expedientes\/9703$/);

  await page.getByRole("link", { name: "Volver a la búsqueda simplificada" }).click();
  await esperarFilas(page, TODOS_UAT);
  await fila(page, "UAT-TC-04").click();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/expedientes\/9704$/);
});

test(titulo("TU14"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, PALABRA);
  await esperarFilas(page, TODOS_UAT);
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      // «Exportar» abre antes el diálogo «Tipo de consulta» (Simple preseleccionada).
      await page.getByRole("button", { name: "Exportar" }).click();
      await page
        .getByRole("dialog", { name: "Tipo de consulta" })
        .getByRole("button", { name: "Ejecutar consulta" })
        .click();
    })(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-simplificada-\d{8}\.xlsx$/);
  const bytes = readFileSync((await descarga.path()) as string);
  // Un .xlsx es un ZIP: empieza por «PK».
  expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()} con 10 expedientes, por id.`,
  );
  await foto(page, "TU14", "excel-descargado");
});

test(titulo("TU15"), async ({ page }) => {
  await abrir(page);
  const n = await total(page);
  expect(n).toBeGreaterThan(2000);
  await grid(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator("table.bt-tb tr[aria-selected='true']")).toHaveCount(1);
  await expect(page.locator("#bt-why")).toContainText("Doble clic o Intro abre la ficha.");
  await foto(page, "TU15", "seleccion-con-flechas");

  await page.keyboard.press("End");
  await expect(page.locator(".bt-pos")).toContainText(/–[\d.]+ de /);
  const pintadas = await filas(page).count();
  expect(pintadas).toBeGreaterThan(0);
  expect(pintadas).toBeLessThan(200);
  await expect(page.locator("table.bt-tb tr[aria-selected='true']")).toHaveCount(1);
  await foto(page, "TU15", "ultima-fila");
});

const filaPorId = (page: Page, id: number) => page.locator(`table.bt-tb tbody tr[data-id="${id}"]`);
const idsPintados = (page: Page) =>
  filas(page).evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-id")));

test(titulo("TU16"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, "50%");
  await esperarFilas(page, ["UAT-TB-01"]);
  await expect(chips(page)).toHaveText([/Palabra clave: «50%»/]);
  await foto(page, "TU16", "porcentaje-literal");

  await palabraClave(page, "y_guion");
  await esperarFilas(page, ["UAT-TB-01"]);
  await foto(page, "TU16", "guion-bajo-literal");

  await palabraClave(page, "o'brien");
  await esperarFilas(page, ["UAT-TB-02"]);
  await foto(page, "TU16", "comilla-simple");

  await palabraClave(page, "<b>negrita</b>");
  await esperarFilas(page, ["UAT-TB-02"]);
  const titulo = fila(page, "UAT-TB-02").locator("td:nth-child(3)");
  await expect(titulo).toContainText("<b>negrita</b>");
  await expect(titulo.locator("b")).toHaveCount(0);
  await foto(page, "TU16", "html-como-texto");
});

test(titulo("TU17"), async ({ page }) => {
  await abrir(page);
  // Las opciones de «Nº Exp» salen de la tabla; el valor repetido se ofrece una sola vez.
  await expect(page.locator('#bt-codigos option[value="UAT-TB-99"]')).toHaveCount(1);
  await page.locator("#bt-codexp").fill("uat-tb-99");
  await esperarFilas(page, ["UAT-TB-99", "UAT-TB-99"]);
  expect(await idsPintados(page)).toEqual(["9713", "9714"]);
  await expect(filaPorId(page, 9713)).toContainText("UAT borde: duplicado primero");
  await expect(filaPorId(page, 9714)).toContainText("UAT borde: duplicado segundo");
  await expect(chips(page)).toHaveText([/Nº Exp: uat-tb-99/i]);
  await foto(page, "TU17", "n-exp-repetido");
});

test(titulo("TU18"), async ({ page }) => {
  await abrir(page);
  await palabraClave(page, "UAT borde");
  await expect.poll(() => filas(page).count()).toBe(8);
  const estado = (id: number) => filaPorId(page, id).locator("td:last-child");
  await expect(estado(9715)).toHaveText("En ejecución");
  await expect(estado(9716)).toHaveText("En garantía");
  await expect(estado(9717)).toHaveText("Cerrado");
  await expect(estado(9718)).toHaveText("Desconocido");
  await foto(page, "TU18", "estados-de-las-fronteras");

  await page.locator("#bt-estado").selectOption({ label: "Desconocido" });
  await esperarFilas(page, ["UAT-TB-08"]);
  await expect(chips(page)).toContainText(["Palabra clave: «UAT borde»", "Estado: Desconocido"]);
  await foto(page, "TU18", "filtro-desconocido");
});

test(titulo("TU19"), async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole("button", { name: "Detalle" })).toBeDisabled();
  await palabraClave(page, "UATTB09");
  await expect.poll(() => filas(page).count()).toBe(1);
  const f = filaPorId(page, 9719);
  await expect(f).toBeVisible();
  await expect(f.locator(".bq-tipo")).toHaveText("C");
  // Nº Exp, título vacío y las tres fechas: Nº Exp y fechas con «—».
  await expect(f.locator("td:nth-child(2)")).toHaveText("—");
  await expect(f.locator("td:nth-child(3)")).toHaveText("");
  for (const columna of [4, 5, 6])
    await expect(f.locator(`td:nth-child(${columna})`)).toHaveText("—");
  await expect(f.locator("td:last-child")).toHaveText("Oferta");
  await f.click();
  await expect(page.locator("table.bt-tb tr[aria-selected='true']")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Detalle" })).toBeEnabled();
  await foto(page, "TU19", "fila-sin-datos-seleccionada");
});

test(titulo("TU20"), async ({ page }) => {
  await abrir(page);
  await page.locator("#bt-empresa").selectOption({ label: "UATALFA" });
  await page.locator("#bt-estado").selectOption({ label: "Perdido" });
  await expect(contador(page)).toContainText("Lista de Expedientes Filtrados (0)");
  await expect(page.getByText("Ningún expediente coincide con los criterios")).toBeVisible();
  await expect(chips(page)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Exportar" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Detalle" })).toBeDisabled();
  await foto(page, "TU20", "dos-criterios-sin-coincidencias");

  await page.getByRole("button", { name: /^Quitar «Estado: Perdido»/ }).click();
  await esperarFilas(page, ["UAT-TC-02", "UAT-TC-03", "UAT-TC-05"]);
  await expect(chips(page)).toHaveText([/Empresa: UATALFA/]);
  await expect(page.getByRole("button", { name: "Exportar" })).toBeEnabled();
  await foto(page, "TU20", "estado-quitado");
});

test(titulo("TU21"), async ({ page }) => {
  await page.goto("/expedientes/tecnico");
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" })).toHaveCount(
    0,
  );
  await expect(page.locator("#bt-q")).toHaveCount(0);
  await expect(page.locator("table.bt-tb")).toHaveCount(0);
  await foto(page, "TU21", "sin-sesion");

  await iniciarSesion(page, "tecnico");
  await page.getByRole("link", { name: "Abrir como técnico" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await foto(page, "TU21", "con-sesion");
});

test(titulo("TU22"), async ({ page }) => {
  await abrir(page, "admin");
  const sinSuplantar = await total(page);
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT de la búsqueda técnica");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await page.getByRole("link", { name: "Abrir como técnico" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await expect(page.locator("#main").getByText("Solo lectura", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Guardar|Nuevo|Eliminar/ })).toHaveCount(0);
  await expect.poll(() => total(page)).toBe(sinSuplantar);
  await foto(page, "TU22", "ver-como-tramitadora1");
});

test(titulo("TU23"), async ({ page }) => {
  let descargas = 0;
  page.on("download", () => descargas++);
  await abrir(page);
  await palabraClave(page, PALABRA);
  await esperarFilas(page, TODOS_UAT);
  const dialogo = page.getByRole("dialog", { name: "Tipo de consulta" });

  await page.getByRole("button", { name: "Exportar" }).click();
  await expect(dialogo.getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "TU23", "dialogo-tipo-de-consulta");
  await dialogo.getByRole("button", { name: "Salir" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toHaveCount(0);
  expect(descargas).toBe(0);
  await foto(page, "TU23", "dialogo-cerrado-sin-descarga");

  await page.getByRole("button", { name: "Exportar" }).click();
  await dialogo.getByLabel("Consulta Completa").check();
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo.getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-simplificada-\d{8}\.xlsx$/);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()} con 10 expedientes, por id.`,
  );
  const libro = await leerLibro((await descarga.path()) as string);
  expect(libro.hojas).toBe(1);
  expect(libro.cabeceras).toHaveLength(54);
  expect(libro.cabeceras.slice(-2)).toEqual(["EnlazadoE2E", "OrdinalE2E"]);
  expect(libro.filas.map((f) => f["Nº Exp. Corto"])).toEqual(TODOS_UAT);
  const estadoDe = (codigo: string) =>
    libro.filas.find((f) => f["Nº Exp. Corto"] === codigo)?.Estado;
  expect(estadoDe("UAT-TC-02")).toBe("En ejecución");
  expect(estadoDe("UAT-TC-10") ?? null).toBeNull();
  await foto(page, "TU23", "excel-descargado");
  await fotoLibro(page, "TU23", "contenido-del-libro", {
    archivo: descarga.suggestedFilename(),
    hoja: "Expedientes",
    cabeceras: libro.cabeceras,
    filas: libro.filas,
    notas: [
      `Columnas: ${libro.cabeceras.length}; las dos últimas: ${libro.cabeceras.slice(-2).join(", ")}.`,
      `Estado de UAT-TC-02: «${estadoDe("UAT-TC-02")}» (en la base queda guardado «Oferta»); estado de UAT-TC-10: vacío.`,
    ],
  });
});

test(titulo("TU24"), async ({ page }) => {
  await abrir(page);
  const n = await total(page);
  expect(n).toBeGreaterThan(2000);
  const tituloDe = (fila: ReturnType<typeof filas>) =>
    fila.locator("td:nth-child(3)").textContent();
  const primero = await tituloDe(filas(page).first());
  await grid(page).focus();
  await page.keyboard.press("End");
  // «…–2.220 de 2.220»: la tabla ha llegado al final y sus últimas filas son las que se ven.
  await expect(page.locator(".bt-pos")).toContainText(/–([\d.]+) de \1(?![\d.])/);
  const ultimo = await tituloDe(filas(page).last());
  await foto(page, "TU24", "lista-completa");

  await page.getByRole("button", { name: "Exportar" }).click();
  const dialogo = page.getByRole("dialog", { name: "Tipo de consulta" });
  await expect(dialogo.getByLabel("Consulta Simple")).toBeChecked();
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo.getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  const libro = await leerLibro((await descarga.path()) as string);
  expect(libro.filas).toHaveLength(n);
  expect(libro.filas[0]?.Título).toBe(primero);
  expect(libro.filas.at(-1)?.Título).toBe(ultimo);
  const aviso = page.getByRole("status").filter({ hasText: "Excel descargado" });
  await expect(aviso).toContainText(`Excel descargado: ${descarga.suggestedFilename()} con `);
  const dicho = /con ([\d.]+) expedientes, por id\./.exec((await aviso.textContent()) ?? "");
  expect(Number((dicho?.[1] ?? "").replaceAll(".", ""))).toBe(n);
  await foto(page, "TU24", "excel-descargado");
  await fotoLibro(page, "TU24", "contenido-del-libro", {
    archivo: descarga.suggestedFilename(),
    hoja: "Expedientes",
    cabeceras: libro.cabeceras,
    filas: libro.filas,
    maxFilas: 14,
    notas: [
      `Filas de datos del libro: ${libro.filas.length}; filas de la lista en pantalla: ${n}.`,
      `Primera fila: «${primero}»; última fila: «${ultimo}».`,
    ],
  });
});
