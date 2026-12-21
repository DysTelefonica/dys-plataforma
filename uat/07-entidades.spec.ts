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
  // [nombre, preventa, jefe de proyecto, avisos por correo]
  const esperados: [string, boolean, boolean, boolean][] = [
    ["Persona Prueba17", false, true, true],
    ["Persona Prueba18", false, false, false],
    ["Persona Prueba10", false, false, true],
  ];
  for (const [i, [nombre, preventa, jefe, avisos]] of esperados.entries()) {
    const fila = responsables.nth(i);
    await expect(fila.locator("td").first()).toHaveText(nombre);
    const casilla = (etiqueta: string) =>
      fila.getByRole("checkbox", { name: `${etiqueta} para ${nombre}` });
    for (const [etiqueta, marcada] of [
      ["Preventa", preventa],
      ["Jefe de proyecto", jefe],
      ["Avisos por correo", avisos],
    ] as const) {
      if (marcada) await expect(casilla(etiqueta)).toBeChecked();
      else await expect(casilla(etiqueta)).not.toBeChecked();
    }
  }
  const anualidades = grupo("Anualidades");
  for (const cab of ["Año", "BI IVA", "BI IPSI", "BI IGIC", "BI exenta", "Presupuesto"]) {
    await expect(anualidades.getByRole("columnheader", { name: cab })).toBeVisible();
  }
  expect(await anualidades.locator("tbody tr").count()).toBeGreaterThan(0);
  await expect(panel.getByRole("combobox", { name: /^Añadir / })).toHaveCount(5);
  await expect(panel.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Añadir responsable" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Añadir anualidad" })).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Quitar a Persona Prueba17" }),
  ).toBeVisible();
  await foto(page, "U34", "responsables-y-anualidades");
});
