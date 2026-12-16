import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

const dialogo = (page: Page) => page.getByRole("dialog");
const estado = (page: Page) => page.locator(".fi-colocando");
const cuenta = (page: Page) => page.locator(".fi-barra h2 .badge");
const buscador = (page: Page) => page.getByLabel("Buscar empresa por nombre, CIF o nemotécnico");
const resultados = (page: Page) => page.getByRole("list", { name: "Empresas encontradas" });
const huecos = (page: Page) => page.locator(".fi-hueco");
const comoPrincipal = (page: Page) =>
  huecos(page).filter({ hasText: "Colocar aquí como contratista principal" });

test(titulo("U29"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 3, "suministradores");
  await expect(cuenta(page)).toHaveText("1 empresa");
  await page.getByRole("button", { name: "Añadir empresa" }).click();
  await buscador(page).fill("Duero");
  await expect(resultados(page).getByRole("listitem")).toHaveCount(1);
  await expect(resultados(page)).toContainText("A99000007");
  await foto(page, "U29", "busqueda-duero");
  // «Nuestras Empresas» filtra por las empresas del grupo.
  await buscador(page).fill("");
  await page.getByLabel("Nuestras Empresas").check();
  await expect(resultados(page).getByRole("listitem")).toHaveCount(1);
  await expect(resultados(page)).toContainText("UDIN · UTE Defensa Integrada Norte");
  await expect(resultados(page)).toContainText("Empresa del grupo");
  await foto(page, "U29", "nuestras-empresas");
  await page.getByLabel("Nuestras Empresas").uncheck();
  await buscador(page).fill("Duero");
  await resultados(page)
    .getByRole("button", { name: /Comunicaciones Tácticas del Duero, S\.L\./ })
    .click();
  await expect(estado(page)).toContainText("Añadir CTD: elija una posición del árbol.");
  await expect(comoPrincipal(page)).toHaveCount(1);
  await expect(comoPrincipal(page)).toContainText("Formará una UTE con: OSE");
  await foto(page, "U29", "posicion-ofrecida");
  await comoPrincipal(page).click();
  await expect(page.locator(".fi-uh")).toContainText("UTE · OSE + CTD");
  await expect(
    page.getByRole("list", { name: "Contratistas principales" }).locator(".fi-nodo"),
  ).toHaveCount(2);
  await expect(cuenta(page)).toHaveText("2 empresas");
  await foto(page, "U29", "empresa-colocada");
});

test(titulo("U30"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 12, "suministradores");
  await expect(page.locator(".fi-nodo", { hasText: "SIMED" }).first()).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Suministradores de SIMED" }).locator(".fi-nodo"),
  ).toContainText("CTD");
  await foto(page, "U30", "arbol-inicial");
  await page.getByRole("button", { name: "Mover CTD" }).click();
  await expect(estado(page)).toContainText("Mover CTD: elija una posición del árbol.");
  await expect(comoPrincipal(page)).toHaveCount(1);
  await expect(comoPrincipal(page)).toContainText("Formará una UTE con: SIMED");
  await foto(page, "U30", "posicion-ofrecida");
  await comoPrincipal(page).click();
  await expect(page.locator(".fi-uh")).toContainText("UTE · SIMED + CTD");
  await expect(
    page.getByRole("list", { name: "Contratistas principales" }).locator(".fi-nodo"),
  ).toHaveCount(2);
  await expect(page.getByRole("list", { name: /^Suministradores de/ })).toHaveCount(0);
  await foto(page, "U30", "empresa-movida");
});

test(titulo("U31"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 5, "suministradores");
  await expect(
    page.getByRole("list", { name: "Suministradores de MPS" }).locator(".fi-nodo"),
  ).toContainText("SIMED");
  await foto(page, "U31", "arbol-inicial");
  await page.getByRole("button", { name: "Mover MPS" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "MPS no tiene otra posición a la que moverse.",
  );
  await expect(huecos(page)).toHaveCount(0);
  await foto(page, "U31", "sin-posiciones");
});

test(titulo("U32"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 71, "suministradores");
  await expect(page.locator(".fi-nodo")).toHaveCount(1);
  await expect(page.locator(".fi-nodo")).toContainText("MPS");
  await foto(page, "U32", "arbol-inicial");
  await page.getByRole("button", { name: "Añadir empresa" }).click();
  await buscador(page).fill("Munición");
  await resultados(page)
    .getByRole("button", { name: /Munición y Pirotecnia del Sur, S\.A\./ })
    .click();
  await expect(huecos(page)).toHaveCount(1);
  await expect(huecos(page)).toContainText("Colocar aquí como suministrador de MPS");
  await expect(
    page.getByRole("button", { name: /Colocar aquí como contratista principal/ }),
  ).toHaveCount(0);
  await foto(page, "U32", "solo-suministrador");
  await estado(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(huecos(page)).toHaveCount(0);
  await expect(page.locator(".fi-nodo")).toHaveCount(1);
});

test(titulo("U33"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 97, "suministradores");
  await expect(
    page.getByRole("list", { name: "Suministradores de VBC" }).locator(".fi-nodo"),
  ).toContainText("TSOL");
  await expect(page.locator(".fi-org").getByRole("button")).toHaveCount(0);
  await foto(page, "U33", "arbol-inicial");

  await page.getByRole("button", { name: "Quitar VBC" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Tiene dependencias: mueva o quite antes sus suministradores.",
  );
  await expect(dialogo(page)).toHaveCount(0);
  await foto(page, "U33", "vbc-con-dependencias");

  await page.getByRole("button", { name: "Quitar TSOL" }).click();
  await expect(dialogo(page).getByRole("heading")).toHaveText("¿Quitar TSOL del expediente?");
  await expect(dialogo(page)).toContainText(
    "Se quitará Tecnología y Soluciones Ibérica, S.A. de este expediente, donde figura como suministrador de VBC. La empresa sigue en el catálogo.",
  );
  await foto(page, "U33", "confirmar-quitar-tsol");
  await dialogo(page).getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(page.locator(".fi-nodo", { hasText: "TSOL" })).toHaveCount(0);
  await expect(cuenta(page)).toHaveText("1 empresa");
  await foto(page, "U33", "tsol-quitada");

  await page.getByRole("button", { name: "Quitar VBC" }).click();
  await dialogo(page).getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(page.getByText("Este expediente aún no tiene empresas.")).toBeVisible();
  await foto(page, "U33", "sin-empresas");
});
