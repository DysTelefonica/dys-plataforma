import { readFileSync } from "node:fs";
import { elementosDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { expect, type Page } from "@playwright/test";
import { DESTINOS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { type Lugar, PENDIENTES, type Pendiente } from "../src/web/pendientes/lista.js";
import { captura, test, titulo } from "./ayudas.js";

const PANTALLAS: Pantallas = JSON.parse(
  readFileSync(new URL("../src/web/pendientes/pantallas.json", import.meta.url), "utf8"),
);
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

/** The painted screen on top: the dialog, or the page. */
const pintada = (p: Page, clave: string) =>
  PANTALLAS[clave]?.dialogo ? p.getByRole("dialog") : p.locator(".pp");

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
      const suyo = `[data-pendiente="${pendiente.clave}"]`;
      const boton = zona(page, lugar).locator(`${suyo}:is(a, button), ${suyo} > a`);
      const donde = `${pendiente.clave} en ${lugar}`;
      await expect(boton, donde).toBeVisible();
      await expect(boton, donde).toContainText(pendiente.nombre);
      await expect(boton, donde).toContainText("Próximamente");
      vistas += 1;
      const pantalla = rutaDePendiente(pendiente.clave);
      if (pantalla) {
        await expect(boton, donde).toHaveAttribute("href", `/hps${pantalla}`);
        continue;
      }
      await expect(boton, donde).toHaveAttribute("aria-disabled", "true");
      // It has the focus and pressing it asks nothing of the server.
      const pedidas: string[] = [];
      const anotar = (r: { url: () => string }) => pedidas.push(r.url());
      page.on("request", anotar);
      await boton.focus();
      await expect(boton, donde).toBeFocused();
      await boton.press("Enter");
      page.off("request", anotar);
      if (pedidas.length > 0 || page.url() !== destino) conEfecto.push(donde);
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
  await expect(page.getByRole("heading", { name: "Detalle de usuario", level: 1 })).toBeVisible();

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

test(titulo("PD03"), async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const { url } = await abrir(ADMIN);
  const pedidas = new Set<string>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/hps/api/")) pedidas.add(pathname);
  });
  for (const ancho of [1366, 390]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      await page.goto(`${url}/hps${rutaDe(clave)}`);
      const zonaPintada = pintada(page, clave);
      await expect(
        zonaPintada.getByRole("heading", { name: pantalla.titulo, exact: true }).first(),
        clave,
      ).toBeVisible();
      const aviso = zonaPintada.getByRole("note", { name: "Próximamente" });
      await expect(aviso, clave).toHaveCount(1);
      await expect(aviso, clave).toBeVisible();
      await expect(zonaPintada.locator("input, select, textarea"), clave).toHaveCount(0);
      // One empty row in each list, in every tab.
      const listas = elementosDe(pantalla).filter((e) => "tabla" in e && e.columnas.length > 0);
      await expect(zonaPintada.locator("tbody tr"), clave).toHaveCount(listas.length);
      for (const pestana of pantalla.pestanas ?? []) {
        await zonaPintada.getByRole("tab", { name: pestana.titulo, exact: true }).click();
        await expect(
          zonaPintada.getByRole("tabpanel", { name: pestana.titulo, exact: true }),
          clave,
        ).toBeVisible();
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${clave} a ${ancho}`,
      ).toBeLessThanOrEqual(ancho);
      await captura(page, "PD03", `-${clave}-${ancho}`);
    }
  }
  expect([...pedidas].filter((r) => !/\/(me|marco|healthz|avisos)$/.test(r))).toEqual([]);
});

test(`${titulo("PD04")} [HPS-071/abrir-la-ayuda-de-la-pantalla]`, async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const { url } = await abrir(ADMIN);

  // Every action opens its screen, which says what it was opened for and marks it.
  for (const pendiente of PENDIENTES) {
    const ruta = rutaDePendiente(pendiente.clave);
    const clave = DESTINOS[pendiente.clave]?.pantalla;
    if (!ruta || !clave) continue;
    await page.goto(`${url}/hps${ruta}`);
    const zonaPintada = pintada(page, clave);
    await expect(zonaPintada.getByRole("note", { name: "Próximamente" }), ruta).toContainText(
      `Aquí estará: ${pendiente.nombre}`,
    );
    if (DESTINOS[pendiente.clave]?.marca?.length) {
      await expect(zonaPintada.getByText("Señalado", { exact: true }).first(), ruta).toBeVisible();
    }
  }

  // By the same way as in the office tool: the menu, a button of the screen and its window.
  await page.goto(`${url}/hps/`);
  await page.getByRole("tab", { name: "Solicitudes", exact: true }).click();
  await page.getByRole("link", { name: "Bandeja general Próximamente" }).first().click();
  await page.getByRole("link", { name: "Editar/Ver · Solicitud de alta" }).click();
  const titular = page.getByRole("heading", { name: "Solicitud de alta", level: 1 });
  await expect(titular).toBeFocused();

  // The help of this same screen.
  await page.getByRole("button", { name: "Ayuda de esta pantalla" }).click();
  await expect(page.locator("#panel-ayuda-contextual")).toContainText(
    "Lo que todavía no está disponible",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#panel-ayuda-contextual")).toHaveCount(0);

  // The tabs with the keyboard.
  const pestana = (nombre: string) => page.getByRole("tab", { name: nombre, exact: true });
  await pestana("Datos").focus();
  await page.keyboard.press("ArrowRight");
  await expect(pestana("Fechas")).toBeFocused();
  await expect(pestana("Fechas")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(pestana("Datos")).toHaveAttribute("aria-selected", "true");

  // A window opens over the screen; Esc and its button return to it.
  const ventana = page.getByRole("dialog", { name: "Cambio de tipo" });
  for (const cerrar of [
    () => page.keyboard.press("Escape"),
    () => ventana.getByRole("button", { name: "Cerrar" }).last().click(),
  ]) {
    await page.getByRole("link", { name: "Cambio de Tipo" }).click();
    await expect(ventana).toBeVisible();
    await cerrar();
    await expect(ventana).toHaveCount(0);
    await expect(titular).toBeVisible();
  }
  await page.getByRole("link", { name: "Volver a Solicitudes" }).click();
  await expect(page.getByRole("heading", { name: "Solicitudes", level: 1 })).toBeVisible();

  // A button that does nothing asks nothing of the server and stays.
  const antes = page.url();
  await page.getByRole("button", { name: "Ver Logs" }).press("Enter");
  expect(page.url()).toBe(antes);
  await captura(page, "PD04");
});

test(titulo("PD05"), async ({ page, abrir }) => {
  test.setTimeout(120_000);
  const { url } = await abrir(CALIDAD);
  for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
    await page.goto(`${url}/hps${rutaDe(clave)}`);
    if (!loVe("calidad", pantalla)) {
      await expect(page.getByText("No se ha encontrado esta pantalla."), clave).toBeVisible();
      await expect(page.locator(".pp, dialog"), clave).toHaveCount(0);
      continue;
    }
    const zonaPintada = pintada(page, clave);
    await expect(zonaPintada.getByRole("note", { name: "Próximamente" }), clave).toBeVisible();
    const suyos = elementosDe(pantalla).filter((e) => "boton" in e && loVe("calidad", e));
    await expect(zonaPintada.locator(".pp-botones .btn"), clave).toHaveCount(suyos.length);
  }
  await page.goto(`${url}/hps/personal`);
  await expect(page.locator(".pp")).toContainText("Detalle Usuario SICA");
  await expect(page.locator(".pp")).not.toContainText("Pasar a Histórico");
  await captura(page, "PD05");
});
