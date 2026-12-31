import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import pg from "pg";
import { IDS_TIPOS_CERTIFICADOS } from "../src/shared/tipos.js";
import { captura, testConBase, titulo } from "./ayudas.js";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const juridicas = (p: Page) => p.getByRole("group", { name: "Entidades jurídicas" });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados de búsqueda" });
const vistaRapida = (p: Page) =>
  p.getByRole("complementary", { name: "Vista rápida del registro" });

async function leerLibroDescargado(
  ruta: string,
): Promise<{ bytes: Buffer; libro: ExcelJS.Workbook }> {
  const bytes = readFileSync(ruta);
  expect(bytes.subarray(0, 2).toString("ascii")).toBe("PK");
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(bytes as never);
  return { bytes, libro };
}

testConBase(titulo("BU01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/buscador`);
  await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();

  // Without any filter or type selected, the search refuses to scan all 21 tables.
  await expect(
    resultados(p).getByText("Indique algún criterio o seleccione un tipo para buscar"),
  ).toBeVisible();
  await expect(
    resultados(p).getByRole("heading", { name: "Busque en los 21 tipos de Seguridad" }),
  ).toBeVisible();
  await expect(resultados(p).locator("table.tabla-registros")).toHaveCount(0);
  await expect(resultados(p).getByRole("button", { name: "Exportar Excel" })).toBeDisabled();

  // Verify the 21 certified types are loaded and ID 14 does not exist.
  await expect(p.locator("#buscador-tipo option")).toHaveCount(22);
  const valoresTipos = await p
    .locator("#buscador-tipo option")
    .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
  expect(valoresTipos).toEqual(["", ...IDS_TIPOS_CERTIFICADOS.map(String)]);
  expect(valoresTipos).not.toContain("14");

  // Accent-insensitive text search across all 21 types.
  await p.locator("#buscador-q").fill("Oficio de entrada");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("1 registro encontrado");
  await expect(resultados(p).locator("tbody tr")).toHaveCount(1);
  await expect(resultados(p)).toContainText("Oficio de entrada prueba 01");
  await expect(resultados(p)).toContainText("Correspondencia");

  // Clear and verify empty guard returns.
  await p.getByRole("button", { name: "Limpiar", exact: true }).click();
  await expect(
    resultados(p).getByText("Indique algún criterio o seleccione un tipo para buscar"),
  ).toBeVisible();

  // Single jurídica filter (TIS): 4 seeded rows across types 6, 11, 18, and 22.
  await juridicas(p).getByRole("button", { name: "TIS", exact: true }).click();
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("4 registros encontrados");
  await expect(resultados(p).locator("tbody tr")).toHaveCount(4);
  await expect(resultados(p)).toContainText("Guía técnica ENS prueba 02");
  await captura(p, "BU01");

  // Combined jurídicas filter (TdE AND TSOL): only Plans row #2 has both active.
  await p.getByRole("button", { name: "Limpiar", exact: true }).click();
  await juridicas(p).getByRole("button", { name: "TdE", exact: true }).click();
  await juridicas(p).getByRole("button", { name: "TSOL", exact: true }).click();
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("1 registro encontrado");
  await expect(resultados(p)).toContainText("Procedimiento gestión incidentes prueba 02");
});

