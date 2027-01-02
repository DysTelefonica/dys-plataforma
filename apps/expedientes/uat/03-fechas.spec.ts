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

test(`${titulo("U15")} [EXP-091/calculo-automatico-de-fin-de-garantia]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99, "fechas");
  await editar(page);
  await expect(page.getByLabel("Meses de garantía", { exact: true })).toHaveValue("12");
  await expect(estado(page)).toHaveText("Estado: CERRADO");
  await foto(page, "U15", "antes-de-hoy");
  // Hoy en Madrid, como el navegador: el reloj de quien prueba puede ir por el día anterior.
  const iso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
  await page.getByRole("button", { name: "Hoy: Recepción" }).click();
  await expect(page.getByLabel("Recepción", { exact: true })).toHaveValue(iso);
  await expect(page.getByLabel("Fin de garantía", { exact: true })).toHaveValue(
    fechaMasMeses(12, new Date(`${iso}T12:00:00`)),
  );
  await expect(estado(page)).toHaveText("Estado: EN FASE DE EJECUCIÓN");
  await foto(page, "U15", "tras-hoy");
  await cancelar(page);
});

test(`${titulo("U16")} [EXP-092/estado-calculado] [EXP-176/estado-del-expediente-calculado-automaticamente]`, async ({
  page,
}) => {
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

test(`${titulo("U68")} [EXP-089/fechas-del-expediente]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 145, "fechas");
  await editar(page);
  await page.getByLabel("Inicio de licitación", { exact: true }).fill("2025-01-10");
  await page.getByLabel("Preoferta", { exact: true }).fill("2024-12-22");
  await page.getByLabel("Oferta", { exact: true }).fill("2025-02-14");
  await page.getByLabel("Adjudicación", { exact: true }).fill("2025-04-08");
  await page.getByLabel("Firma del contrato", { exact: true }).fill("2025-04-25");
  await page.getByLabel("Recepción", { exact: true }).fill("2026-06-15");
  await foto(page, "U68", "fechas-restantes-editadas");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Inicio de licitación")).toHaveText("10/01/2025");
  await expect(valorCampo(page, "Preoferta")).toHaveText("22/12/2024");
  await expect(valorCampo(page, "Oferta")).toHaveText("14/02/2025");
  await expect(valorCampo(page, "Adjudicación")).toHaveText("08/04/2025");
  await expect(valorCampo(page, "Firma del contrato")).toHaveText("25/04/2025");
  await expect(valorCampo(page, "Recepción")).toHaveText("15/06/2026");
  await foto(page, "U68", "tras-recargar");
});

test(`${titulo("U74")} [EXP-174/fechas-irregulares]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 115, "fechas");
  await editar(page);

  const fin = page.getByLabel("Fin de contrato", { exact: true });
  const inicio = page.getByLabel("Inicio de contrato", { exact: true });
  const meses = page.getByLabel("Meses de garantía", { exact: true });
  const firma = page.getByLabel("Firma del contrato", { exact: true });
  const recepcion = page.getByLabel("Recepción", { exact: true });

  await fin.fill("2026-12-31");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "Fecha fin contrato rellena y no lo está Fecha inicio contrato",
  );
  await foto(page, "U74", "fin-sin-inicio");
  await fin.fill("");

  await firma.fill("2026-10-01");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "Fecha firma del contrato rellena pero una de estas tres no están rellenas.FechaInicioContrato,FechaFinContrato o GARANTIAMESES",
  );
  await foto(page, "U74", "firma-sin-contrato");
  await firma.fill("");

  await inicio.fill("2026-10-05");
  await fin.fill("2027-10-05");
  await meses.fill("12");
  await recepcion.fill("2027-10-01");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText(
    "Fecha certificación rellena pero una de estas 4 no están rellenas.FechaInicioContrato,FechaFinContrato,GARANTIAMESES o FECHAFIRMACONTRATO",
  );
  await foto(page, "U74", "recepcion-sin-firma");
  await cancelar(page);
  await expect(valorCampo(page, "Fin de contrato")).toHaveText("—");
  await expect(valorCampo(page, "Recepción")).toHaveText("—");
});
