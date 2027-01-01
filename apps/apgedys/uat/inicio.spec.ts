import { expect } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

const AREAS = {
  "Ámbito técnico": [
    "DPDs",
    "Facturación y visado técnico",
    "Expedientes, ofertas y visado documental",
    "Consultas, informes y anexos técnicos",
  ],
  "Ámbito económico": [
    "Proyectos y pedidos",
    "Cestas, condicionamientos y adjudicación",
    "Facturación, pagos NoDYS y GTV",
    "Suministradores, provisiones y tareas",
  ],
};

test(titulo("IN01"), async ({ page: p, abrir }) => {
  for (const permiso of [
    "EsUsuarioAdministrador",
    "EsUsuarioCalidad",
    "EsUsuarioEconomia",
    "EsUsuarioSecretaria",
    "EsUsuarioTecnico",
  ] as const) {
    const { url } = await abrir({ permisos: { [permiso]: true } });
    await p.goto(`${url}/apgedys/`);
    for (const [ambito, areas] of Object.entries(AREAS)) {
      const bloque = p.getByRole("region", { name: ambito, exact: true });
      await expect(bloque.locator(".tarjeta b")).toHaveText(areas);
      for (const tarjeta of await bloque.getByRole("button").all()) {
        await expect(tarjeta).toHaveAttribute("aria-disabled", "true");
        await expect(tarjeta).toContainText("Próximamente");
      }
    }
  }
  for (const esquema of ["light", "dark"] as const) {
    await p.emulateMedia({ colorScheme: esquema });
    for (const width of [360, 390, 1366]) {
      await p.setViewportSize({ width, height: 900 });
      const [a, b] = await p
        .locator(".pane")
        .evaluateAll((e) => e.map((x) => x.getBoundingClientRect().top));
      expect(a === b).toBe(width === 1366);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await captura(p, "IN01", `-${esquema === "dark" ? "oscuro" : "claro"}-${width}`);
    }
  }
});
