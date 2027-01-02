import type { Page } from "@playwright/test";
import { expect, foto, iniciarSesion, test, titulo } from "./ayudas";

/*
 * Ayuda contextual y Centro de Ayuda de Expedientes (uat/datos/casos-ayuda.json, casos H*).
 * Solo lectura: no crea ni modifica expedientes.
 */

const abrir = (p: Page) =>
  p.getByRole("banner").getByRole("button", { name: "Ayuda de esta pantalla" });
const panel = (p: Page) => p.getByRole("complementary", { name: "Ayuda de esta pantalla" });
const cerrarPanel = (p: Page) => panel(p).getByRole("button", { name: "Cerrar ayuda" });
const atajo = (p: Page) => panel(p).getByRole("checkbox", { name: /Activar atajo de teclado/ });
const titulos = (p: Page) => p.getByRole("heading", { level: 2 });
const consulta = (p: Page) => p.getByRole("searchbox", { name: "Buscar en la ayuda" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Expedientes" });
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const sinFoco = (p: Page) =>
  p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

const SOLO_TRAMITADOR = ["Alta de expediente", "Entidades y catálogos", "Gestor E2E"];
const SOLO_ADMIN = ["Resultados del catálogo", "Personas y «Ver como»"];

test(`${titulo("HU01")} [EXP-183/boton-de-ayuda-de-cada-pantalla]`, async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await expect(abrir(page)).toBeVisible();
  await expect(abrir(page)).toHaveAttribute("aria-expanded", "false");
  await expect(panel(page)).toHaveCount(0);

  // Ratón: abre y cierra devolviendo el foco.
  await abrir(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(abrir(page)).toHaveAttribute("aria-expanded", "true");
  await expect(
    panel(page).getByRole("button", { name: /Primeros pasos en Expedientes/ }),
  ).toBeVisible();
  await foto(page, "HU01", "abierto");
  await cerrarPanel(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(abrir(page)).toBeFocused();

  // Teclado: Intro abre y Escape cierra devolviendo el foco.
  await abrir(page).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await panel(page)
    .getByRole("button", { name: /Primeros pasos en Expedientes/ })
    .focus();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(abrir(page)).toBeFocused();

  // «?» abre y vuelve a cerrar.
  await sinFoco(page);
  await page.keyboard.press("?");
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("?");
  await expect(panel(page)).toHaveCount(0);

  // Un clic fuera también lo cierra.
  await abrir(page).click();
  await expect(panel(page)).toBeVisible();
  await page.getByRole("main").click({ position: { x: 5, y: 400 } });
  await expect(panel(page)).toHaveCount(0);
});

test(titulo("HU02"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await expect(abrir(page)).toBeVisible();

  // Escribiendo: el carácter llega al campo y la ayuda no se abre.
  const buscador = page.locator("#q");
  await buscador.focus();
  await page.keyboard.type("?");
  await expect(buscador).toHaveValue("?");
  await expect(panel(page)).toHaveCount(0);
  await buscador.fill("");

  // Se puede desactivar: «?» ya no hace nada, tampoco tras recargar, y el botón sigue abriéndola.
  await abrir(page).click();
  await expect(atajo(page)).toBeChecked();
  await atajo(page).uncheck();
  await foto(page, "HU02", "atajo-desactivado");
  await cerrarPanel(page).click();
  await sinFoco(page);
  await page.keyboard.press("?");
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await expect(abrir(page)).toBeVisible();
  await sinFoco(page);
  await page.keyboard.press("?");
  await expect(panel(page)).toHaveCount(0);
  await abrir(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(atajo(page)).not.toBeChecked();
});

test(titulo("HU03"), async ({ page }) => {
  // Consulta: no ve artículos de tramitación ni de administración; búsqueda sin tildes.
  await iniciarSesion(page, "tecnico");
  await page.goto("/ayuda");
  await expect(page.getByRole("heading", { level: 1, name: "Ayuda de Expedientes" })).toBeVisible();
  for (const oculto of [...SOLO_TRAMITADOR, ...SOLO_ADMIN]) {
    await expect(titulos(page).filter({ hasText: oculto })).toHaveCount(0);
  }
  await consulta(page).fill("busqueda");
  await expect(titulos(page).filter({ hasText: "Búsqueda de expedientes" })).toHaveCount(1);
  await foto(page, "HU03", "consulta-busqueda");

  // Tramitación: ve los de tramitación, pero no los de administración.
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "tramitadora");
  await page.goto("/ayuda");
  for (const visible of SOLO_TRAMITADOR) {
    await expect(titulos(page).filter({ hasText: visible })).toHaveCount(1);
  }
  for (const oculto of SOLO_ADMIN) {
    await expect(titulos(page).filter({ hasText: oculto })).toHaveCount(0);
  }

  // Administración: ve todos.
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "admin");
  await page.goto("/ayuda");
  for (const visible of [...SOLO_TRAMITADOR, ...SOLO_ADMIN]) {
    await expect(titulos(page).filter({ hasText: visible })).toHaveCount(1);
  }
});

test(titulo("HU04"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");

  // Visita directa con sesión y entrada del menú lateral.
  const directa = await page.goto("/ayuda");
  expect(directa?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Ayuda de Expedientes" })).toBeVisible();
  const entradaAyuda = menu(page).getByRole("link", { name: "Ayuda", exact: true });
  await expect(entradaAyuda).toHaveCount(1);
  await expect(entradaAyuda).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { level: 2, name: "Soporte e incidencias" }),
  ).toBeVisible();
  await foto(page, "HU04", "centro");

  // Desde el panel en /bandeja, «Abrir Centro de Ayuda completo» indica la pantalla consultada.
  await page.goto("/bandeja");
  await abrir(page).click();
  await panel(page)
    .getByRole("link", { name: /Abrir Centro de Ayuda completo/ })
    .click();
  await expect(page).toHaveURL(/\/ayuda$/);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText("Pantalla consultada")).toBeVisible();
  await expect(page.locator("dd", { hasText: /^\/bandeja$/ })).toBeVisible();
});

