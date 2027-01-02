import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// Las NC son las de la semilla.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const codigo = (p: Page, texto: string) => p.getByRole("heading", { level: 1, name: texto });

test(titulo("FI05"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const id of ["999", "algo"]) {
    await p.goto(`${url}/nc/proyecto/${id}`);
    await expect(p.getByRole("alert")).toHaveText("Esa no conformidad no existe o ya no está.");
  }
  await captura(p, "FI05", "-a-no-existe");
  await p.route("**/api/nc-proyecto/4", (r) => r.abort());
  await p.goto(`${url}/nc/proyecto/4`);
  await expect(p.getByRole("alert")).toContainText("No se ha podido cargar la no conformidad.");
  await captura(p, "FI05", "-b-fallo");
  await p.unroute("**/api/nc-proyecto/4");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(codigo(p, "NC0004")).toBeVisible();
});

test(titulo("FI12"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const historial = p.getByRole("region", { name: "Historial de la no conformidad" });
  await p.route("**/7/historial", (r) => r.abort());
  await p.goto(`${url}/nc/proyecto/7`);
  await p.getByRole("button", { name: "Historial", exact: true }).click();
  await expect(historial.getByRole("alert")).toContainText("No se ha podido cargar el historial.");
  await captura(p, "FI12");
  await p.unroute("**/7/historial");
  await historial.getByRole("button", { name: "Reintentar" }).click();
  await expect(historial.locator("ol > li")).toHaveCount(2);
});
