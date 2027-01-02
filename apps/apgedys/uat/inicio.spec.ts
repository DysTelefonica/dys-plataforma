import { expect } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";
import { CONSULTA, TRABAJO } from "./menu-entradas.js";

test(titulo("IN01"), async ({ page: p, abrir }) => {
  const SIN_VISADO = ["Visado de Calidad", "Histórico"];
  const perfiles: readonly [string, readonly string[]][] = [
    ["EsUsuarioEconomia", SIN_VISADO],
    ["EsUsuarioSecretaria", SIN_VISADO],
    ["EsUsuarioTecnico", SIN_VISADO],
    ["EsUsuarioCalidad", ["Histórico"]],
    ["EsUsuarioAdministrador", []],
  ];
  for (const [permiso, ocultos] of perfiles) {
    const { url } = await abrir({ permisos: { [permiso]: true } });
    await p.goto(`${url}/apgedys/`);
    const tarjetas = p.getByRole("list", { name: "Apartados" }).getByRole("link");
    await expect(tarjetas.locator("b")).toHaveText(
      [...TRABAJO, ...CONSULTA].filter((nombre) => !ocultos.includes(nombre)),
    );
    for (const tarjeta of await tarjetas.all()) {
      await expect(tarjeta).toContainText("Próximamente");
    }
  }
  for (const esquema of ["light", "dark"] as const) {
    await p.emulateMedia({ colorScheme: esquema });
    for (const width of [360, 390, 1366]) {
      await p.setViewportSize({ width, height: 900 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await captura(p, "IN01", `-${esquema === "dark" ? "oscuro" : "claro"}-${width}`);
    }
  }
  await p.getByRole("list", { name: "Apartados" }).getByRole("link", { name: /^DPD/ }).click();
  await expect(p.getByRole("heading", { name: "DPD", level: 1 })).toBeVisible();
});
