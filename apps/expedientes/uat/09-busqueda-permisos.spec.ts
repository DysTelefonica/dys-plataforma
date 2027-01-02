import type { Page } from "@playwright/test";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

const lista = (page: Page, id: "am" | "lo" | "ba") => page.locator(`.bq-lc-${id}`);
const barra = (page: Page, id: "am" | "lo" | "ba") => lista(page, id).getByRole("toolbar");
const mostrarEstado = (page: Page, valor: "Sí" | "No") =>
  page.locator("fieldset.bq-modo").getByLabel(valor, { exact: true });

async function empezarVerComo(page: Page, id: string) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT del buscador");
  await foto(page, id, "dialogo-ver-como");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

test(titulo("BU01"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await expect(lista(page, "am").locator("h2")).toHaveText(
    "Acuerdos Marco y los Expedientes individuales",
  );
  await expect(lista(page, "lo").locator("h2")).toHaveText("Lotes");
  await expect(lista(page, "ba").locator("h2")).toHaveText("Basados");

  const textos = async (id: "am" | "lo" | "ba") =>
    (await barra(page, id).locator("button, a").allInnerTexts()).map((t) => t.trim());

  expect(await textos("am")).toEqual([
    "Alta",
    "Alta Deriv.",
    "Detalle",
    "Cambiar Tipo",
    "Enlazar a E2E",
    "Eliminar",
    "Excel",
  ]);
  expect(await textos("lo")).toEqual([
    "Alta",
    "Alta Deriv.",
    "Detalle",
    "Cambiar Tipo",
    "Enlazar E2E",
    "Eliminar",
    "Excel",
  ]);
  expect(await textos("ba")).toEqual([
    "Detalle",
    "Cambiar Tipo",
    "Enlazar a E2E",
    "Eliminar",
    "Excel",
  ]);

  for (const id of ["am", "lo"] as const) {
    await expect(barra(page, id).getByRole("button", { name: "Alta", exact: true })).toBeEnabled();
    await expect(
      barra(page, id).getByRole("button", { name: "Alta Deriv.", exact: true }),
    ).toBeDisabled();
  }
  await foto(page, "BU01", "tramitadora-tres-listas-y-acciones");
});

test(titulo("BU02"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirBusqueda(page);
  for (const id of ["am", "lo", "ba"] as const) {
    const textos = (await barra(page, id).locator("button, a").allInnerTexts()).map((t) =>
      t.trim(),
    );
    expect(textos).toEqual(["Detalle", "Excel"]);
  }
  await foto(page, "BU02", "tecnico-solo-detalle-y-excel");

  await mostrarEstado(page, "No").click();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await expect(mostrarEstado(page, "No")).toBeChecked();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toBeVisible();
  await foto(page, "BU02", "mostrar-estado-persistido");

  // Deja la preferencia del técnico restaurada en «Sí».
  await mostrarEstado(page, "Sí").click();
  await expect(lista(page, "am").locator("th", { hasText: "Estado" })).toBeVisible();
});

test(titulo("BU03"), async ({ page }) => {
  await empezarVerComo(page, "BU03");
  await abrirBusqueda(page);
  for (const id of ["am", "lo", "ba"] as const) {
    const textos = (await barra(page, id).locator("button, a").allInnerTexts()).map((t) =>
      t.trim(),
    );
    expect(textos).toEqual(["Detalle", "Excel"]);
  }
  await expect(mostrarEstado(page, "Sí")).toBeChecked();
  await mostrarEstado(page, "No").click();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toBeVisible();
  await expect(lista(page, "am").locator("th", { hasText: "FFinal" })).toBeVisible();
  await foto(page, "BU03", "ver-como-sin-escrituras-y-estado-no");

  await page.reload();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await expect(mostrarEstado(page, "Sí")).toBeChecked();
  await expect(lista(page, "am").locator("th", { hasText: "Estado" })).toBeVisible();
  await foto(page, "BU03", "ver-como-recarga-vuelve-a-si");

  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
});

test(titulo("BU04"), async ({ page }) => {
  await empezarVerComo(page, "BU04");
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo para actuar").fill("Prueba UAT actuando como Tramitadora");
  await dialogo.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
  const aviso = page.getByLabel("Suplantación activa: actuando como otra persona");
  await expect(aviso).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );

  await abrirBusqueda(page);
  for (const id of ["am", "lo", "ba"] as const) {
    await expect(barra(page, id).getByRole("button", { name: "Cambiar Tipo" })).toBeVisible();
    await expect(barra(page, id).getByRole("button", { name: "Eliminar" })).toBeVisible();
  }
  await foto(page, "BU04", "actuar-como-acciones-visibles");

  await mostrarEstado(page, "No").click();
  await expect(lista(page, "am").locator("th", { hasText: "FInicial" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await expect(mostrarEstado(page, "No")).toBeChecked();
  await foto(page, "BU04", "actuar-como-mostrar-estado-persistido");

  // Restaura «Mostrar estado» en «Sí» para la tramitadora.
  await mostrarEstado(page, "Sí").click();
  await expect(lista(page, "am").locator("th", { hasText: "Estado" })).toBeVisible();
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(aviso).toHaveCount(0);
});

/** El pie «Última modificación por …» de la búsqueda (`lblUltimaModificacion` del legacy). */
const pie = (page: Page) => page.locator(".bq-ultimo");
const hoyEnMadrid = () =>
  new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());

test(titulo("BU32"), async ({ page }) => {
  // La administradora de la plataforma no ha modificado nunca un expediente (D04 lo comprueba): sin fila propia.
  await iniciarSesion(page, "admin");
  await abrirBusqueda(page);
  await expect(pie(page)).toHaveText("Aún sin registrar");
  await pie(page).scrollIntoViewIfNeeded();
  await foto(page, "BU32", "aun-sin-registrar");
});

test(`${titulo("BU33")} [EXP-037/ultima-modificacion]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/118");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-2025-0118");
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Observaciones").fill("UAT BU33");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await foto(page, "BU33", "cambio-registrado");

  await abrirBusqueda(page);
  // El Nº Exp es el corto (`CodExp`, 25/0118), no el largo de la cabecera de la ficha (EXP-2025-0118).
  await expect(pie(page)).toHaveText(
    new RegExp(
      `^Última modificación por Tramitadora 01 para el Exp 25/0118 el ${hoyEnMadrid()} \\d{1,2}:\\d{2}:\\d{2}$`,
    ),
  );
  await pie(page).scrollIntoViewIfNeeded();
  await foto(page, "BU33", "pie-ultima-modificacion");
});

test(titulo("BU34"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirBusqueda(page);
  await expect(page.getByRole("region", { name: "Elemento seleccionado" })).toBeVisible();
  await expect(pie(page)).toHaveCount(0);
  await expect(page.getByText("Aún sin registrar")).toHaveCount(0);
  await expect(page.getByText("Última modificación por")).toHaveCount(0);
  await page.getByRole("region", { name: "Elemento seleccionado" }).scrollIntoViewIfNeeded();
  await foto(page, "BU34", "tecnico-sin-pie");
});
