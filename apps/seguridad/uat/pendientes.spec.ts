import { expect, type Page } from "@playwright/test";
import { type Lugar, pendientesDe } from "../src/web/pendientes/lista.js";
import { captura, testConBase, titulo } from "./ayudas.js";

const boton = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

const abrirRelacion = async (p: Page) => {
  await boton(p, "Añadir relación").click();
  await p
    .getByRole("dialog")
    .getByLabel(/^Tipo de registro/)
    .selectOption("18");
};

/** How a person gets to each place where something is announced. */
const LUGARES: readonly {
  lugar: Lugar;
  ruta: string;
  idTipo?: number;
  llegar?: (p: Page) => Promise<unknown>;
}[] = [
  { lugar: "inicio", ruta: "/" },
  { lugar: "filtros-tipo", ruta: "/buscador?modo=avanzada&tipo=13", idTipo: 13 },
  {
    lugar: "formulario-fecha",
    ruta: "/registros/13/1",
    idTipo: 13,
    llegar: (p) => boton(p, "Editar").click(),
  },
  {
    lugar: "formulario-alta",
    ruta: "/buscador?tipo=18",
    idTipo: 18,
    llegar: (p) => boton(p, "Nuevo registro").click(),
  },
  {
    lugar: "adjuntos-elegidos",
    ruta: "/registros/13/1",
    llegar: async (p) => {
      await boton(p, "Subir adjunto").click();
      await p
        .getByRole("dialog")
        .locator('input[type="file"]')
        .setInputFiles({ name: "elegido.pdf", mimeType: "application/pdf", buffer: Buffer.of(1) });
    },
  },
  { lugar: "relacion-criterios", ruta: "/registros/13/1", llegar: abrirRelacion },
  { lugar: "relacion-encontrados", ruta: "/registros/13/1", llegar: abrirRelacion },
  {
    lugar: "relacionados",
    ruta: "/relaciones?tipo=13",
    llegar: (p) => p.getByRole("button", { name: /Ver relaciones del registro 1 de/ }).click(),
  },
];

const cabeEnAncho = (p: Page, ancho: number) =>
  expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(ancho);

testConBase(titulo("PD01"), async ({ page: p, abrir }) => {
  testConBase.setTimeout(120_000);
  const { url } = await abrir({});
  for (const { lugar, ruta, idTipo, llegar } of LUGARES) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad${ruta}`);
    await llegar?.(p);
    const esperadas = pendientesDe(lugar, idTipo);
    expect(esperadas.length, lugar).toBeGreaterThan(0);
    for (const { clave, nombre, condicion = "" } of esperadas) {
      const suyo = p.locator(`[data-pendiente="${clave}"]`);
      await expect(suyo, clave).toBeVisible();
      await expect(suyo, clave).toContainText(nombre);
      await expect(suyo, clave).toContainText("Próximamente");
      await expect(suyo, clave).toContainText(condicion);
      await expect(suyo, clave).toHaveAttribute("aria-disabled", "true");
      // It takes the focus, and pressing it asks nothing of the server.
      const pedidas: string[] = [];
      const anotar = (r: { url: () => string }) => pedidas.push(r.url());
      const antes = p.url();
      await p.waitForLoadState("networkidle");
      p.on("request", anotar);
      await suyo.focus();
      await expect(suyo, clave).toBeFocused();
      await suyo.press("Enter");
      p.off("request", anotar);
      expect([pedidas, p.url()], clave).toEqual([[], antes]);
      await expect(suyo, clave).toBeVisible();
    }
    await cabeEnAncho(p, 1366);
    await captura(p, "PD01", `-${lugar}`);
    await p.setViewportSize({ width: 390, height: 844 });
    await cabeEnAncho(p, 390);
    await p.locator(`[data-pendiente="${esperadas[0]?.clave}"]`).scrollIntoViewIfNeeded();
    // No group is squeezed under what follows it.
    expect(
      await p
        .locator(".pendientes")
        .evaluateAll((grupos) => grupos.filter((g) => g.scrollHeight > g.clientHeight).length),
      lugar,
    ).toBe(0);
    await captura(p, "PD01", `-${lugar}-390`);
  }
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/registros/13/1`);
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await boton(p, "Editar").click();
  await expect(p.locator('[data-pendiente="ficha-fecha-hoy"]')).toBeVisible();
  await captura(p, "PD01", "-oscuro");
});

testConBase(titulo("PD02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  // The request for integration has no button for today's date.
  await p.goto(`${url}/seguridad/registros/1/1`);
  await boton(p, "Editar").click();
  await expect(p.locator(".ficha-bloque-edicion")).toBeVisible();
  await expect(p.locator("[data-pendiente]")).toHaveCount(0);
  // Nor the searches of the other types.
  await p.goto(`${url}/seguridad/buscador?modo=avanzada&tipo=18`);
  await expect(p.locator("#titulo-campos-tipo")).toBeVisible();
  await expect(p.locator("[data-pendiente]")).toHaveCount(0);
  // An attachment can be chosen beforehand only in a new record or a copy.
  await p.goto(`${url}/seguridad/registros/13/1`);
  await boton(p, "Copiar registro").click();
  await expect(p.locator('[data-pendiente="alta-adjuntos"]')).toBeVisible();
  await captura(p, "PD02");
});
