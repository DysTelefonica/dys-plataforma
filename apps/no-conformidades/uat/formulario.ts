import { expect, type Page } from "@playwright/test";

/* Lo que se toca en los formularios de una no conformidad: el alta, la edición y el alta vinculada. */

/** Por su etiqueta, con el asterisco o sin él; una sección puede llamarse igual. */
export const campo = (p: Page, etiqueta: string) =>
  p
    .locator("input, select, textarea")
    .and(p.getByLabel(new RegExp(`^\\s*${etiqueta}\\s*\\*?\\s*$`)));
export const boton = (p: Page, nombre: string) =>
  p.getByRole("button", { name: nombre, exact: true });
export const dialogo = (p: Page) => p.getByRole("dialog");
export const elegido = (p: Page) =>
  p.getByRole("region", { name: "Expediente", exact: true }).locator("dl.datos");
export const resumen = (p: Page) => p.getByRole("region", { name: /^No se ha grabado/ });
export const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

export async function buscar(p: Page, texto: string) {
  const buscador = campo(p, "(?:Buscar|Cambiar el) expediente");
  await buscador.fill(texto);
  await buscador.press("Enter");
}

/** Con el tabulador, desde donde esté el foco: siempre se ve y la barra nunca lo tapa. */
export async function recorrerHastaGrabar(p: Page) {
  const foco = p.locator(":focus");
  const barra = p.locator(".barra");
  for (let paso = 0; ; paso++) {
    expect(paso).toBeLessThan(60);
    await p.keyboard.press("Tab");
    // El botón del calendario lo pinta el navegador dentro del campo de fecha, y `:focus` no lo ve.
    if ((await foco.count()) === 0) {
      expect(await p.evaluate(() => document.activeElement?.getAttribute("type"))).toBe("date");
      continue;
    }
    const enBarra = (await barra.locator(":focus").count()) > 0;
    await expect(foco).toHaveCSS("outline-style", "solid");
    await expect(foco).toBeInViewport();
    if (!enBarra) {
      const control = await foco.boundingBox();
      const tapa = await barra.boundingBox();
      expect((control?.y ?? 0) + (control?.height ?? 0)).toBeLessThanOrEqual(tapa?.y ?? 0);
    }
    if (await boton(p, "Grabar").evaluate((b) => b === document.activeElement)) break;
  }
}
