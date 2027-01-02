import type { Page } from "@playwright/test";
import { abrirFicha, expect, fila, foto, iniciarSesion, test, titulo } from "./ayudas";

const filas = (page: Page) => page.locator(".fi-tabla tbody tr");
const descripcion = (page: Page) => page.getByLabel("Descripción", { exact: true });
const fecha = (page: Page) => page.getByLabel("Fecha", { exact: true });
const fin = (page: Page) => page.getByLabel("Fin de garantía", { exact: true });
const importe = (page: Page) => page.getByLabel("Importe (€)", { exact: true });
const anadir = (page: Page) => page.getByRole("button", { name: "Añadir hito" }).click();
const alerta = (page: Page) => page.getByRole("alert");
const dialogo = (page: Page) => page.getByRole("dialog");

test(`${titulo("U17")} [EXP-118/anadir-un-hito] [EXP-247/consultar-los-hitos-del-expediente]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 40, "hitos");
  await expect(filas(page)).toHaveCount(2);
  await descripcion(page).fill("Hito UAT 1");
  await fecha(page).fill("2027-03-01");
  await fin(page).fill("2028-03-01");
  await importe(page).fill("1.234,56");
  await foto(page, "U17", "formulario-relleno");
  await anadir(page);
  await expect(page.getByText("Hito guardado.")).toBeVisible();
  await expect(filas(page)).toHaveCount(3);
  const nueva = filas(page).nth(2);
  const celdas = nueva.locator("td");
  await expect(celdas.nth(0)).toHaveText("Hito UAT 1");
  await expect(celdas.nth(1)).toHaveText("01/03/2027");
  await expect(celdas.nth(2)).toHaveText("01/03/2028");
  await expect(celdas.nth(3)).toHaveText(/^1234,56\s*€$/);
  for (const campo of [descripcion, fecha, fin, importe]) await expect(campo(page)).toHaveValue("");
  await foto(page, "U17", "hito-anadido");

  // El punto es de millares: «1.234» se guarda como 1234.
  await descripcion(page).fill("Hito UAT millares");
  await fecha(page).fill("2027-03-02");
  await importe(page).fill("1.234");
  await anadir(page);
  await expect(filas(page)).toHaveCount(4);
  await expect(fila(page, "Hito UAT millares").locator("td").nth(3)).toHaveText(/^1234,00\s*€$/);
  await foto(page, "U17", "punto-de-millares");
});

test(titulo("U18"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 40, "hitos");
  const antes = await filas(page).allInnerTexts();
  await descripcion(page).fill("Sin fecha");
  await anadir(page);
  await expect(alerta(page)).toContainText("La fecha del hito es obligatoria");
  await foto(page, "U18", "sin-fecha");
  await descripcion(page).fill("");
  await fecha(page).fill("2027-04-01");
  await anadir(page);
  await expect(alerta(page)).toContainText("La Descripción del hito es obligatoria");
  await foto(page, "U18", "sin-descripcion");
  await fecha(page).fill("");
  await anadir(page);
  await expect(alerta(page)).toContainText("La fecha del hito es obligatoria");
  await foto(page, "U18", "ambos-vacios");
  expect(await filas(page).allInnerTexts()).toEqual(antes);
});

test(titulo("U19"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 12, "hitos");
  const antiguo = fila(page, "Pruebas de aceptación en fábrica");
  await expect(antiguo).toContainText("04/07/2025");
  await expect(antiguo.locator("td").nth(2)).not.toHaveText("—");
  await expect(antiguo.locator("td").nth(3)).not.toHaveText("—");
  const finAntiguo = await antiguo.locator("td").nth(2).textContent();
  const importeAntiguo = await antiguo.locator("td").nth(3).textContent();
  await foto(page, "U19", "hito-antiguo");
  await descripcion(page).fill("Hito UAT sustituto");
  await fecha(page).fill("2025-07-04");
  await anadir(page);
  const aviso = dialogo(page);
  await expect(aviso.getByRole("heading")).toHaveText("¿Sustituir los hitos del 04/07/2025?");
  await expect(aviso).toContainText(
    "Ya hay un hito con esa fecha en este expediente. Se eliminará y se guardará el nuevo en su lugar.",
  );
  const sustituidos = aviso.locator("tbody tr");
  await expect(aviso.locator("th")).toHaveText(["Descripción", "Fin de garantía", "Importe"]);
  await expect(sustituidos.locator("td")).toHaveText([
    "Pruebas de aceptación en fábrica",
    finAntiguo ?? "",
    importeAntiguo ?? "",
  ]);
  await foto(page, "U19", "aviso-sustituir");
  await aviso.getByRole("button", { name: "Cancelar" }).click();
  await expect(aviso).toHaveCount(0);
  await expect(antiguo).toHaveCount(1);
  await expect(fila(page, "Hito UAT sustituto")).toHaveCount(0);
  await foto(page, "U19", "tras-cancelar");
  await anadir(page);
  await dialogo(page).getByRole("button", { name: "Sustituir" }).click();
  await expect(page.getByText("Hito guardado.")).toBeVisible();
  await expect(antiguo).toHaveCount(0);
  const nuevo = fila(page, "Hito UAT sustituto");
  await expect(nuevo.locator("td").nth(1)).toHaveText("04/07/2025");
  await expect(nuevo.locator("td").nth(2)).toHaveText("—");
  await expect(nuevo.locator("td").nth(3)).toHaveText("—");
  await foto(page, "U19", "hito-sustituido");

  // Dos hitos ese día: la confirmación dice cuáles, también en una pantalla estrecha.
  const repetido = `Hito UAT repetido con una descripción larga ${"X".repeat(120)}`;
  await descripcion(page).fill("Hito UAT único");
  await fecha(page).fill("2025-08-08");
  await anadir(page);
  await expect(aviso).toContainText("Ya hay 2 hitos con esa fecha en este expediente.");
  await expect(sustituidos.locator("td:first-child")).toHaveText([repetido, repetido]);
  await expect(sustituidos.locator("td:nth-child(2)")).toHaveText(["08/08/2027", "—"]);
  await expect(sustituidos.locator("td:last-child")).toHaveText([/^1500,50\s*€$/, "—"]);
  await foto(page, "U19", "aviso-dos-hitos");
  const ventana = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 740 });
  const cuerpo = aviso.locator(".db");
  expect(await cuerpo.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(aviso.getByRole("button", { name: "Sustituir" })).toBeInViewport({ ratio: 1 });
  await foto(page, "U19", "aviso-dos-hitos-360");
  if (ventana) await page.setViewportSize(ventana);

  // Otra persona los cambia antes de responder: no se guarda nada y se vuelve a preguntar.
  const url = "/api/expedientes/12/hitos";
  expect((await page.request.delete(`${url}/2025-08-08`)).status()).toBe(204);
  const deOtra = {
    descripcion: "Hito UAT de otra persona",
    fecha: "2025-08-08",
    finGarantia: "2027-09-09",
    importe: 20,
  };
  expect((await page.request.post(url, { data: deOtra })).status()).toBe(204);
  await aviso.getByRole("button", { name: "Sustituir" }).click();
  await expect(aviso).toContainText("Los hitos de esa fecha han cambiado mientras confirmaba.");
  await expect(sustituidos.locator("td")).toHaveText([
    "Hito UAT de otra persona",
    "09/09/2027",
    /^20,00\s*€$/,
  ]);
  await expect(fila(page, "Hito UAT de otra persona")).toHaveCount(2);
  await expect(fila(page, "Hito UAT único")).toHaveCount(0);
  await foto(page, "U19", "vuelve-a-preguntar");
  await aviso.getByRole("button", { name: "Sustituir" }).click();
  await expect(page.getByText("Hito guardado.")).toBeVisible();
  await expect(fila(page, "Hito UAT de otra persona")).toHaveCount(0);
  await expect(fila(page, "Hito UAT único")).toHaveCount(1);
  await expect(fila(page, "Hito UAT con hora")).toHaveCount(1);
  await foto(page, "U19", "dos-hitos-sustituidos");

  // Otra persona añade uno en una fecha que en pantalla está libre: se pregunta, no se pide recargar.
  const otraFecha = { ...deOtra, fecha: "2025-10-10" };
  expect((await page.request.post(url, { data: otraFecha })).status()).toBe(204);
  await descripcion(page).fill("Hito UAT en fecha ocupada");
  await fecha(page).fill("2025-10-10");
  await anadir(page);
  await expect(aviso).toContainText("Ya hay un hito con esa fecha en este expediente.");
  await expect(sustituidos.locator("td:first-child")).toHaveText(["Hito UAT de otra persona"]);
  await expect(page.getByText("Esta pantalla está desactualizada")).toHaveCount(0);
  await foto(page, "U19", "fecha-ocupada-entre-tanto");
  await aviso.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "Hito UAT de otra persona")).toHaveCount(1);
  await expect(fila(page, "Hito UAT en fecha ocupada")).toHaveCount(0);
});

test(titulo("U20"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 40, "hitos");
  const antes = await filas(page).allInnerTexts();
  await descripcion(page).fill("Importe erróneo");
  await fecha(page).fill("2027-05-01");
  for (const mal of ["abc", "1234.56"]) {
    await importe(page).fill(mal);
    await anadir(page);
    await expect(alerta(page)).toContainText(
      "El importe no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
    );
    await foto(page, "U20", mal === "abc" ? "importe-erroneo" : "punto-mal-puesto");
  }
  expect(await filas(page).allInnerTexts()).toEqual(antes);
  await page.reload();
  await expect(filas(page)).toHaveCount(antes.length);
  await expect(fila(page, "Importe erróneo")).toHaveCount(0);
});

test(`${titulo("U21")} [EXP-119/eliminar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 75, "hitos");
  await fila(page, "Puesta en servicio")
    .getByRole("button", { name: /^Eliminar/ })
    .click();
  await expect(dialogo(page).getByRole("heading")).toHaveText(
    "¿Eliminar los hitos del 15/07/2026?",
  );
  await expect(dialogo(page)).toContainText(
    "Se eliminará el hito «Puesta en servicio» de este expediente.",
  );
  await foto(page, "U21", "confirmar-hito-sin-hora");
  await dialogo(page).getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.getByText("Hito eliminado.")).toBeVisible();
  await expect(page.getByText("Este expediente no tiene hitos.")).toBeVisible();
  await foto(page, "U21", "hito-eliminado");

  await abrirFicha(page, 84, "hitos");
  await fila(page, "Recepción definitiva")
    .getByRole("button", { name: /^Eliminar/ })
    .click();
  await expect(dialogo(page).getByRole("heading")).toHaveText(
    "¿Eliminar los hitos del 13/03/2025 a las 10:30:00?",
  );
  await foto(page, "U21", "confirmar-hito-con-hora");
  await dialogo(page).getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.getByText("Hito eliminado.")).toBeVisible();
  await expect(fila(page, "Recepción definitiva")).toHaveCount(0);
  await foto(page, "U21", "hito-con-hora-eliminado");
});
