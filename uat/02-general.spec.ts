import { abrirFicha, expect, foto, iniciarSesion, test, titulo, valorCampo } from "./ayudas";

const cabecera = (page: import("@playwright/test").Page) => page.locator(".fi-titulo");
const editar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Editar", exact: true }).click();
const registrar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const cancelar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Cancelar", exact: true }).click();
const alerta = (page: import("@playwright/test").Page) => page.getByRole("alert");
const campoTitulo = (page: import("@playwright/test").Page) =>
  page.getByLabel("Título", { exact: true });

test(titulo("U05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 46);
  await editar(page);
  await campoTitulo(page).fill("Soporte logístico de simuladores UAT registrado");
  await foto(page, "U05", "titulo-editado");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Editar", exact: true })).toBeVisible();
  await foto(page, "U05", "expediente-registrado");
  await page.reload();
  await expect(cabecera(page)).toHaveText("Soporte logístico de simuladores UAT registrado");
  await expect(valorCampo(page, "Título")).toHaveText(
    "Soporte logístico de simuladores UAT registrado",
  );
  await expect(page.locator(".fi-marcas .badge").first()).toContainText("Cerrado");
  await foto(page, "U05", "tras-recargar");
});

test(titulo("U06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 62);
  await editar(page);
  await registrar(page);
  await expect(alerta(page)).toContainText("Ningún cambio que guardar");
  await expect(page.getByRole("button", { name: "Registrar", exact: true })).toBeVisible();
  await foto(page, "U06", "ningun-cambio");
});

test(titulo("U07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 62);
  const original =
    "Mantenimiento integral de simuladores de entrenamiento de tripulaciones para unidades de la Fuerza Conjunta";
  await expect(cabecera(page)).toHaveText(original);
  await editar(page);
  await campoTitulo(page).fill("");
  await registrar(page);
  await expect(alerta(page)).toContainText("El título del expediente es obligatorio");
  await foto(page, "U07", "titulo-vacio");
  await campoTitulo(page).fill("   ");
  await registrar(page);
  await expect(alerta(page)).toContainText("El título del expediente es obligatorio");
  await foto(page, "U07", "tres-espacios");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText(original);
  await expect(valorCampo(page, "Título")).toHaveText(original);
  await foto(page, "U07", "titulo-original");
});

test(titulo("U08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 70);
  await editar(page);
  await campoTitulo(page).fill("  Título UAT con espacios  ");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(cabecera(page)).toHaveText("Título UAT con espacios");
  await foto(page, "U08", "primer-registro");
  await editar(page);
  // Con los espacios recortados, el campo parte de «Título UAT con espacios».
  await expect(campoTitulo(page)).toHaveValue("Título UAT con espacios");
  await campoTitulo(page).fill(
    "  Soporte logístico de vehículos de combate sobre ruedas 8x8 para la Armada  ",
  );
  await registrar(page);
  await expect(alerta(page)).toContainText("El Título ya existe en el Expediente ID: 71");
  await foto(page, "U08", "titulo-repetido");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText("Título UAT con espacios");
});

test(titulo("U09"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 76);
  await editar(page);
  await campoTitulo(page).fill("L'Oréal UAT");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(alerta(page)).toHaveCount(0);
  await expect(cabecera(page)).toHaveText("L'Oréal UAT");
  await foto(page, "U09", "titulo-con-comilla");
});

test(titulo("U10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 77);
  const original = ((await cabecera(page).textContent()) ?? "").trim();
  await editar(page);
  await campoTitulo(page).fill(
    "Modernización de munición de artillería de 155 mm para las bases de la Península",
  );
  await registrar(page);
  await expect(alerta(page)).toContainText("El Título ya existe en el Expediente ID: 97");
  await foto(page, "U10", "titulo-repetido");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText(original);
  await foto(page, "U10", "titulo-sin-cambios");
});

test(titulo("U11"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 12);
  await editar(page);
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveValue("Lote");
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("N.º de lote")).toBeVisible();
  await foto(page, "U11", "lote");
  await cancelar(page);
  await abrirFicha(page, 1);
  await editar(page);
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveValue("Acuerdo Marco");
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("N.º de lote")).toHaveCount(0);
  await expect(page.getByLabel("N.º de basado")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rellenar" })).toHaveCount(0);
  await foto(page, "U11", "acuerdo-marco");
});

test(titulo("U12"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const avisos = page.locator(".fi-aviso");

  await abrirFicha(page, 14);
  await editar(page);
  await page.getByLabel("N.º de lote").selectOption({ label: "02" });
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveCount(0);
  await foto(page, "U12", "lote-14-sin-avisos");

  await abrirFicha(page, 17);
  await editar(page);
  await page.getByLabel("N.º de lote").selectOption({ label: "02" });
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveText("El número ya ha sido usado para el Expediente : 24/0014");
  await foto(page, "U12", "lote-17-con-aviso");

  await abrirFicha(page, 14);
  await editar(page);
  await page.getByLabel("Observaciones").fill("UAT sin cambio de número");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveCount(0);
  await foto(page, "U12", "lote-14-sin-aviso-propio");
});
