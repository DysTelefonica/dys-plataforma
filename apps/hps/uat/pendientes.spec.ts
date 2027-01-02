import { expect, type Page } from "@playwright/test";
import { type Lugar, PENDIENTES, type Pendiente } from "../src/web/pendientes/lista.js";
import { captura, test, titulo } from "./ayudas.js";

const ADMIN = { permisos: { EsUsuarioAdministrador: true } };
const CALIDAD = { permisos: { EsUsuarioCalidad: true } };

/** Where a person has to go to see it. */
function direccion(p: Pendiente, lugar: Lugar): string {
  if (lugar === "inicio" || lugar === "menu-alertas") return "/";
  if (lugar === "consultas-parametros") return `/consultas?preset=${p.presets?.[0]}`;
  if (lugar.startsWith("consultas-")) return "/consultas";
  return `/${lugar}`;
}

const zona = (p: Page, lugar: Lugar) =>
  lugar === "menu-alertas"
    ? p.getByRole("navigation", { name: "Menú principal de HPS" })
    : p.getByRole("main");

const anunciadas = (p: Page) =>
  p
    .getByRole("main")
    .locator("[data-pendiente]")
    .evaluateAll((botones) => botones.map((b) => b.getAttribute("data-pendiente")));

test(titulo("PD01"), async ({ page, abrir }) => {
  test.setTimeout(180_000);
  const { url } = await abrir(ADMIN);
  let abierta = "";
  let vistas = 0;
  const conEfecto: string[] = [];
  for (const pendiente of PENDIENTES) {
    for (const lugar of pendiente.lugares) {
      const destino = `${url}/hps${direccion(pendiente, lugar)}`;
      if (destino !== abierta) {
        await page.goto(destino);
        abierta = destino;
      }
      const boton = zona(page, lugar).locator(`[data-pendiente="${pendiente.clave}"]`);
      const donde = `${pendiente.clave} en ${lugar}`;
      await expect(boton, donde).toBeVisible();
      await expect(boton, donde).toHaveAttribute("aria-disabled", "true");
      await expect(boton, donde).toContainText(pendiente.nombre);
      await expect(boton, donde).toContainText("Próximamente");
      // It has the focus and pressing it asks nothing of the server.
      const pedidas: string[] = [];
      const anotar = (r: { url: () => string }) => pedidas.push(r.url());
      page.on("request", anotar);
      await boton.focus();
      await expect(boton, donde).toBeFocused();
      await boton.press("Enter");
      page.off("request", anotar);
      if (pedidas.length > 0 || page.url() !== destino) conEfecto.push(donde);
      vistas += 1;
    }
  }
  expect(conEfecto).toEqual([]);
  expect(vistas).toBeGreaterThanOrEqual(PENDIENTES.length);

  // The menu takes to the screen of each section.
  await page.goto(`${url}/hps/`);
  await page
    .getByRole("navigation", { name: "Menú principal de HPS" })
    .getByRole("link", { name: "Personal activo Próximamente" })
    .click();
  await expect(page.getByRole("heading", { name: "Personal activo", level: 1 })).toBeVisible();

  for (const [ancho, alto] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    for (const [nombre, ruta] of [
      ["inicio", "/"],
      ["consultas", "/consultas?preset=estado"],
      ["personal", "/personal"],
      ["solicitudes", "/solicitudes"],
    ] as const) {
      await page.goto(`${url}/hps${ruta}`);
      await expect(page.getByRole("main").locator("[data-pendiente]").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        ancho,
      );
      await page.screenshot({
        path: `uat/.resultados/evidencias/PD01-${nombre}-${ancho}.png`,
        fullPage: true,
        animations: "disabled",
      });
    }
  }
});

test(titulo("PD02"), async ({ page, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await page.goto(`${url}/hps/historico`);
  await expect
    .poll(() => anunciadas(page))
    .toEqual(["historicos-lista", "historicos-excel", "historico-datos", "historico-anexos"]);
  await page.goto(`${url}/hps/consultas`);
  await expect(page.locator('[data-pendiente="abrir-ficha"]')).toBeVisible();
  await expect(page.locator('[data-pendiente="eliminar-persona"]')).toHaveCount(0);
  await page.goto(`${url}/hps/personal`);
  await expect(page.locator('[data-pendiente="persona-datos"]')).toBeVisible();
  await expect(page.locator('[data-pendiente="persona-editar"]')).toHaveCount(0);
  await captura(page, "PD02");
});
