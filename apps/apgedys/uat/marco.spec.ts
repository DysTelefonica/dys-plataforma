import { expect, type Page } from "@playwright/test";
import { captura, conLetraAncha, DESPLIEGUE_UAT, test, titulo } from "./ayudas.js";

const cambio = (p: Page) =>
  p.getByRole("button", { name: "Cambiar de aplicación. Está en APGEDYS" });
const panel = (p: Page) => p.locator("#panel-aplicaciones");
const volver = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const marca = (p: Page) => p.getByRole("link", { name: "APGEDYS, inicio" });

test(titulo("MA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.goto(`${url}/apgedys/`);
  await expect(cambio(p)).toHaveAttribute("aria-expanded", "false");
  await expect(volver(p)).toHaveCount(0);
  await expect(marca(p)).toHaveCount(0);
  await captura(p, "MA01", "-a-cerrado");
  await cambio(p).click();
  await expect(panel(p).locator(".apps-item")).toHaveText([
    "Inicio de la Lanzadera",
    "APGEDYSAbierta",
    "Expedientes",
    "RiesgosEn Access",
  ]);
  await expect(panel(p).getByRole("link", { name: /^APGEDYS/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await captura(p, "MA01", "-b-abierto");
  await panel(p).getByRole("link", { name: "Expedientes" }).click();
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  expect(p.url()).toBe(`${url}/expedientes/`);
});

test(titulo("MA02"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/apgedys/`);
  const abierto = (si: boolean) =>
    expect(cambio(p)).toHaveAttribute("aria-expanded", si ? "true" : "false");
  await cambio(p).focus();
  await p.keyboard.press("Enter");
  await abierto(true);
  await p.keyboard.press("Tab");
  await expect(panel(p).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeFocused();
  await captura(p, "MA02");
  await p.keyboard.press("Escape");
  await abierto(false);
  await expect(cambio(p)).toBeFocused();
  await cambio(p).click();
  await abierto(true);
  await p.mouse.click(1000, 600);
  await abierto(false);
});

test(titulo("MA03"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/apgedys/`);
  await cambio(p).click();
  for (const [nombre, width, height] of [
    ["-ancha", 1366, 768],
    ["-estrecha", 390, 844],
  ] as const) {
    await p.setViewportSize({ width, height });
    await expect(panel(p)).toBeVisible();
    const caja = await panel(p).boundingBox();
    expect(caja?.x).toBeGreaterThanOrEqual(0);
    expect((caja?.x ?? 0) + (caja?.width ?? 0)).toBeLessThanOrEqual(width);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "MA03", nombre);
  }
});

test(titulo("MA04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  for (const modo of ["no-esta", "falla", "invalido", "lento"] as const) {
    puerta.marco = modo;
    await p.goto(`${puerta.url}/apgedys/`);
    await expect(volver(p)).toBeVisible({ timeout: 2_000 });
    await expect(marca(p)).toBeVisible();
    if (modo === "lento") await p.waitForTimeout(3_500);
    await expect(cambio(p)).toHaveCount(0);
    await expect(p.getByRole("alert")).toHaveCount(0);
    await captura(p, "MA04", `-${modo}`);
  }
  for (const width of [360, 390, 1366]) {
    await p.setViewportSize({ width, height: 768 });
    const recortado = await marca(p)
      .locator("span")
      .last()
      .evaluate((e) => e.scrollWidth > e.clientWidth);
    expect(recortado, `nombre recortado a ${width}`).toBe(false);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p.locator("header.top"), "MA04", `-nombre-${width}`);
  }
  await conLetraAncha(p);
  for (const width of [360, 390, 1366]) {
    await p.setViewportSize({ width, height: 768 });
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
      `con letra ancha a ${width}`,
    ).toBeLessThanOrEqual(width);
  }
  puerta.marco = "contesta";
  await p.reload();
  await expect(cambio(p)).toBeVisible();
});

test(titulo("MA05"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/apgedys/`);
  await expect(p.locator("header.top")).toHaveAttribute("data-despliegue", DESPLIEGUE_UAT);
  await expect(p.getByRole("note", { name: "Entorno de pruebas" })).toHaveCount(0);
  const distintivo = p.locator(".top-despliegue");
  await expect(distintivo).toBeVisible();
  await expect(distintivo).toContainText("30/12 11:15");
  await expect(distintivo).toHaveAttribute(
    "title",
    "Último despliegue: 30/12/2026 11:15 · uat1234",
  );
  await cambio(p).click();
  await expect(panel(p).locator(".apps-despliegue")).toContainText(
    "Último despliegue: 30/12/2026 11:15",
  );
  await captura(p.locator("header.top"), "MA05");
});

test(titulo("MA06"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/apgedys/`);
  const botonTema = p.locator("header.top").getByRole("button", { name: /Tema/i });
  await expect(botonTema).toBeVisible();
  await botonTema.click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
  await captura(p, "MA06");
  await p.reload();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
});
