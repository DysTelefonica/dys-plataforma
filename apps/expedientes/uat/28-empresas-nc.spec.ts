import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de NC-1 (uat/datos/casos-empresas.json, caso MU40): «Quitar de Expediente» (EXP-111) en la ficha, sobre
 * los expedientes UAT-NC-01 a UAT-NC-08 (99730-99737) de uat/datos/preparacion-empresas.sql. Lo que queda en las
 * no conformidades no se ve en la interfaz: lo comprueban los casos de desarrollo MD14 a MD21
 * (uat/29-empresas-nc-desarrollo.spec.ts).
 */

test.beforeAll(() => aplicarPreparacion("preparacion-empresas.sql"));

const QUITAR = 99731;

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
