import type { Page } from "@playwright/test";
import {
  abrirFicha,
  expect,
  fechaMasMeses,
  foto,
  iniciarSesion,
  pestana,
  test,
  titulo,
  valorCampo,
} from "./ayudas";

const editar = (page: Page) => page.getByRole("button", { name: "Editar", exact: true }).click();
const registrar = (page: Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const cancelar = (page: Page) =>
  page.getByRole("button", { name: "Cancelar", exact: true }).click();
const estado = (page: Page) => page.locator(".fi-estado");

test(titulo("U13"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 79, "fechas");
  const finAntes = ((await valorCampo(page, "Fin de contrato").textContent()) ?? "").trim();
  expect(finAntes).not.toBe("—");
  await editar(page);
  await page.getByLabel("Fin de contrato", { exact: true }).fill("");
  await expect(estado(page)).toHaveText("Estado: DESCONOCIDO");
  await foto(page, "U13", "fin-vacio-estado-desconocido");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "Fecha inicio contrato rellena y no lo está Fecha Fin contrato",
  );
  await foto(page, "U13", "rechazo");
  await cancelar(page);
  await expect(valorCampo(page, "Fin de contrato")).toHaveText(finAntes);
  await foto(page, "U13", "fin-conservado");
});

test(titulo("U14"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 90, "fechas");
  await editar(page);
  await page.getByLabel("Meses de garantía", { exact: true }).fill("");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "Fecha inicio contrato rellena y no lo están los mneses de garantía",
  );
  await foto(page, "U14", "rechazo");
  await cancelar(page);
  await expect(valorCampo(page, "Meses de garantía")).toHaveText("12");
  await foto(page, "U14", "meses-conservados");
});

test(titulo("U15"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99, "fechas");
  await editar(page);
  await expect(page.getByLabel("Meses de garantía", { exact: true })).toHaveValue("12");
  await expect(estado(page)).toHaveText("Estado: CERRADO");
  await foto(page, "U15", "antes-de-hoy");
  const hoy = new Date();
  const iso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
  await page.getByRole("button", { name: "Hoy: Recepción" }).click();
  await expect(page.getByLabel("Recepción", { exact: true })).toHaveValue(iso);
  await expect(page.getByLabel("Fin de garantía", { exact: true })).toHaveValue(
    fechaMasMeses(12, hoy),
  );
  await expect(estado(page)).toHaveText("Estado: EN FASE DE EJECUCIÓN");
  await foto(page, "U15", "tras-hoy");
  await cancelar(page);
});

test(titulo("U16"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const esperados: [number, string][] = [
    [85, "Estado: EN FASE DE EJECUCIÓN"],
    [138, "Estado: EN GARANTÍA"],
    [99, "Estado: CERRADO"],
  ];
  for (const [id, texto] of esperados) {
    await abrirFicha(page, id, "fechas");
    await editar(page);
    await expect(estado(page)).toHaveText(texto);
    await foto(page, "U16", `expediente-${id}`);
    await cancelar(page);
  }

  await abrirFicha(page, 51, "fechas");
  await editar(page);
  await expect(estado(page).locator(".err")).toHaveText(
    "No se puede calcular el estado: El método GetESTADOCalculado ha devuelto el p_Error: No coinciden los tipos",
  );
  await foto(page, "U16", "expediente-51-sin-fin-de-garantia");
  await pestana(page, "General").click();
  await page.getByLabel("Observaciones").fill("x");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "El método GetESTADOCalculado ha devuelto el p_Error:",
  );
  await expect(page.getByRole("alert")).toContainText("No coinciden los tipos");
  await foto(page, "U16", "registrar-rechazado");
  await cancelar(page);
  await expect(valorCampo(page, "Observaciones")).not.toHaveText("x");
});
