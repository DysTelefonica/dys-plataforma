import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { captura, testConBase, titulo } from "./ayudas.js";

const resultados = (p: Page) => p.getByRole("region", { name: "Resultados de búsqueda" });
const vistaRapida = (p: Page) =>
  p.getByRole("complementary", { name: "Vista rápida del registro" });
const panelContexto = (p: Page) =>
  p.getByRole("complementary", { name: "Documentos adjuntos, relaciones y ayuda" });
const columnaDatos = (p: Page) => p.locator(".ficha-principal");

testConBase(
  `${titulo("FI01")} [SEG-006/abrir-la-ficha] [SEG-015/ver-los-relacionados] [SEG-111/consultar-la-ficha] [SEG-117/ver-los-adjuntos]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/buscador`);
    await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();

    // Filter by type 13 (Correspondencia), open quick preview on row #1, and navigate to the full record view.
    await p.locator("#buscador-tipo").selectOption("13");
    await expect(resultados(p).locator("tbody tr")).toHaveCount(2);
    await resultados(p)
      .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
      .click();
    await expect(vistaRapida(p)).toBeVisible();
    await vistaRapida(p).getByRole("link", { name: "Abrir ficha completa" }).click();

    await expect(p).toHaveURL(/\/seguridad\/registros\/13\/1$/);
    await expect(
      p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
    ).toBeVisible();

    // Verify Option A layout at 1366 px: left context panel strictly to the left of right typed-data column.
    await expect(panelContexto(p)).toBeVisible();
    await expect(columnaDatos(p)).toBeVisible();
    const cajaIzquierda = await panelContexto(p).boundingBox();
    const cajaDerecha = await columnaDatos(p).boundingBox();
    expect(cajaIzquierda).not.toBeNull();
    expect(cajaDerecha).not.toBeNull();
    expect((cajaIzquierda as { x: number }).x).toBeLessThan((cajaDerecha as { x: number }).x);

    // Verify header metadata, typed fields, notes, encrypted attachment, relation, and contextual help doc.
    await expect(p.locator(".ficha-cabecera")).toContainText("13 · Correspondencia");
    await expect(p.locator(".ficha-cabecera")).toContainText("TdE: Sí");

    await expect(columnaDatos(p)).toContainText("COR-PRUEBA-001");
    await expect(columnaDatos(p)).toContainText("Organismo Prueba A");
    await expect(columnaDatos(p).getByRole("heading", { name: "Notas", level: 2 })).toBeVisible();
    await expect(columnaDatos(p)).toContainText("Correspondencia sintética 01.");

    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
    await expect(panelContexto(p)).toContainText("oficio-entrada-01.pdf");
    await expect(panelContexto(p).locator(".pill-aviso")).toHaveText("Cifrado");

    const enlaceRelacion = panelContexto(p).locator('a[href="/seguridad/registros/5/1"]');
    await expect(enlaceRelacion).toBeVisible();
    await expect(enlaceRelacion).toContainText("Buzón TE");
    await expect(enlaceRelacion).toContainText(
      "#1 · Consulta buzón seguridad industrial prueba 01",
    );

    await expect(panelContexto(p)).toContainText("Documentación de ayuda (1)");
    await expect(panelContexto(p)).toContainText("guia-correspondencia-prueba.pdf");

    await captura(p, "FI01");
  },
);

testConBase(`${titulo("FI02")} [SEG-060/abrir-el-adjunto]`, async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();

  const itemAdjunto = panelContexto(p).locator(".ficha-adjunto-item", {
    hasText: "oficio-entrada-01.pdf",
  });
  await expect(itemAdjunto).toBeVisible();
  await expect(itemAdjunto.locator(".pill-aviso")).toHaveText("Cifrado");

  // Download encrypted attachment and verify HTTP 200, Content-Disposition, filename, and PDF bytes.
  const enlaceDescarga = itemAdjunto.getByRole("link", { name: "Descargar" });
  const [descarga] = await Promise.all([p.waitForEvent("download"), enlaceDescarga.click()]);
  expect(descarga.suggestedFilename()).toBe("oficio-entrada-01.pdf");

  const rutaDescarga = await descarga.path();
  expect(rutaDescarga).toBeTruthy();
  const bytes = readFileSync(rutaDescarga as string);
  expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

  const respuesta = await p.request.get(`${url}/seguridad/api/registros/13/1/adjuntos/3`);
  expect(respuesta.status()).toBe(200);
  const disposicion = respuesta.headers()["content-disposition"] ?? "";
  expect(disposicion).toContain("attachment");
  expect(disposicion).toContain('filename="oficio-entrada-01.pdf"');

  // Verify missing file on disk (`21_00004.pdf` intentionally omitted) returns a controlled 404.
  const respuestaFaltante = await p.request.get(`${url}/seguridad/api/registros/21/1/adjuntos/4`);
  expect(respuestaFaltante.status()).toBe(404);
  const cuerpoFaltante = (await respuestaFaltante.json()) as { error?: string };
  expect(cuerpoFaltante.error).toBe("No se ha encontrado el documento adjunto.");

  await captura(p, "FI02");
});

