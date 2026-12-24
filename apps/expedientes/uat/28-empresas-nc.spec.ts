import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de NC-1 (uat/datos/casos-empresas.json, casos MU36 a MU40): «Actualizar para informe» (EXP-074) y «Quitar de
 * Expediente» (EXP-111) en la ficha, sobre los expedientes UAT-NC-01 a UAT-NC-08 (99730-99737) de
 * uat/datos/preparacion-empresas.sql. Lo que queda en las no conformidades no se ve en la interfaz: lo comprueban
 * los casos de desarrollo MD14 a MD21 (uat/29-empresas-nc-desarrollo.spec.ts).
 */

test.beforeAll(() => aplicarPreparacion("preparacion-empresas.sql"));

const INFORME = 99732;
const QUITAR = 99731;
const TEXTO = "Datos del expediente actualizados para el informe.";
const boton = (page: Page) => page.getByRole("button", { name: "Actualizar para informe" });

async function verComo(page: Page, actuar: boolean) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const motivo = page.getByRole("dialog");
  await motivo.getByLabel("Motivo").fill("Prueba UAT de NC-1");
  await motivo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  if (!actuar) return;
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo para actuar").fill("Actualizar para informe una ficha");
  await dlg.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
}

test(titulo("MU36"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, INFORME);
  await expect(boton(page)).toBeVisible();
  await expect(page.getByText(TEXTO)).toHaveCount(0);
  await foto(page, "MU36", "boton-en-la-cabecera");
  await boton(page).click();
  await expect(page.getByText(TEXTO)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-UAT-NC-03");
  await foto(page, "MU36", "actualizado-para-el-informe");
});

test(titulo("MU37"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, INFORME);
  await expect(page.getByRole("link", { name: "Volver a la bandeja" })).toBeVisible();
  await expect(boton(page)).toHaveCount(0);
  await foto(page, "MU37", "tecnico-sin-boton");
});

test(titulo("MU38"), async ({ page }) => {
  await verComo(page, false);
  await abrirFicha(page, INFORME);
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await expect(boton(page)).toHaveCount(0);
  await foto(page, "MU38", "ver-como-sin-boton");
});

test(titulo("MU39"), async ({ page }) => {
  await verComo(page, true);
  await abrirFicha(page, INFORME);
  await expect(boton(page)).toBeVisible();
  await boton(page).click();
  await expect(page.getByText(TEXTO)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con tu usuario",
  );
  await foto(page, "MU39", "actuando-como-actualizado");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("MU40"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, QUITAR, "suministradores");
  const cuenta = page.locator(".fs-pane-title .badge");
  await expect(cuenta).toHaveText("2 empresas");
  const beta = page.getByRole("button", { name: "UNC31 · UAT NC beta" });
  await expect(beta).toBeVisible();
  await foto(page, "MU40", "arbol-con-la-ute");
  await beta.click();
  await page.getByRole("button", { name: "Quitar de expediente" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByRole("heading")).toHaveText("¿Quitar UNC31 del expediente?");
  await foto(page, "MU40", "confirmar-quitar");
  await dialogo.getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(page.locator(".fs-live")).toContainText("UNC31 quitada del expediente.");
  await expect(cuenta).toHaveText("1 empresa");
  await expect(beta).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await foto(page, "MU40", "empresa-quitada");
});
