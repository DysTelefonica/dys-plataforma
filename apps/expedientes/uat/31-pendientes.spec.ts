import { readFileSync } from "node:fs";
import { elementosDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import type { Page } from "@playwright/test";
import { DESTINOS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos";
import { type Lugar, PENDIENTES } from "../src/web/pendientes/lista";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

/*
 * UAT of what the web does not have yet (uat/datos/casos-pendientes.json, cases PU*): each action in its place and
 * the screens painted from the Access. It only reads; the record 134 is linked to E2E by preparacion-busqueda.sql.
 */

const PANTALLAS: Pantallas = JSON.parse(
  readFileSync(new URL("../src/web/pendientes/pantallas.json", import.meta.url), "utf8"),
);

/** Where a person has to go to see it. */
const DIRECCION: Record<Lugar, string> = {
  menu: "/",
  inicio: "/",
  busqueda: "/expedientes",
  "busqueda-tecnica": "/expedientes/tecnico",
  entidades: "/entidades/comerciales",
  ficha: "/expedientes/134",
  "ficha-general": "/expedientes/134",
  "ficha-empresas": "/expedientes/134?pestana=suministradores",
};

const anunciado = (page: Page, clave: string) =>
  page.locator(`button[data-pendiente="${clave}"], [data-pendiente="${clave}"] > a`);

/** Everything announced in the places of the role is where a person would look for it, and does nothing harmful. */
async function comprobarAnunciados(page: Page, visibles: typeof PENDIENTES) {
  let abierta = "";
  for (const { clave, lugar, nombre } of visibles) {
    if (DIRECCION[lugar] !== abierta) {
      abierta = DIRECCION[lugar];
      await page.goto(abierta);
    }
    const boton = anunciado(page, clave);
    await expect(boton, clave).toBeVisible();
    await expect(boton, clave).toContainText(nombre);
    await expect(boton, clave).toContainText("Próximamente");
    const ruta = rutaDePendiente(clave);
    if (ruta) {
      await expect(boton, clave).toHaveAttribute("href", ruta);
      continue;
    }
    await expect(boton, clave).toHaveAttribute("aria-disabled", "true");
    await page.waitForLoadState("networkidle");
    const antes = page.url();
    const pedidas: string[] = [];
    const anotar = (r: { url: () => string }) => pedidas.push(r.url());
    page.on("request", anotar);
    await boton.focus();
    await expect(boton, clave).toBeFocused();
    await boton.press("Enter");
    page.off("request", anotar);
    expect(page.url(), clave).toBe(antes);
    expect(pedidas, clave).toEqual([]);
  }
}

const pintada = (page: Page, clave: string) =>
  PANTALLAS[clave]?.dialogo ? page.getByRole("dialog") : page.locator(".pp");

const sinDesbordar = async (page: Page, ancho: number, donde: string) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    donde,
  ).toBeLessThanOrEqual(ancho);

test(titulo("PU01"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const suyos = PENDIENTES.filter((p) => p.lugar !== "ficha-empresas");
  await comprobarAnunciados(page, suyos);

  // Who can change the companies already has the list.
  await page.goto(DIRECCION["ficha-empresas"]);
  await expect(page.getByLabel("Árbol de empresas del expediente")).toBeVisible();
  await expect(anunciado(page, "empresas-lista")).toHaveCount(0);

  // The evidence of each screen.
  for (const [nombre, ruta] of [
    ["inicio", "/"],
    ["entidades", "/entidades/comerciales"],
    ["busqueda", "/expedientes"],
    ["busqueda-tecnica", "/expedientes/tecnico"],
    ["ficha", "/expedientes/134"],
  ] as const) {
    await page.goto(ruta);
    await expect(page.getByRole("main").locator("[data-pendiente]").first()).toBeVisible();
    await foto(page, "PU01", nombre);
  }
});

test(titulo("PU02"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const pedidas = new Set<string>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/api/")) pedidas.add(pathname);
  });
  for (const ancho of [1366, 390]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      await page.goto(rutaDe(clave));
      const zona = pintada(page, clave);
      await expect(
        zona.getByRole("heading", { name: pantalla.titulo, exact: true }).first(),
        clave,
      ).toBeVisible();
      await expect(zona.getByRole("note", { name: "Próximamente" }), clave).toHaveCount(1);
      await expect(zona.locator("input, select, textarea"), clave).toHaveCount(0);
      // One empty row in each list.
      const listas = elementosDe(pantalla).filter((e) => "tabla" in e && e.columnas.length > 0);
      await expect(zona.locator("tbody tr"), clave).toHaveCount(listas.length);
      await sinDesbordar(page, ancho, `${clave} a ${ancho}`);
      await foto(page, "PU02", `${clave}-${ancho}`, { ancho });
    }
  }
  // It asks the server only for what the menu and the header show.
  expect([...pedidas].filter((r) => !/^\/api\/(me|tareas|avisos|healthz)$/.test(r))).toEqual([]);

  // Each action opens its screen, which says what it was opened for and marks it.
  await page.setViewportSize({ width: 1366, height: 768 });
  for (const { clave, nombre, lugar } of PENDIENTES) {
    const destino = DESTINOS[clave];
    if (!destino) continue;
    await page.goto(DIRECCION[lugar]);
    await anunciado(page, clave).click();
    const zona = pintada(page, destino.pantalla);
    await expect(zona.getByRole("note", { name: "Próximamente" })).toContainText(
      `Aquí estará: ${nombre}`,
    );
    await expect(zona.getByText("Señalado", { exact: true })).toHaveCount(
      destino.marca?.length ?? 0,
    );
  }

  // The help of this same screen.
  await page.getByRole("button", { name: "Ayuda de esta pantalla" }).click();
  await expect(page.locator("#panel-ayuda-contextual")).toContainText(
    "Lo que todavía no está disponible",
  );
  await page.keyboard.press("Escape");

  // A button that does nothing stays; the way out goes back to the catalogues.
  const antes = page.url();
  await page.getByRole("button", { name: "Alta de nuevo usuario" }).press("Enter");
  expect(page.url()).toBe(antes);
  await page.getByRole("link", { name: "Volver a Entidades" }).click();
  await expect(page).toHaveURL(/\/entidades\/\w+$/);
});

