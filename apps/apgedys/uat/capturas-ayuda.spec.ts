import { join } from "node:path";
import { expect } from "@playwright/test";
import { EVIDENCIAS, test, titulo } from "./ayudas.js";

test(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/apgedys/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    type: "webp",
    quality: 80,
    animations: "disabled",
  });
});