test(titulo("HU05"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  for (const ancho of [360, 390, 1366]) {
    const etiqueta = `${ancho} px`;
    await page.setViewportSize({ width: ancho, height: ancho > 500 ? 900 : 844 });
    await page.goto("/");
    await expect(abrir(page), etiqueta).toBeVisible();
    const caja = await abrir(page).boundingBox();
    expect(caja, etiqueta).not.toBeNull();
    expect((caja?.x ?? -1) >= 0 && (caja?.x ?? 0) + (caja?.width ?? 0) <= ancho, etiqueta).toBe(
      true,
    );
    expect(await sobra(page), `inicio, ${etiqueta}`).toBe(0);

    await abrir(page).click();
    await expect(panel(page)).toBeVisible();
    const hoja = await panel(page).boundingBox();
    expect((hoja?.x ?? -1) >= 0 && (hoja?.x ?? 0) + (hoja?.width ?? 0) <= ancho, etiqueta).toBe(
      true,
    );
    expect(await sobra(page), `panel, ${etiqueta}`).toBe(0);
    if (ancho !== 360) await foto(page, "HU05", `panel-${ancho}`);
    await cerrarPanel(page).click();

    await page.goto("/ayuda");
    await expect(
      page.getByRole("heading", { level: 1, name: "Ayuda de Expedientes" }),
    ).toBeVisible();
    expect(await sobra(page), `centro, ${etiqueta}`).toBe(0);
    if (ancho !== 360) await foto(page, "HU05", `centro-${ancho}`);
  }
});

test(titulo("HU06"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  const botonTema = () => page.getByRole("banner").getByRole("button", { name: /^Tema:/ });
  const menuTema = () => page.getByRole("menu", { name: "Elegir tema" });

  await expect(botonTema()).toBeVisible();

  // Cambiar a Claro.
  await botonTema().click();
  await expect(menuTema()).toBeVisible();
  await menuTema().getByRole("menuitemradio", { name: "Claro" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-tema", "oscuro");
  await expect(botonTema()).toHaveAttribute("aria-label", "Tema: Claro");

  // Cambiar a Oscuro y comprobar persistencia tras recargar.
  await botonTema().click();
  await menuTema().getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  await expect(botonTema()).toHaveAttribute("aria-label", "Tema: Oscuro");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  await expect(botonTema()).toHaveAttribute("aria-label", "Tema: Oscuro");

  // Sin desbordamiento en escritorio (1366) ni móvil (390).
  for (const ancho of [1366, 390]) {
    const etiqueta = `oscuro, ${ancho} px`;
    await page.setViewportSize({ width: ancho, height: ancho > 500 ? 900 : 844 });
    await expect(botonTema(), etiqueta).toBeVisible();
    expect(await sobra(page), etiqueta).toBe(0);
    await foto(page, "HU06", `oscuro-${ancho}`);
  }

  // Volver a «Como el equipo» y verificar persistencia.
  await botonTema().click();
  await menuTema().getByRole("menuitemradio", { name: "Como el equipo" }).click();
  await expect(botonTema()).toHaveAttribute("aria-label", "Tema: Como el equipo");
  const guardada = await page.evaluate(() => localStorage.getItem("dys.tema"));
  expect(guardada).toBe("sistema");
});