testConBase(titulo("BU02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/buscador?modo=avanzada`);
  await expect(
    p.getByRole("heading", { name: "Búsqueda avanzada por tipo", level: 1 }),
  ).toBeVisible();
  await expect(p.locator("#panel-mas-filtros")).toBeVisible();

  // Type 13: Correspondencia specific filters + static & DISTINCT ComboBox values.
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(p.locator("#titulo-campos-tipo")).toHaveText(
    "Filtros específicos · 13. Correspondencia",
  );
  await expect
    .poll(() => p.locator("#campo-tipocorrespondenciaacreditacionsistema option").allTextContents())
    .toEqual(expect.arrayContaining(["Todos", "Entrada", "Salida"]));
  await expect
    .poll(() => p.locator("#campo-modoentradacorrespondencia option").allTextContents())
    .toEqual(
      expect.arrayContaining(["Todos", "Buzón", "Correo certificado", "Correo Postal", "Mano"]),
    );
  await expect
    .poll(() => p.locator("#campo-modosalidacorrespondencia option").allTextContents())
    .toEqual(expect.arrayContaining(["Todos", "Buzón", "Correo Postal", "Mano", "Valija"]));
  await expect
    .poll(() => p.locator("#campo-soportecorrespondencia option").allTextContents())
    .toEqual(expect.arrayContaining(["Todos", "Digital", "Papel"]));

  await p.locator("#campo-tipocorrespondenciaacreditacionsistema").selectOption("Entrada");
  await p.locator("#campo-referenciacorrespondencia").fill("COR-PRUEBA-001");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("1 registro encontrado");
  await expect(resultados(p)).toContainText("Oficio de entrada prueba 01");
  await expect(resultados(p)).not.toContainText("Oficio de salida prueba 02");
  await captura(p, "BU02");

  // Type 22: Normativas specific filters + DISTINCT ComboBoxes.
  await p.locator("#buscador-tipo").selectOption("22");
  await expect(p.locator("#titulo-campos-tipo")).toHaveText("Filtros específicos · 22. Normativas");
  await expect
    .poll(() => p.locator("#campo-clasificacionauditoria option").allTextContents())
    .toEqual(expect.arrayContaining(["Todos", "General", "Técnica"]));
  await expect
    .poll(() => p.locator("#campo-soportenormativa option").allTextContents())
    .toEqual(expect.arrayContaining(["Todos", "Digital"]));

  await p.locator("#campo-clasificacionauditoria").selectOption("Técnica");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("1 registro encontrado");
  await expect(resultados(p)).toContainText("Guía técnica ENS prueba 02");
  await expect(resultados(p)).not.toContainText("Normativa interna clasificación prueba 01");
  await captura(p, "BU02", "-normativas");
});

testConBase(titulo("BU03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/buscador`);
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(resultados(p).locator("tbody tr")).toHaveCount(2);
  await expect(vistaRapida(p)).toHaveCount(0);

  // Select row #1 (Correspondencia) to open the Option C lateral quick preview.
  await resultados(p)
    .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
    .click();
  await expect(vistaRapida(p)).toBeVisible();
  await expect(vistaRapida(p).getByRole("heading", { level: 2 })).toContainText(
    "#1 · Oficio de entrada prueba 01",
  );
  await expect(vistaRapida(p)).toContainText("Correspondencia sintética 01.");
  await expect(vistaRapida(p)).toContainText("COR-PRUEBA-001");
  await expect(vistaRapida(p)).toContainText("Organismo Prueba A");
  await expect(vistaRapida(p)).toContainText("Correo certificado");
  await expect(vistaRapida(p)).toContainText("Adjuntos (1)");
  await expect(vistaRapida(p)).toContainText("oficio-entrada-01.pdf");
  await expect(vistaRapida(p)).toContainText("Cifrado");
  await expect(vistaRapida(p)).toContainText("Registros relacionados (1)");
  await expect(vistaRapida(p)).toContainText(/origen/);
  await expect(vistaRapida(p)).toContainText("Consulta buzón seguridad industrial prueba 01");
  await captura(p, "BU03");

  // Verify the related record links directly to its full typed record view (/registros/5/1).
  const enlaceRelacion = vistaRapida(p).getByRole("link", {
    name: /Consulta buzón seguridad industrial prueba 01/,
  });
  await expect(enlaceRelacion).toBeVisible();
  await expect(enlaceRelacion).toHaveAttribute("href", "/seguridad/registros/5/1");

  // Close the lateral panel and reopen it on row #2.
  await vistaRapida(p).getByRole("button", { name: "Cerrar vista rápida" }).click();
  await expect(vistaRapida(p)).toHaveCount(0);

  await resultados(p)
    .getByRole("button", { name: /Abrir vista rápida del registro 2 de Correspondencia/ })
    .click();
  await expect(vistaRapida(p)).toBeVisible();
  await expect(vistaRapida(p).getByRole("heading", { level: 2 })).toContainText(
    "#2 · Oficio de salida prueba 02",
  );
  await expect(vistaRapida(p)).toContainText("COR-PRUEBA-002");
  await expect(vistaRapida(p)).toContainText("Valija");
});