test(`${titulo("PU03")} [EXP-215/ver-el-ordinal-al-editar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 134);
  const anuncio = anunciado(page, "ordinal-e2e");
  await expect(anuncio).toBeVisible();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const ordinal = page.getByLabel("N.º de orden E2E", { exact: true });
  await expect(ordinal).toBeVisible();
  await expect(ordinal).toHaveAttribute("readonly", "");
  await expect(anuncio).toHaveCount(0);
  await foto(page, "PU03", "ordinal-al-editar");
});

test(`${titulo("PU04")} [EXP-009/ver-el-usuario]`, async ({ page }) => {
  for (const [cuenta, nombre, perfil] of [
    ["tramitadora", "Tramitadora 01", "Tramitación"],
    ["tecnico", "Consulta 01", "Consulta"],
  ] as const) {
    await iniciarSesion(page, cuenta);
    const cabecera = page.getByRole("banner");
    await expect(cabecera).toContainText(nombre);
    await expect(cabecera).toContainText(perfil);
    await expect(anunciado(page, "version")).toBeVisible();
    await foto(page, "PU04", cuenta);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  }
});

test(titulo("PU05"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await comprobarAnunciados(
    page,
    PENDIENTES.filter((p) => !p.roles || p.roles.includes("tecnico")),
  );
  await foto(page, "PU05", "empresas");
  await page.goto(DIRECCION.entidades);
  await expect(page.getByText("Solo para personas tramitadoras").first()).toBeVisible();
  await expect(anunciado(page, "usuarios-registrados")).toHaveCount(0);

  for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
    await page.goto(rutaDe(clave));
    const suyos = elementosDe(pantalla).filter((e) => "boton" in e && loVe("tecnico", e));
    await expect(pintada(page, clave).locator(".pp-botones .btn"), clave).toHaveCount(suyos.length);
  }
  await page.goto("/pantallas/usuarios-registrados");
  await expect(page.locator(".pp")).not.toContainText("Alta de nuevo usuario");
  await foto(page, "PU05", "usuarios-registrados");
  await page.goto("/pantallas/no-existe");
  await expect(page.getByText("No se ha encontrado esta pantalla.")).toBeVisible();
});
