import { join } from "node:path";
import { expect } from "@playwright/test";
import { EVIDENCIAS, testConBase, titulo } from "./ayudas.js";

testConBase(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await expect(p.getByText("Anexos inalcanzables (1)")).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/buscador`);
  await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(p.getByText("Oficio de entrada prueba 01")).toBeVisible();
  await p
    .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
    .click();
  const panel = p.locator("aside.vista-rapida");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("COR-PRUEBA-001");
  await expect(panel).toContainText("oficio-entrada-01.pdf");
  await p.screenshot({
    path: join(EVIDENCIAS, "buscador.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
  const panelLateral = p.locator("aside.ficha-lateral");
  await expect(panelLateral).toBeVisible();
  await expect(panelLateral).toContainText("oficio-entrada-01.pdf");
  await expect(panelLateral).toContainText("guia-correspondencia-prueba.pdf");
  const datos = p.locator(".ficha-principal");
  await expect(datos).toBeVisible();
  await expect(datos).toContainText("COR-PRUEBA-001");
  await expect(datos).toContainText("Organismo Prueba A");
  await p.screenshot({
    path: join(EVIDENCIAS, "ficha.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/relaciones`);
  await expect(
    p.getByRole("heading", { name: "Registros con relaciones", level: 1 }),
  ).toBeVisible();
  await expect(p.getByText("Oficio de entrada prueba 01")).toBeVisible();
  await p.getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ }).click();
  const panel = p.getByRole("complementary", { name: "Detalle de relaciones" });
  await expect(panel.getByRole("link", { name: "Abrir ficha principal" })).toBeVisible();
  await expect(panel).toContainText("Consulta buzón seguridad industrial prueba 01");
  await expect(panel).toContainText("oficio-entrada-01.pdf");
  await p.screenshot({
    path: join(EVIDENCIAS, "relaciones.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/anexos-inalcanzables`);
  await expect(p.getByRole("heading", { name: "Anexos inalcanzables", level: 1 })).toBeVisible();
  await p.getByRole("button", { name: "Comprobar anexos ahora" }).click();
  const resumen = p.getByRole("region", { name: "Resumen de la comprobación" });
  await expect(resumen).toBeVisible();
  await expect(resumen).toContainText("Adjuntos revisados");
  await expect(p.getByRole("region", { name: "Resultado de anexos inalcanzables" })).toContainText(
    "evaluacion-ens-01.pdf",
  );
  await p.screenshot({
    path: join(EVIDENCIAS, "anexos-inalcanzables.webp"),
    animations: "disabled",
  });
});