testConBase(titulo("BU04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/buscador`);
  await p.getByRole("button", { name: "Catálogo de tipos", exact: true }).click();

  const dialogo = p.getByRole("dialog", { name: /Catálogo de tipos de registro/ });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByRole("heading", { level: 2 })).toHaveText(
    "Catálogo de tipos de registro (21)",
  );
  await expect(dialogo.locator("tbody tr")).toHaveCount(21);

  const idsTabla = await dialogo
    .locator("tbody tr td.col-id")
    .evaluateAll((celdas) => celdas.map((c) => Number(c.textContent?.trim())));
  expect(idsTabla).toEqual([...IDS_TIPOS_CERTIFICADOS]);
  expect(idsTabla).not.toContain(14);
  await captura(p, "BU04");

  // Filter catalog by name.
  await dialogo.locator("#filtro-catalogo-tipos").fill("Normativas");
  await expect(dialogo.locator("tbody tr")).toHaveCount(1);
  await expect(dialogo.locator("tbody")).toContainText("Normativas");

  // Export catalog to Excel and validate ZIP/XLSX signature, headers, and rows.
  const exportar = async () => {
    const [descarga, respuesta] = await Promise.all([
      p.waitForEvent("download"),
      p.waitForResponse((r) => new URL(r.url()).pathname === "/seguridad/api/tipos/exportar.xlsx"),
      dialogo.getByRole("button", { name: "Exportar Excel" }).click(),
    ]);
    expect(respuesta.status()).toBe(200);
    expect(respuesta.headers()["content-type"]).toContain(XLSX_MIME);
    expect(descarga.suggestedFilename()).toMatch(/^tipos-registro-seguridad-\d{8}\.xlsx$/);

    const rutaDescarga = await descarga.path();
    expect(rutaDescarga).toBeTruthy();
    const { libro } = await leerLibroDescargado(rutaDescarga as string);
    return libro.getWorksheet("Tipos de registro");
  };
  await dialogo.locator("#filtro-catalogo-tipos").fill("");
  const hoja = await exportar();
  expect(hoja?.rowCount).toBe(22);
  const idsExportados: number[] = [];
  hoja?.eachRow((fila, num) => {
    if (num > 1) idsExportados.push(Number(fila.getCell(1).value));
  });
  expect(idsExportados).toEqual([...IDS_TIPOS_CERTIFICADOS]);
  expect(idsExportados).not.toContain(14);

  // Filtered, only the types that are seen, with their short name.
  await dialogo.locator("#filtro-catalogo-tipos").fill("nombramiento");
  await expect(dialogo.locator("tbody tr")).toHaveCount(1);
  const filtrada = await exportar();
  expect(filtrada?.rowCount).toBe(2);
  expect(filtrada?.getRow(2).getCell(1).value).toBe(6);
  expect(filtrada?.getRow(2).getCell(2).value).toBe("Nombramiento JS");
  await captura(p, "BU04", "-filtrado");

  // Start a new record of a type from its row.
  await dialogo.getByRole("button", { name: "Nuevo registro de Nombramiento JS" }).click();
  await expect(dialogo).toHaveCount(0);
  const alta = p.getByRole("dialog", { name: "Nuevo registro de Seguridad" });
  await expect(alta.getByLabel("Tipo de registro")).toHaveValue("6");
  await expect(alta.getByRole("heading", { name: /^Campos específicos/ })).toBeVisible();
  await alta.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(alta).toHaveCount(0);
});

