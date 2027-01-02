import { join } from "node:path";
import { expect } from "@playwright/test";
import { ADMIN, CALIDAD, EVIDENCIAS, testConBase, titulo } from "./ayudas.js";

testConBase(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/`);
  await expect(p.getByRole("link", { name: /^Tareas pendientes 4/ })).toHaveCount(2);
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/solicitudes`);
  await expect(p.getByText("6 solicitudes", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "solicitudes.webp"), animations: "disabled" });
});

testConBase(titulo("CA03"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1366, height: 900 });
  await p.goto(`${url}/condor/solicitudes/1001`);
  await expect(p.locator("dd", { hasText: "(en curso)" })).toBeVisible();
  await expect(p.getByText("Revisión del alcance (Manual)")).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "ficha.webp"), animations: "disabled" });
});

testConBase(titulo("CA04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/peticiones`);
  await expect(p.getByText("3 peticiones", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "peticiones.webp"), animations: "disabled" });
});

testConBase(titulo("CA05"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1366, height: 900 });
  await p.goto(`${url}/condor/peticiones/1`);
  await expect(p.getByRole("link", { name: "Ver expediente" })).toBeVisible();
  await expect(p.getByText("3 peticiones", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "peticion.webp"), animations: "disabled" });
});

testConBase(titulo("CA06"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/expedientes/412`);
  await expect(p.getByRole("region", { name: "Datos del expediente" })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "expediente.webp"), animations: "disabled" });
});

testConBase(titulo("CA07"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/registros/cambios`);
  await expect(p.getByText("4 cambios", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "registros.webp"), animations: "disabled" });
});

testConBase(titulo("CA09"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/condor/expedientes`);
  await expect(p.getByText("3 expedientes", { exact: true })).toBeVisible();
  await p.screenshot({ path: join(EVIDENCIAS, "expedientes.webp"), animations: "disabled" });
});
