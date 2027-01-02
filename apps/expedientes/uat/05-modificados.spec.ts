import type { Page } from "@playwright/test";
import { abrirFicha, expect, fila, foto, iniciarSesion, test, titulo } from "./ayudas";

const filas = (page: Page) => page.locator(".fi-tabla tbody tr");
const dialogo = (page: Page) => page.getByRole("dialog");
const alta = (page: Page) => page.locator(".fi-modificado-alta");
const numero = (c: Page | ReturnType<Page["locator"]>) => c.getByLabel("Nº", { exact: true });
const firma = (c: Page | ReturnType<Page["locator"]>) => c.getByLabel("Firma", { exact: true });
const finDe = (c: Page | ReturnType<Page["locator"]>) =>
  c.getByLabel("Fecha de fin", { exact: true });
const desc = (c: Page | ReturnType<Page["locator"]>) =>
  c.getByLabel("Descripción", { exact: true });
const registrarAlta = (page: Page) =>
  alta(page).getByRole("button", { name: "Registrar", exact: true }).click();
const editarFila = (page: Page, n: string) =>
  page.getByRole("button", { name: `Editar el modificado n.º ${n}` }).click();

async function darDeAlta(
  page: Page,
  datos: { n: string; firma?: string; fin?: string; desc: string },
) {
  await numero(alta(page)).fill(datos.n);
  await firma(alta(page)).fill(datos.firma ?? "");
  await finDe(alta(page)).fill(datos.fin ?? "");
  await desc(alta(page)).fill(datos.desc);
  await registrarAlta(page);
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
}