testConBase(titulo("BU05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.goto(`${url}/seguridad/buscador`);
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(resultados(p).locator("tbody tr")).toHaveCount(2);

  await p.locator("#campo-referenciacorrespondencia").fill("COR-PRUEBA-001");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(resultados(p).locator(".resumen-conteo")).toContainText("1 registro encontrado");
  await expect(resultados(p)).toContainText("Oficio de entrada prueba 01");
  await captura(p, "BU05");

  const [descarga, respuesta] = await Promise.all([
    p.waitForEvent("download"),
    p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/seguridad/api/registros/exportar.xlsx",
    ),
    resultados(p).getByRole("button", { name: "Exportar Excel" }).click(),
  ]);
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-type"]).toContain(XLSX_MIME);
  expect(descarga.suggestedFilename()).toMatch(/^registros-tipo-13-\d{8}\.xlsx$/);

  const rutaDescarga = await descarga.path();
  expect(rutaDescarga).toBeTruthy();
  const { libro } = await leerLibroDescargado(rutaDescarga as string);
  const hoja = libro.getWorksheet("Registros");
  expect(hoja?.rowCount).toBe(2);
  expect(hoja?.getRow(2).values).toEqual(
    expect.arrayContaining([1, 13, "Correspondencia", "Oficio de entrada prueba 01"]),
  );
});

testConBase(titulo("BU06"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/buscador`);
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(resultados(p).locator("tbody tr")).toHaveCount(2);
  await resultados(p)
    .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
    .click();
  await expect(vistaRapida(p)).toBeVisible();
  await expect(vistaRapida(p)).toContainText("COR-PRUEBA-001");

  // Switch to dark mode via the shared header selector.
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
  await captura(p, "BU06", "-oscuro");

  // Check mobile viewport (390 px) in dark mode without horizontal overflow.
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await captura(p, "BU06");
});

testConBase(titulo("BU07"), async ({ page: p, abrir, servidorConBase }) => {
  const { url } = await abrir({});
  const base = new pg.Client({ connectionString: servidorConBase.databaseUrl });
  await base.connect();
  try {
    await base.query(`INSERT INTO seguridad_legacy.tb0herramientadocayuda VALUES
      ('Form0RegistrosBusquedaAvanzada', 'manual-seguridad-prueba.pdf'),
      ('FormCorrespondenciaBusqueda', 'guia-correspondencia-prueba.pdf')`);
    const ayuda = p.getByRole("main").getByRole("region", { name: "Documentación de ayuda" });
    const enlaces = ayuda.getByRole("link");
    await p.goto(`${url}/seguridad/buscador?modo=avanzada`);
    await expect(enlaces).toHaveText(["manual-seguridad-prueba.pdf"]);
    await p.locator("#buscador-tipo").selectOption("13");
    await expect(enlaces).toHaveText([
      "guia-correspondencia-prueba.pdf",
      "manual-seguridad-prueba.pdf",
    ]);
    const [descarga] = await Promise.all([p.waitForEvent("download"), enlaces.first().click()]);
    expect(descarga.suggestedFilename()).toBe("guia-correspondencia-prueba.pdf");
    expect(await descarga.failure()).toBeNull();
    await captura(p, "BU07", "-claro");

    // New record: the document of the record form of the chosen type, and nothing where there is none.
    await p.goto(`${url}/seguridad/buscador`);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    const modal = p.getByRole("dialog", { name: "Nuevo registro de Seguridad" });
    const respuesta = (tipo: number) =>
      p.waitForResponse((r) =>
        r.url().endsWith(`/ayuda-documental?pantalla=registro&tipo=${tipo}`),
      );
    await Promise.all([respuesta(18), modal.getByLabel("Tipo de registro").selectOption("18")]);
    await expect(modal.getByLabel("Referencia", { exact: true })).toBeVisible();
    await expect(ayuda).toHaveCount(0);
    await modal.getByLabel("Tipo de registro").selectOption("13");
    await expect(enlaces).toHaveText(["guia-correspondencia-prueba.pdf"]);
    await p.evaluate(() => {
      document.documentElement.dataset.tema = "oscuro";
    });
    await captura(p, "BU07", "-alta-oscuro");
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "BU07", "-alta-movil");
  } finally {
    await base.query(
      "DELETE FROM seguridad_legacy.tb0herramientadocayuda WHERE nombreformulario LIKE '%Busqueda%'",
    );
    await base.end();
  }
});
