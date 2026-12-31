import { expect, type Page } from "@playwright/test";
import { captura, DESPLIEGUE_UAT, test, testConBase, titulo } from "./ayudas.js";

const cambio = (p: Page) =>
  p.getByRole("button", { name: "Cambiar de aplicación. Está en Seguridad" });
const panel = (p: Page) => p.locator("#panel-aplicaciones");
const volver = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const marca = (p: Page) => p.getByRole("link", { name: "Seguridad, inicio" });

test(titulo("MA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.goto(`${url}/seguridad/`);
  await expect(cambio(p)).toHaveAttribute("aria-expanded", "false");
  await expect(volver(p)).toHaveCount(0);
  await expect(marca(p)).toHaveCount(0);
  await captura(p, "MA01", "-a-cerrado");
  await cambio(p).click();
  await expect(panel(p).locator(".apps-item")).toHaveText([
    "Inicio de la Lanzadera",
    "SeguridadAbierta",
    "Expedientes",
    "RiesgosEn Access",
  ]);
  await expect(panel(p).getByRole("link", { name: /^Seguridad/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await captura(p, "MA01", "-b-abierto");
  await panel(p).getByRole("link", { name: "Expedientes" }).click();
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  expect(p.url()).toBe(`${url}/expedientes/`);
});

test(titulo("MA02"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/seguridad/`);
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
  await p.getByRole("main").click({ position: { x: 5, y: 300 } });
  await abierto(false);
});

test(titulo("MA03"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/seguridad/`);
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
    await p.goto(`${puerta.url}/seguridad/`);
    await expect(volver(p)).toBeVisible({ timeout: 2_000 });
    await expect(marca(p)).toBeVisible();
    if (modo === "lento") await p.waitForTimeout(3_500);
    await expect(cambio(p)).toHaveCount(0);
    await expect(p.getByRole("alert")).toHaveCount(0);
    await captura(p, "MA04", `-${modo}`);
  }
  puerta.marco = "contesta";
  await p.reload();
  await expect(cambio(p)).toBeVisible();
});

test(titulo("MA05"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/seguridad/`);
  await expect(p.locator("header.top")).toHaveAttribute("data-despliegue", DESPLIEGUE_UAT);
  const distintivo = p.locator(".top-despliegue");
  await expect(distintivo).toBeVisible();
  await expect(distintivo).toContainText("29/12 14:15");
  await expect(distintivo).toHaveAttribute(
    "title",
    "Último despliegue: 29/12/2026 14:15 · uat1234",
  );
  await cambio(p).click();
  await expect(panel(p).locator(".apps-despliegue")).toContainText(
    "Último despliegue: 29/12/2026 14:15",
  );
  await captura(p.locator("header.top"), "MA05");
});

test(titulo("MA06"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({})).url}/seguridad/`);
  const botonTema = p.locator("header.top").getByRole("button", { name: /Tema/i });
  await expect(botonTema).toBeVisible();
  await botonTema.click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
  await captura(p, "MA06");
  await p.reload();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
});

testConBase(titulo("MA07"), async ({ page: p, abrir }) => {
  const suplantacion = {
    actor_id_lanzadera: "7",
    actor_nombre: "Persona Prueba09",
    modo: "ver",
  };
  const [normal, viendo] = [await abrir({}), await abrir({ cambios: { suplantacion } })];
  const aviso = p.getByRole("note", { name: "Entorno de pruebas" });
  await p.goto(`${normal.url}/seguridad/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await expect(aviso).toHaveCount(0);

  // As the server answers with ENTORNO_PRUEBAS=1, which tests/config.test.ts proves.
  await p.route("**/seguridad/api/me", async (ruta) => {
    const respuesta = await ruta.fetch();
    await ruta.fulfill({
      response: respuesta,
      json: { ...(await respuesta.json()), entornoPruebas: true },
    });
  });
  for (const ruta of ["", "buscador", "relaciones", "anexos-inalcanzables", "ayuda"]) {
    await p.goto(`${normal.url}/seguridad/${ruta}`);
    await expect(aviso).toHaveText("Entorno de pruebas: los datos no son reales.");
  }
  await p.goto(`${normal.url}/seguridad/registros/13/1`);
  await expect(p.locator(".ficha-lateral")).toBeVisible();
  await captura(p, "MA07", "-claro");
  // The menus of the header open over the strip.
  for (const [boton, panel] of [
    [/^Cambiar de aplicación/, ".apps-panel"],
    ["Notificaciones", ".avisos-panel"],
  ] as const) {
    await p.getByRole("button", { name: boton }).click();
    const abierto = p.locator(panel);
    await expect(abierto).toBeVisible();
    const tapado = await abierto.evaluate((e) => {
      const { left, top, width } = e.getBoundingClientRect();
      return !e.contains(document.elementFromPoint(left + width / 2, top + 12));
    });
    expect(tapado, panel).toBe(false);
    await p.keyboard.press("Escape");
  }

  // Both strips at once, one under the other, also after scrolling.
  await p.goto(`${viendo.url}/seguridad/registros/13/1`);
  const franja = p.getByRole("region", { name: "Suplantación activa: solo lectura" });
  await expect(p.locator(".ficha-lateral")).toBeVisible();
  for (const [sufijo, tema, width] of [
    ["-ver-como-claro", "claro", 1366],
    ["-ver-como-oscuro", "oscuro", 1366],
    ["-ver-como-movil", "oscuro", 390],
  ] as const) {
    await p.evaluate((valor) => {
      document.documentElement.dataset.tema = valor;
    }, tema);
    await p.setViewportSize({ width, height: 500 });
    await p.evaluate(() => window.scrollTo(0, 0));
    await captura(p, "MA07", sufijo);
    await p.evaluate(() => window.scrollTo(0, 400));
    await expect(aviso).toBeInViewport({ ratio: 1 });
    const [arriba, abajo] = [await franja.boundingBox(), await aviso.boundingBox()];
    const finFranjas = (abajo?.y ?? 0) + (abajo?.height ?? 0);
    expect(abajo?.y).toBeGreaterThanOrEqual((arriba?.y ?? 0) + (arriba?.height ?? 0));
    if (width > 1000)
      expect((await p.locator(".ficha-lateral").boundingBox())?.y).toBeGreaterThanOrEqual(
        finFranjas,
      );
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
