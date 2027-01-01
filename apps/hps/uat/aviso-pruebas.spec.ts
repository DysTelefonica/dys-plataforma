import { expect } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

// A test installation. MA05 proves that the notice is absent by default.
test.use({ entorno: { ENTORNO_PRUEBAS: "1" } });

test(titulo("MA07"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  const aviso = p.getByRole("note", { name: "Entorno de pruebas" });
  for (const [nombre, width, height] of [
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    for (const ruta of ["", "consultas", "ayuda"]) {
      await p.goto(`${url}/hps/${ruta}`);
      await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(aviso).toHaveText("Entorno de pruebas: los datos no son reales.");
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(aviso).toBeInViewport({ ratio: 1 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
    await p.goto(`${url}/hps/`);
    await expect(aviso).toBeVisible();
    await captura(p, "MA07", nombre);
  }
  // The application menu opens over the notice, not under it.
  await p
    .getByRole("button", { name: /Cambiar de aplicación|HPS/ })
    .first()
    .click();
  await captura(p, "MA07", "-menu");
});
