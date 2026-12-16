import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

test(titulo("U34"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 31, "entidades");
  const panel = page.getByRole("tabpanel");
  const grupo = (nombre: string) =>
    panel.locator(".fi-grupo").filter({ has: page.getByRole("heading", { name: nombre }) });
  await expect(grupo("PECAL")).toContainText("PECAL 2310");
  await expect(grupo("CPV")).toContainText("32000000-3");
  await expect(grupo("CPV")).toContainText("32500000-8");
  await expect(grupo("Lugares de ejecución")).toContainText("San Fernando (Cádiz)");
  await expect(grupo("Lugares de ejecución")).toContainText("Valencia");
  await expect(grupo("Comerciales")).toContainText("Persona Prueba03");
  await expect(grupo("RAC")).toContainText(
    "Persona Prueba14 · persona.prueba14@ejemplo.invalid",
  );
  await foto(page, "U34", "grupos");
  const responsables = grupo("Responsables").locator("tbody tr");
  await expect(responsables).toHaveCount(3);
  const esperados = [
    ["Persona Prueba17", "Sí", "Sí"],
    ["Persona Prueba18", "No", "No"],
    ["Persona Prueba10", "No", "Sí"],
  ];
  for (const [i, celdas] of esperados.entries()) {
    await expect(responsables.nth(i).locator("td")).toHaveText(celdas as string[]);
  }
  const anualidades = grupo("Anualidades");
  for (const cab of ["Año", "BI IVA", "BI IPSI", "BI IGIC", "BI exenta", "Presupuesto"]) {
    await expect(anualidades.getByRole("columnheader", { name: cab })).toBeVisible();
  }
  expect(await anualidades.locator("tbody tr").count()).toBeGreaterThan(0);
  await expect(panel.getByRole("button")).toHaveCount(0);
  await foto(page, "U34", "responsables-y-anualidades");
});
