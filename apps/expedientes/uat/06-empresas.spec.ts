import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

const dialogo = (page: Page) => page.getByRole("dialog");
const franja = (page: Page) => page.locator(".fs-live");
const cuenta = (page: Page) => page.locator(".fs-pane-title .badge");
const buscador = (page: Page) => page.getByLabel("Buscar empresa por nombre, CIF o nemotécnico");
const resultados = (page: Page) => page.getByRole("list", { name: "Empresas encontradas" });
const organo = (page: Page) => page.locator('[data-destino="raiz"]');
const huecos = (page: Page) => page.locator("[data-hueco]");
const comoPrincipal = (page: Page) =>
  page
    .locator('[data-hueco="raiz"]')
    .filter({ hasText: "Colocar aquí como contratista principal" });
const tarjeta = (page: Page, texto: string) => page.locator(".fi-nodo", { hasText: texto }).first();

const btnQuitar = (page: Page) => page.getByRole("button", { name: "Quitar de expediente" });
const btnMover = (page: Page) => page.getByRole("button", { name: "Mover", exact: true });
const btnDetalle = (page: Page) => page.getByRole("button", { name: "Ver detalle" });

test(`${titulo("U29")} [EXP-107/arbol-de-la-cadena-de-contratacion] [EXP-108/lista-al-editar] [EXP-109/anadir-una-empresa-a-la-cadena-de-contratacion]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 3, "suministradores");
  await expect(cuenta(page)).toHaveText("1 empresa");
  await expect(buscador(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo suministrador" })).toBeEnabled();

  await buscador(page).fill("Duero");
  await expect(resultados(page).getByRole("listitem")).toHaveCount(1);
  await expect(resultados(page)).toContainText("A99000007");
  await foto(page, "U29", "busqueda-duero");

  // «Limpiar» y pastilla «Nuestras Empresas» filtran por las empresas del grupo.
  await page.getByRole("button", { name: "Limpiar" }).click();
  await expect(buscador(page)).toHaveValue("");
  await page.getByRole("button", { name: "Nuestras Empresas" }).click();
  await expect(resultados(page).getByRole("listitem")).toHaveCount(1);
  await expect(resultados(page)).toContainText("UDIN");
  await expect(resultados(page)).toContainText("Empresa del grupo");
  await foto(page, "U29", "nuestras-empresas");

  await page.getByRole("button", { name: "Todas" }).click();
  await buscador(page).fill("Duero");
  const filaDuero = resultados(page)
    .getByRole("listitem")
    .filter({ hasText: "Comunicaciones Tácticas del Duero, S.L." });
  await expect(filaDuero).toBeVisible();

  // Arrastre directo desde el catálogo derecho al Órgano de contratación.
  await filaDuero.dragTo(organo(page));
  await expect(page.locator(".fi-uh")).toContainText("UTE · OSE + CTD");
  await expect(
    page.getByRole("list", { name: "Contratistas principales" }).locator(".fi-nodo"),
  ).toHaveCount(2);
  await expect(cuenta(page)).toHaveText("2 empresas");
  await expect(franja(page)).toContainText("CTD añadida como contratista principal.");
  await foto(page, "U29", "empresa-colocada");
});

test(`${titulo("U30")} [EXP-197/cambiar-una-empresa-de-sitio-en-la-cadena]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 12, "suministradores");
  await expect(tarjeta(page, "SIMED")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Suministradores de SIMED" }).locator(".fi-nodo"),
  ).toContainText("CTD");
  await expect(btnQuitar(page)).toBeDisabled();
  await expect(btnMover(page)).toBeDisabled();
  await expect(btnDetalle(page)).toBeDisabled();
  await foto(page, "U30", "arbol-inicial");

  // Seleccionar CTD activa la barra inferior y permite ver su detalle.
  await tarjeta(page, "CTD").click();
  await expect(btnQuitar(page)).toBeEnabled();
  await expect(btnMover(page)).toBeEnabled();
  await expect(btnDetalle(page)).toBeEnabled();
  await btnDetalle(page).click();
  await expect(dialogo(page).getByRole("heading")).toHaveText("Edición de empresa");
  await expect(dialogo(page).getByLabel("Nombre")).toHaveValue(
    "Comunicaciones Tácticas del Duero, S.L.",
  );
  await expect(dialogo(page).getByLabel("Nemotécnico")).toHaveValue("CTD");
  await expect(dialogo(page).getByLabel("CIF")).toHaveValue("A99000007");
  await foto(page, "U30", "detalle-empresa");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo(page)).toHaveCount(0);

  // Mover CTD a contratista principal.
  await btnMover(page).click();
  await expect(franja(page)).toContainText("Mover CTD: elija una posición del árbol.");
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

  await tarjeta(page, "MPS").click();
  await btnMover(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "MPS no tiene otra posición a la que moverse.",
  );
  await expect(huecos(page)).toHaveCount(0);

  // También se rechaza el arrastre directo sobre su dependiente.
  await tarjeta(page, "MPS").dragTo(tarjeta(page, "SIMED"));
  await expect(page.getByRole("alert")).toContainText("No puede depender de sí misma");
  await expect(
    page.getByRole("list", { name: "Suministradores de MPS" }).locator(".fi-nodo"),
  ).toContainText("SIMED");
  await foto(page, "U31", "sin-posiciones");
});

