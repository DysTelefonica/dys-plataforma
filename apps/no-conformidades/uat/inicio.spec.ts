import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

const area = (p: Page, name: string) => p.getByRole("region", { name });
const proyecto = (p: Page) => area(p, "No conformidades de proyecto");
const tarjetas = (p: Page) => p.locator(".tarjeta .tx b");

test(`${titulo("IN01")} [NC-003/reconocer-el-perfil]`, async ({ page: p, abrirConBase }) => {
  // Lo mismo que cuenta Seguimiento: SE01 y SE03.
  const calidad = await abrirConBase({
    permisos: { EsUsuarioCalidad: true },
    cambios: { sub: "3", nombre: "Persona Prueba03" },
  });
  await p.goto(`${calidad.url}/nc/`);
  await expect(proyecto(p).getByRole("link", { name: /^Seguimiento/ })).toHaveText(
    "SeguimientoTiene 7 de los 9 pendientes. La tarea más atrasada venció hace 1 día.2 tareas suyas por replanificar5 no conformidades suyas por revisar",
  );
  await expect(area(p, "Auditorías").getByRole("link", { name: /^Seguimiento/ })).toContainText(
    "No tiene nada pendiente.",
  );
  await expect(p.locator('.tarjeta[aria-disabled="true"]')).toHaveCount(0);
  await captura(p, "IN01", "-a-calidad");
  await p.setViewportSize({ width: 390, height: 844 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(p, "IN01", "-a-calidad-estrecha");
  await p.setViewportSize({ width: 1366, height: 768 });
  await proyecto(p)
    .getByRole("link", { name: /^Seguimiento/ })
    .click();
  await expect(p.getByRole("tab")).toHaveText(["Tareas (2)", "Revisión de estados (5)"]);

  const administrador = await abrirConBase({
    permisos: { EsUsuarioAdministrador: true },
    cambios: { sub: "5", nombre: "Persona Prueba05" },
  });
  await p.goto(`${administrador.url}/nc/`);
  await expect(proyecto(p).getByRole("link", { name: /^Seguimiento/ })).toHaveText(
    "SeguimientoHay 9 pendientes. La tarea más atrasada venció hace 1 día.3 tareas por replanificar6 no conformidades por revisar",
  );

  const tecnico = await abrirConBase({
    permisos: { EsUsuarioTecnico: true },
    cambios: { sub: "2", nombre: "Persona Prueba02" },
  });
  await p.goto(`${tecnico.url}/nc/`);
  await expect(proyecto(p)).toContainText("1 no conformidad suya por revisar");
  await expect(tarjetas(p)).toHaveText(["Seguimiento", "Buscar no conformidad"]);
  await expect(area(p, "Auditorías")).toHaveCount(0);
  await captura(p, "IN01", "-b-tecnico");
  await p.setViewportSize({ width: 390, height: 844 });
  await captura(p, "IN01", "-b-tecnico-estrecha");
  await p.setViewportSize({ width: 1366, height: 768 });
  await proyecto(p)
    .getByRole("link", { name: /^Buscar no conformidad/ })
    .click();
  await expect(p.getByRole("heading", { name: "No conformidades de proyecto" })).toBeVisible();
});

test(titulo("IN02"), async ({ page: p, abrir }) => {
  await p.goto(`${(await abrir({ permisos: { EsUsuarioCalidad: true } })).url}/nc/`);
  await expect(proyecto(p).getByRole("link", { name: /^Seguimiento/ })).toHaveText(
    "SeguimientoTareas y no conformidades pendientes",
  );
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p, "IN02", "-ancha");
  await p.setViewportSize({ width: 390, height: 844 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(p, "IN02", "-estrecha");
  // En estrecho, la entrada abierta del menú queda a la vista, al llegar pulsando y al recargar.
  const menu = p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
  for (const lista of ["Proyectos", "Auditorías"]) {
    const entrada = menu
      .getByRole("list", { name: lista })
      .getByRole("link", { name: "Seguimiento" });
    await entrada.click();
    for (const recargar of [false, true]) {
      if (recargar) await p.reload();
      await expect(entrada).toHaveAttribute("aria-current", "page");
      await expect(entrada).toBeInViewport({ ratio: 0.99 });
    }
  }
  await captura(p, "IN02", "-menu-en-seguimiento");
});
