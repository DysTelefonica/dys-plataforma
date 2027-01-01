import { join } from "node:path";
import { expect } from "@playwright/test";
import { EVIDENCIAS, test, testConBase, titulo } from "./ayudas.js";

test(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true }, cambios: { sub: "900002" } });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/solicitudes`);
  await expect(p.getByText("6 solicitudes", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "solicitudes.webp"), animations: "disabled" });
});
