import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// La semilla: tareas pendientes, las de las NC 5 (vence hoy), 7 y 16; por revisar, las NC 1, 2, 10, 11, 13 y 14.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const ADMINISTRADOR = {
  permisos: { EsUsuarioAdministrador: true },
  cambios: { sub: "5", nombre: "Persona Prueba05" },
};
const salen = (p: Page, codigos: (string | RegExp)[]) =>
  expect(p.locator("tbody tr td:first-child a")).toHaveText(codigos);

test(titulo("SE04"), async ({ page: p, abrir, abrirConBase }) => {
  await p.goto(`${(await abrir(CALIDAD)).url}/nc/seguimiento`);
  await expect(p.getByRole("alert")).toContainText("no tiene base de datos");
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.route("**/proyecto/tareas?*", (r) => r.abort());
  await p.goto(`${url}/nc/seguimiento`);
  await expect(p.getByRole("alert")).toContainText("No se ha podido cargar el seguimiento.");
  await p.unroute("**/proyecto/tareas?*");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await salen(p, ["NC0007", "NC0016", "NC0005"]);
  await p.setViewportSize({ width: 390, height: 800 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(p, "SE04", "-390");
});

test(titulo("SE10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/seguimiento`);
  await salen(p, ["NC0007", "NC0005"]);
  const boton = p.getByRole("button", { name: "Exportar a Excel" });
  await p.route("**/exportar.xlsx?*", (r) => r.abort());
  await boton.click();
  await expect(p.getByRole("alert")).toHaveText("No se ha podido exportar. Vuelva a intentarlo.");
  await captura(p, "SE10");
});
