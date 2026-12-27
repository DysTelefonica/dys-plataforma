import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

const cambio = (p: Page) =>
  p.getByRole("button", { name: "Cambiar de aplicación. Está en No Conformidades" });
const panel = (p: Page) => p.locator("#panel-aplicaciones");
const volver = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const marca = (p: Page) => p.getByRole("link", { name: "No Conformidades, inicio" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });

test(titulo("MA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  await p.goto(`${url}/nc/`);
  await expect(cambio(p)).toHaveAttribute("aria-expanded", "false");
  await expect(volver(p)).toHaveCount(0);
  await expect(marca(p)).toHaveCount(0);
  await captura(p, "MA01", "-a-cerrado");
  await cambio(p).click();
  await expect(panel(p).locator(".apps-item")).toHaveText([
    "Inicio de la Lanzadera",
    "No ConformidadesAbierta",
    "Expedientes",
    "RiesgosEn Access",
  ]);
  await expect(panel(p).getByRole("link", { name: "Inicio de la Lanzadera" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(panel(p).getByRole("link", { name: /^No Conformidades/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(panel(p).getByRole("link", { name: /Riesgos/ })).toHaveCount(0);
  await expect(menu(p).getByRole("link", { name: "Buscar no conformidad" })).toBeVisible();
  await captura(p, "MA01", "-b-abierto");
  await panel(p).getByRole("link", { name: "Expedientes" }).click();
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  expect(p.url()).toBe(`${url}/expedientes/`);
});

test(titulo("MA02"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/nc/`);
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
  await p.keyboard.press("Enter");
  for (let i = 0; i < 4; i++) await p.keyboard.press("Tab");
  await abierto(false);
  await cambio(p).click();
  await abierto(true);
  await p.getByRole("main").click({ position: { x: 5, y: 300 } });
  await abierto(false);
});

test(titulo("MA03"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/nc/`);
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

test(titulo("MA04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase({
    permisos: { EsUsuarioTecnico: true },
    cambios: {
      sub: "1",
      nombre: "Persona Prueba01",
      suplantacion: {
        actor_id_lanzadera: "5",
        actor_nombre: "Persona Prueba05",
        modo: "ver",
      },
    },
  });
  await p.goto(`${url}/nc/`);
  await expect(p.getByRole("link", { name: "Salir desde la Lanzadera" })).toBeVisible();
  await expect(p.getByText("Quien mira es Persona Prueba05")).toBeVisible();
  await cambio(p).click();
  await expect(panel(p)).toContainText("Solicitudes HPS");
  await expect(panel(p)).not.toContainText("Expedientes");
  await expect(p.locator("body")).not.toContainText("@");
  await captura(p, "MA04", "-ancha");
  await p.setViewportSize({ width: 390, height: 844 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(panel(p)).toBeVisible();
  await captura(p, "MA04", "-estrecha");
});

test(titulo("MA05"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  for (const modo of ["no-esta", "falla", "invalido", "lento"] as const) {
    puerta.marco = modo;
    await p.goto(`${puerta.url}/nc/`);
    await expect(volver(p)).toBeVisible({ timeout: 2_000 });
    await expect(marca(p)).toBeVisible();
    // Más que el plazo de la consulta, 3 segundos.
    if (modo === "lento") await p.waitForTimeout(3_500);
    await expect(cambio(p)).toHaveCount(0);
    await expect(p.getByRole("alert")).toHaveCount(0);
    await captura(p, "MA05", `-${modo}`);
    if (modo === "falla") {
      await p.setViewportSize({ width: 390, height: 844 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await captura(p, "MA05", `-${modo}-estrecha`);
      await p.setViewportSize({ width: 1366, height: 768 });
    }
  }
  puerta.marco = "contesta";
  await p.reload();
  await expect(cambio(p)).toBeVisible();
  await expect(volver(p)).toHaveCount(0);
});

test(titulo("MA06"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/nc/proyecto`);
  const inicio = menu(p).getByRole("link", { name: "Inicio", exact: true });
  await expect(inicio).not.toHaveAttribute("aria-current");
  await inicio.click();
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  expect(p.url()).toBe(`${url}/nc/`);
  await expect(inicio).toHaveAttribute("aria-current", "page");
});
