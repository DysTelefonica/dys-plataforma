import { expect } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

// tests/config.test.ts proves that the server sends the flag; MA05, that the notice is absent without it.
test(titulo("MA07"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.route("**/seguridad/api/me", async (ruta) => {
    const respuesta = await ruta.fetch();
    await ruta.fulfill({
      response: respuesta,
      json: { ...(await respuesta.json()), entornoPruebas: true },
    });
  });
  const aviso = p.getByRole("note", { name: "Entorno de pruebas" });
  for (const [nombre, width, height] of [
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    for (const ruta of ["", "buscador", "ayuda"]) {
      await p.goto(`${url}/seguridad/${ruta}`);
      await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(aviso).toHaveText("Entorno de pruebas: los datos no son reales.");
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(aviso).toBeInViewport({ ratio: 1 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
    await p.goto(`${url}/seguridad/`);
    await expect(aviso).toBeVisible();
    await captura(p, "MA07", nombre);
  }
});