testConBase(
  `${titulo("FI03")} [SEG-083/abrir-la-ficha] [SEG-092/ver-los-relacionados]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.goto(`${url}/seguridad/registros/13/1`);
    await expect(
      p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
    ).toBeVisible();

    // Navigate to related record #1 of Buzón TE from the left context panel.
    const enlaceBuzon = panelContexto(p).locator('a[href="/seguridad/registros/5/1"]');
    await expect(enlaceBuzon).toBeVisible();
    await expect(enlaceBuzon).toContainText("Buzón TE");
    await enlaceBuzon.click();

    await expect(p).toHaveURL(/\/seguridad\/registros\/5\/1$/);
    await expect(
      p.getByRole("heading", {
        name: "#1 · Consulta buzón seguridad industrial prueba 01",
        level: 1,
      }),
    ).toBeVisible();
    await expect(p.locator(".ficha-cabecera")).toContainText("5 · BUZÓN TE_Seguridad_Industrial");
    await expect(columnaDatos(p)).toContainText("prueba03@seguridad.invalid");
    await expect(columnaDatos(p)).toContainText("buzon.prueba@seguridad.invalid");
    await expect(columnaDatos(p)).toContainText("Nota breve de buzón prueba 01.");
    await expect(panelContexto(p)).toContainText("consulta-buzon-01.pdf");

    // Verify reverse bidirectional relation back to Correspondencia #1.
    const enlaceCorrespondencia = panelContexto(p).locator('a[href="/seguridad/registros/13/1"]');
    await expect(enlaceCorrespondencia).toBeVisible();
    await expect(enlaceCorrespondencia).toContainText("Correspondencia");
    await expect(enlaceCorrespondencia).toContainText("#1 · Oficio de entrada prueba 01");

    await captura(p, "FI03");

    // Navigate back via the reverse relation link to confirm round-trip navigation.
    await enlaceCorrespondencia.click();
    await expect(p).toHaveURL(/\/seguridad\/registros\/13\/1$/);
    await expect(
      p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
    ).toBeVisible();
  },
);

testConBase(`${titulo("FI04")} [SEG-062/abrir-la-ayuda]`, async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();

  const itemAyuda = panelContexto(p).locator(".ficha-ayuda-item", {
    hasText: "guia-correspondencia-prueba.pdf",
  });
  await expect(itemAyuda).toBeVisible();

  const enlaceAyuda = itemAyuda.getByRole("link", { name: "Descargar" });
  const [descarga] = await Promise.all([p.waitForEvent("download"), enlaceAyuda.click()]);
  expect(descarga.suggestedFilename()).toBe("guia-correspondencia-prueba.pdf");

  const rutaDescarga = await descarga.path();
  expect(rutaDescarga).toBeTruthy();
  const bytes = readFileSync(rutaDescarga as string);
  expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

  const respuesta = await p.request.get(
    `${url}/seguridad/api/ayuda-documental/FormCorrespondencia/guia-correspondencia-prueba.pdf`,
  );
  expect(respuesta.status()).toBe(200);
  const disposicion = respuesta.headers()["content-disposition"] ?? "";
  expect(disposicion).toContain("attachment");
  expect(disposicion).toContain('filename="guia-correspondencia-prueba.pdf"');

  await captura(p, "FI04");
});

testConBase(titulo("FI05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
  await expect(panelContexto(p)).toContainText("oficio-entrada-01.pdf");

  // Switch to dark mode via the shared header selector.
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
  await captura(p, "FI05", "-oscuro");

  // Check mobile viewport (390 px) in dark mode without horizontal overflow.
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await captura(p, "FI05");
});
