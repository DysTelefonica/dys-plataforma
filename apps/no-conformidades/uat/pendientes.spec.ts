import { expect, type Page } from "@playwright/test";
import { type Lugar, PENDIENTES, pendientesDe } from "../src/web/pendientes/lista.js";
import { captura, test, titulo } from "./ayudas.js";
import { ADMINISTRADOR, boton, CALIDAD, sinDesplazamiento, TECNICO } from "./edicion.js";

/** Where a person goes to see each one, and what to press there. */
const LUGARES: Record<Lugar, { ruta: string; abrir?: string }> = {
  inicio: { ruta: "/" },
  ayuda: { ruta: "/ayuda" },
  seguimiento: { ruta: "/seguimiento" },
  "formulario-proyecto": { ruta: "/nueva" },
  riesgos: { ruta: "/proyecto/6", abrir: "Ver los riesgos del expediente" },
  "nueva-auditoria": { ruta: "/nueva-auditoria" },
};
const lugares = Object.keys(LUGARES) as Lugar[];

async function abrirLugar(p: Page, url: string, lugar: Lugar) {
  const { ruta, abrir } = LUGARES[lugar];
  await p.goto(`${url}/nc${ruta}`);
  if (abrir) await boton(p, abrir).click();
}
const anunciadas = (p: Page) => p.getByRole("main").locator("[data-pendiente]");

test(titulo("PD01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  expect(new Set(PENDIENTES.flatMap((x) => x.lugares))).toEqual(new Set(lugares));
  for (const lugar of lugares) {
    await abrirLugar(p, url, lugar);
    const suyas = pendientesDe(lugar, "administrador");
    await expect(anunciadas(p), lugar).toHaveCount(suyas.length);
    await p.waitForLoadState("networkidle");
    const direccion = p.url();
    const pedidas: string[] = [];
    const anotar = (r: { url: () => string }) => pedidas.push(r.url());
    for (const [i, { clave, nombre }] of suyas.entries()) {
      const pendiente = anunciadas(p).nth(i);
      await expect(pendiente, lugar).toHaveAttribute("data-pendiente", clave);
      await expect(pendiente, lugar).toContainText(nombre);
      await expect(pendiente, lugar).toContainText("Próximamente");
      await expect(pendiente, lugar).toHaveAttribute("aria-disabled", "true");
      // It takes the focus, and pressing it asks nothing of the server.
      p.on("request", anotar);
      await pendiente.focus();
      await expect(pendiente, lugar).toBeFocused();
      await pendiente.press("Enter");
      await p.waitForTimeout(200);
      p.off("request", anotar);
    }
    expect(pedidas, lugar).toEqual([]);
    expect(p.url(), lugar).toBe(direccion);
  }
});

test(titulo("PD02"), async ({ page: p, abrirConBase }) => {
  for (const [rol, pase] of [
    ["calidad", CALIDAD],
    ["tecnico", TECNICO],
  ] as const) {
    const { url } = await abrirConBase(pase);
    for (const lugar of ["inicio", "ayuda", "seguimiento"] as const) {
      await abrirLugar(p, url, lugar);
      const claves = pendientesDe(lugar, rol).map((x) => x.clave);
      await expect(anunciadas(p), lugar).toHaveCount(claves.length);
      expect(
        await anunciadas(p).evaluateAll((xs) => xs.map((x) => x.getAttribute("data-pendiente"))),
      ).toEqual(claves);
    }
    await captura(p, "PD02", `-${rol}`);
  }
  // A technician does not choose risks, so nothing is announced there.
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto/6`);
  await expect(p.getByText("Riesgos asociados")).toBeVisible();
  await expect(anunciadas(p)).toHaveCount(0);
});

test(titulo("PD03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const [ancho, alto] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await p.setViewportSize({ width: ancho, height: alto });
    for (const tema of ["light", "dark"] as const) {
      await p.emulateMedia({ colorScheme: tema });
      for (const lugar of lugares) {
        await abrirLugar(p, url, lugar);
        await expect(anunciadas(p).first()).toBeVisible();
        await sinDesplazamiento(p, ancho);
        for (const pendiente of await anunciadas(p).all()) {
          await pendiente.scrollIntoViewIfNeeded();
          const caja = await pendiente.evaluate((e) => [
            e.scrollWidth - e.clientWidth,
            Math.round(e.getBoundingClientRect().right),
          ]);
          expect(caja[0], `${lugar} a ${ancho}`).toBeLessThanOrEqual(0);
          expect(caja[1], `${lugar} a ${ancho}`).toBeLessThanOrEqual(ancho);
        }
        await captura(p, "PD03", `-${lugar}-${ancho}-${tema}`);
      }
    }
  }
});
