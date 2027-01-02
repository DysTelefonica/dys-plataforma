import { expect, type Page } from "@playwright/test";
import { test, titulo } from "./ayudas.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// La semilla: la auditoría 1, interna, con las NC 1 a 3, y la 2, externa, con las NC 4 y 5.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const cuenta = (p: Page) => p.locator("main").getByRole("status");
const campo = (p: Page, etiqueta: string) =>
  p.getByRole("region", { name: "Filtros" }).getByLabel(etiqueta, { exact: true });

test(titulo("AU05"), async ({ page: p, abrir, abrirConBase }) => {
  const sinBase = await abrir(CALIDAD);
  for (const ruta of ["auditorias", "nc-auditoria"]) {
    await p.goto(`${sinBase.url}/nc/${ruta}`);
    await expect(p.getByRole("alert")).toContainText("Las auditorías no están disponibles");
  }
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/auditorias?tipo=Otra`);
  await expect(p.getByRole("alert")).toContainText("La dirección no es válida.");
  await p.getByRole("link", { name: "Ver todas las auditorías" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await p.route("**/api/auditorias?tipo=Externa", (r) => r.abort());
  await campo(p, "Tipo").selectOption("Externa");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar las auditorías.");
  await p.unroute("**/api/auditorias?tipo=Externa");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(cuenta(p)).toHaveText("1 auditoría");
});