test(titulo("U32"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 71, "suministradores");
  await expect(page.locator(".fi-nodo")).toHaveCount(1);
  await expect(page.locator(".fi-nodo")).toContainText("MPS");
  await foto(page, "U32", "arbol-inicial");

  await buscador(page).fill("Munición");
  const filaMps = resultados(page)
    .getByRole("listitem")
    .filter({ hasText: "Munición y Pirotecnia del Sur, S.A." });
  await expect(filaMps).toBeVisible();

  // Arrastrar sobre el Órgano donde ya está MPS rechaza el duplicado.
  await filaMps.dragTo(organo(page));
  await expect(page.getByRole("alert")).toContainText("Ya existe en este nivel");
  await expect(page.locator(".fi-nodo")).toHaveCount(1);

  // Al usar «Colocar» con teclado/clic, solo ofrece colocarla bajo MPS y no en la raíz.
  await filaMps.getByRole("button", { name: /Colocar/ }).click();
  await expect(huecos(page)).toHaveCount(1);
  await expect(page.locator('[data-hueco="nodo"]')).toHaveAttribute(
    "aria-label",
    "Colocar aquí como suministrador de MPS",
  );
  await expect(page.locator('[data-hueco="raiz"]')).toHaveCount(0);
  await foto(page, "U32", "solo-suministrador");
  await franja(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(huecos(page)).toHaveCount(0);
  await expect(page.locator(".fi-nodo")).toHaveCount(1);
});

test(`${titulo("U33")} [EXP-111/quitar-de-expediente]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 97, "suministradores");
  await expect(
    page.getByRole("list", { name: "Suministradores de VBC" }).locator(".fi-nodo"),
  ).toContainText("TSOL");
  await organo(page).click();
  await expect(btnQuitar(page)).toBeDisabled();
  await foto(page, "U33", "arbol-inicial");

  await tarjeta(page, "VBC").click();
  await btnQuitar(page).click();
  await expect(page.getByRole("alert")).toContainText(
    "Tiene dependencias: mueva o quite antes sus suministradores.",
  );
  await expect(dialogo(page)).toHaveCount(0);
  await foto(page, "U33", "vbc-con-dependencias");

  await tarjeta(page, "TSOL").click();
  await btnQuitar(page).click();
  await expect(dialogo(page).getByRole("heading")).toHaveText("¿Quitar TSOL del expediente?");
  await expect(dialogo(page)).toContainText(
    "Se quitará Tecnología y Soluciones Ibérica, S.A. de este expediente, donde figura como suministrador de VBC. La empresa sigue en el catálogo.",
  );
  await foto(page, "U33", "confirmar-quitar-tsol");
  await dialogo(page).getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(page.locator(".fi-nodo", { hasText: "TSOL" })).toHaveCount(0);
  await expect(cuenta(page)).toHaveText("1 empresa");
  await foto(page, "U33", "tsol-quitada");

  await tarjeta(page, "VBC").click();
  await btnQuitar(page).click();
  await dialogo(page).getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(page.getByText("Este expediente aún no tiene empresas.")).toBeVisible();
  await foto(page, "U33", "sin-empresas");
});