test(`${titulo("U22")} [EXP-120/alta] [EXP-199/consultar-los-modificados-del-expediente]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 83, "modificados");
  await expect(filas(page)).toHaveCount(2);
  await expect(numero(alta(page))).toHaveValue("1");
  await firma(alta(page)).fill("2025-01-01");
  await desc(alta(page)).fill("Modificado UAT 1");
  await foto(page, "U22", "formulario-relleno");
  await registrarAlta(page);
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
  await expect(filas(page)).toHaveCount(3);
  const esperadas: [string, string, string][] = [
    ["1", "01/01/2025", "Modificado UAT 1"],
    ["M1/2024", "07/03/2025", ""],
    ["M2/2024", "26/09/2025", ""],
  ];
  for (const [i, [n, f, d]] of esperadas.entries()) {
    const celdas = filas(page).nth(i).locator("td");
    await expect(celdas.nth(0)).toHaveText(n);
    await expect(celdas.nth(1)).toHaveText(f);
    if (d) await expect(celdas.nth(3)).toHaveText(d);
  }
  await expect(desc(alta(page))).toHaveValue("");
  await expect(firma(alta(page))).toHaveValue("");
  await expect(numero(alta(page))).toHaveValue("2");
  await foto(page, "U22", "modificado-anadido");
});

test(titulo("U23"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 98, "modificados");
  const antes = await filas(page).allInnerTexts();
  const propuesto = await numero(alta(page)).inputValue();
  await registrarAlta(page);
  await expect(page.getByRole("alert")).toContainText("La Descripción es obligatoria");
  await expect(numero(alta(page))).toHaveValue(propuesto);
  await foto(page, "U23", "sin-descripcion");
  await desc(alta(page)).fill("D");
  await numero(alta(page)).fill("abc");
  await registrarAlta(page);
  await expect(page.getByRole("alert")).toContainText("El número de modificado es obligatorio");
  await expect(desc(alta(page))).toHaveValue("D");
  await expect(numero(alta(page))).toHaveValue("abc");
  await foto(page, "U23", "numero-no-numerico");
  expect(await filas(page).allInnerTexts()).toEqual(antes);
});

test(titulo("U24"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 109, "modificados");
  await darDeAlta(page, { n: "1", firma: "2026-02-01", desc: "Primera UAT" });
  await foto(page, "U24", "primer-registro");
  await expect(numero(alta(page))).toHaveValue("2");
  await darDeAlta(page, { n: "1", firma: "2026-02-01", desc: "Primera UAT revisada" });
  await expect(filas(page)).toHaveCount(1);
  const celdas = filas(page).first().locator("td");
  await expect(celdas.nth(0)).toHaveText("1");
  await expect(celdas.nth(1)).toHaveText("01/02/2026");
  await expect(celdas.nth(2)).toHaveText("—");
  await expect(celdas.nth(3)).toHaveText("Primera UAT revisada");
  await foto(page, "U24", "modificado-actualizado");
});

test(titulo("U25"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 109, "modificados");
  await expect(fila(page, "Primera UAT revisada")).toHaveCount(1);
  const antes = await filas(page).allInnerTexts();
  await editarFila(page, "1");
  await expect(dialogo(page).getByRole("heading")).toHaveText("Editar el modificado n.º 1");
  await dialogo(page).getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dialogo(page).getByRole("alert")).toContainText("No hay cambios que guardar");
  await foto(page, "U25", "sin-cambios");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo(page)).toHaveCount(0);
  expect(await filas(page).allInnerTexts()).toEqual(antes);
});

test(titulo("U26"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 109, "modificados");
  await darDeAlta(page, {
    n: "2",
    firma: "2026-03-01",
    fin: "2027-03-01",
    desc: "Segunda UAT",
  });
  await foto(page, "U26", "segundo-modificado");
  await editarFila(page, "2");
  await desc(dialogo(page)).fill("PRIMERA UAT REVISADA");
  await dialogo(page).getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dialogo(page).getByRole("alert")).toContainText(
    "Ya existe un modificado para este expediente con la misma descripción",
  );
  await foto(page, "U26", "descripcion-repetida");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "Segunda UAT")).toHaveCount(1);
  await expect(fila(page, /PRIMERA UAT REVISADA/)).toHaveCount(0);
});

test(titulo("U27"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 109, "modificados");
  const segunda = fila(page, "Segunda UAT");
  await expect(segunda.locator("td").nth(1)).toHaveText("01/03/2026");
  await expect(segunda.locator("td").nth(2)).toHaveText("01/03/2027");
  await editarFila(page, "2");
  await firma(dialogo(page)).fill("2026-02-01");
  await dialogo(page).getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dialogo(page).getByRole("alert")).toContainText(
    "Ya existe un Modificado para este expediente con la misma fecha de firma",
  );
  await foto(page, "U27", "firma-repetida");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(segunda.locator("td").nth(1)).toHaveText("01/03/2026");
  await foto(page, "U27", "firma-sin-cambios");
});

test(`${titulo("U28")} [EXP-123/eliminar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 109, "modificados");
  await darDeAlta(page, { n: "3", desc: "Cláusula de L'Oréal" });
  await expect(fila(page, "Cláusula de L'Oréal")).toHaveCount(1);
  await foto(page, "U28", "alta-con-comilla");
  await editarFila(page, "3");
  await desc(dialogo(page)).fill("D'Artagnan UAT");
  await dialogo(page).getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
  await expect(fila(page, "D'Artagnan UAT")).toHaveCount(1);
  await foto(page, "U28", "edicion-con-comilla");
  await page.getByRole("button", { name: "Eliminar el modificado n.º 3" }).click();
  await expect(dialogo(page).getByRole("heading")).toHaveText("¿Eliminar el modificado n.º 3?");
  await expect(dialogo(page)).toContainText(
    "Se eliminará el modificado «D'Artagnan UAT» de este expediente.",
  );
  await foto(page, "U28", "confirmar-baja");
  await dialogo(page).getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.getByText("Modificado eliminado.")).toBeVisible();
  await expect(fila(page, "D'Artagnan UAT")).toHaveCount(0);
  await foto(page, "U28", "modificado-eliminado");
});

test(`${titulo("U69")} [EXP-121/editar-un-modificado]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 141, "modificados");
  await editarFila(page, "M1/2024");
  await expect(dialogo(page).getByRole("heading")).toHaveText("Editar el modificado n.º M1/2024");
  await numero(dialogo(page)).fill("10");
  await firma(dialogo(page)).fill("2026-04-10");
  await finDe(dialogo(page)).fill("2027-04-10");
  await desc(dialogo(page)).fill("Modificado UAT editado");
  await foto(page, "U69", "dialogo-editado");
  await dialogo(page).getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
  await expect(dialogo(page)).toHaveCount(0);
  await page.reload();
  const editado = fila(page, "Modificado UAT editado");
  await expect(editado).toHaveCount(1);
  await expect(editado.locator("td").nth(0)).toHaveText("10");
  await expect(editado.locator("td").nth(1)).toHaveText("10/04/2026");
  await expect(editado.locator("td").nth(2)).toHaveText("10/04/2027");
  await expect(editado.locator("td").nth(3)).toHaveText("Modificado UAT editado");
  await foto(page, "U69", "tras-recargar");
});
