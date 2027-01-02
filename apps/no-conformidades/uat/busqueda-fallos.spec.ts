import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { captura, REGISTRO, test, titulo } from "./ayudas.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// Las personas y las NC son las de la semilla: NC 1 a 16; las 9, 13 y 16 son del segundo expediente.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const TECNICO = {
  permisos: { EsUsuarioTecnico: true },
  cambios: { sub: "1", nombre: "Persona Prueba01" },
};
const TODAS = Array.from({ length: 16 }, (_, i) => i + 1);
const ABIERTAS = [3, 4, 5, 6, 7, 16];
const PROPIAS = [3, 4, 5, 6, 7];
const cuenta = (p: Page) => p.locator("main").getByRole("status");
const PALABRA = "Descripción, causa, acciones o tareas";
const campo = (p: Page, etiqueta: string) =>
  p.getByRole("region", { name: "Filtros" }).getByLabel(etiqueta, { exact: true });
const filas = (p: Page) => p.locator("tbody tr");
const columna = (p: Page, i: number) => p.locator(`tbody tr td:nth-child(${i + 1})`);
/** Los identificadores que hay en la lista, de menor a mayor. */
async function salen(p: Page, ids: number[]) {
  const texto = ids.length === 1 ? /^1 no conformidad(?!es)/ : `${ids.length} no conformidades`;
  await expect(cuenta(p)).toContainText(texto);
  await expect(filas(p)).toHaveCount(ids.length);
  const codigos = await columna(p, 0).allTextContents();
  expect(codigos.sort()).toEqual(ids.map((id) => `NC${String(id).padStart(4, "0")}`));
}
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

test(titulo("BU06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await salen(p, TODAS);
  const pedidas: string[] = [];
  let soltar = () => {};
  const retenida = new Promise<void>((r) => {
    soltar = r;
  });
  await p.route("**/nc/api/nc-proyecto?*", async (ruta) => {
    const q = new URL(ruta.request().url()).searchParams.get("q") ?? "";
    pedidas.push(q);
    if (q === "de la NC 1") await retenida;
    // La búsqueda anterior puede estar ya cancelada.
    await ruta.continue().catch(() => {});
  });
  const palabra = campo(p, PALABRA);
  await palabra.pressSequentially("de la NC 1", { delay: 40 });
  await expect(cuenta(p)).toHaveText("Buscando…");
  await expect.poll(() => pedidas).toEqual(["de la NC 1"]);
  await palabra.press("End");
  await palabra.press("Backspace");
  await palabra.pressSequentially("7.", { delay: 40 });
  await salen(p, [7]);
  soltar();
  await p.waitForTimeout(500);
  await salen(p, [7]);
  expect(pedidas).toEqual(["de la NC 1", "de la NC 7."]);
  await expect(palabra).toHaveValue("de la NC 7.");
  await captura(p, "BU06");
  // Con su espacio final a medio escribir, lo escrito no cambia solo.
  await palabra.fill("de la ");
  await salen(p, TODAS);
  await expect(palabra).toHaveValue("de la ");
  const registro = readFileSync(REGISTRO, "utf8");
  expect(registro).toContain("/api/nc-proyecto");
  expect(registro).not.toMatch(/de(\+|%20| )la(\+|%20| )NC/i);
});

test(titulo("BU13"), async ({ page: p, abrirConBase }) => {
  await p.setViewportSize({ width: 360, height: 740 });
  for (const [papel, pase] of [
    ["calidad", CALIDAD],
    ["tecnico", TECNICO],
  ] as const) {
    const { url } = await abrirConBase(pase);
    await p.goto(`${url}/nc/proyecto`);
    await salen(p, papel === "calidad" ? ABIERTAS : PROPIAS);
    await sinDesplazamiento(p, 360);
    await captura(p.locator("main"), "BU13", `-${papel}`);
  }
  await p.getByRole("button", { name: "Más filtros" }).click();
  await sinDesplazamiento(p, 360);
  await captura(p.locator("main"), "BU13", "-mas-filtros");
  for (const e of await p
    .locator("main")
    .locator("button:visible, a:visible, select:visible, input:visible")
    .all()) {
    expect((await e.boundingBox())?.height, String(await e.textContent())).toBeGreaterThanOrEqual(
      44,
    );
  }
  await p.getByRole("button", { name: "Código" }).click();
  await expect(columna(p, 0).first()).toHaveText("NC0003");

  // Lo más largo que puede llegar, sin espacios por donde partirlo.
  await p.route("**/nc/api/nc-proyecto?*", async (ruta) => {
    const respuesta = await ruta.fetch();
    const datos = await respuesta.json();
    datos.items[0].descripcion = "Descripción".repeat(30);
    datos.items[0].expediente = "EXPEDIENTE-PRUEBA-".repeat(6);
    datos.items[0].estado = "CERRADAPTECECADUCADA";
    datos.items[0].cierre = "2026-01-31";
    await ruta.fulfill({ response: respuesta, json: datos });
  });
  await p.reload();
  await expect(p.getByText("DescripciónDescripción")).toBeVisible();
  await sinDesplazamiento(p, 360);
  await captura(p.locator("main"), "BU13", "-textos-largos");
  for (const ancho of [800, 1024, 1366]) {
    await p.setViewportSize({ width: ancho, height: 768 });
    await sinDesplazamiento(p, ancho);
    await captura(p, "BU13", `-ancho-${ancho}`);
  }
});

test(titulo("BU22"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  const boton = p.getByRole("button", { name: "Exportar a Excel" });
  await p.goto(`${url}/nc/proyecto?q=prueba`);
  await p.route("**/exportar.xlsx?*", (r) => r.abort());
  await boton.click();
  await expect(p.getByRole("alert")).toHaveText("No se ha podido exportar. Vuelva a intentarlo.");
  await captura(p, "BU22");
});
