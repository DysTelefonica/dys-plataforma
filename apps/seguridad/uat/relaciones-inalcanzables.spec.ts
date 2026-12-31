import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import pg from "pg";
import { captura, testConBase, titulo } from "./ayudas.js";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CABECERAS_RELACIONES = [
  "IDRegistro",
  "IDTipoRegistro",
  "Tipo",
  "Asunto",
  "Fecha",
  "TdE",
  "TME",
  "TSOL",
  "TIS",
];
const CABECERAS_INALCANZABLES = [
  "NombreTabla",
  "IDRegistro",
  "Tipo",
  "IDAdjunto",
  "NombreAdjuntoLocal",
  "CodigoAlmacen",
  "FechaAdjunto",
  "Cifrado",
  "Motivo",
];

const filtrosRelaciones = (p: Page) =>
  p.getByRole("form", { name: "Filtros de registros con relaciones" });
const listadoRelaciones = (p: Page) =>
  p.getByRole("region", { name: "Listado de registros con relaciones" });
const panelDetalle = (p: Page) => p.getByRole("complementary", { name: "Detalle de relaciones" });
const resumenKpi = (p: Page) => p.getByRole("region", { name: "Resumen de la comprobación" });
const resultadoInalcanzables = (p: Page) =>
  p.getByRole("region", { name: "Resultado de anexos inalcanzables" });

async function leerLibroDescargado(
  ruta: string,
): Promise<{ bytes: Buffer; libro: ExcelJS.Workbook }> {
  const bytes = readFileSync(ruta);
  expect(bytes.subarray(0, 2).toString("ascii")).toBe("PK");
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(bytes as never);
  return { bytes, libro };
}

function cabecerasDeHoja(hoja: ExcelJS.Worksheet | undefined): string[] {
  const valores = hoja?.getRow(1).values;
  if (!Array.isArray(valores)) return [];
  return valores.slice(1).map((v) => String(v ?? ""));
}

testConBase(titulo("RL01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/relaciones`);
  await expect(
    p.getByRole("heading", { name: "Registros con relaciones", level: 1 }),
  ).toBeVisible();

  // Verify the 8 seeded records participating in relations are listed in Option A split view.
  await expect(listadoRelaciones(p).locator(".resumen-conteo")).toContainText(
    "8 registros con relaciones",
  );
  await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(8);

  const cajaLista = await listadoRelaciones(p).boundingBox();
  const cajaDetalle = await panelDetalle(p).boundingBox();
  expect(cajaLista).not.toBeNull();
  expect(cajaDetalle).not.toBeNull();
  expect((cajaLista as { x: number }).x).toBeLessThan((cajaDetalle as { x: number }).x);

  // Filter by text and clear back to all 8 records.
  await p.locator("#relaciones-q").fill("Oficio de entrada");
  await filtrosRelaciones(p).getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(listadoRelaciones(p).locator(".resumen-conteo")).toContainText(
    "1 registro con relaciones",
  );
  await expect(listadoRelaciones(p)).toContainText("Oficio de entrada prueba 01");

  await filtrosRelaciones(p).getByRole("button", { name: "Limpiar", exact: true }).click();
  await expect(listadoRelaciones(p).locator(".resumen-conteo")).toContainText(
    "8 registros con relaciones",
  );

  // Filter by type 13 (Correspondencia) and open the right detail panel on record #1.
  await p.locator("#relaciones-tipo").selectOption("13");
  await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(1);
  await listadoRelaciones(p)
    .getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ })
    .click();

  await expect(panelDetalle(p).getByRole("heading", { level: 2 })).toContainText(
    "#1 · Oficio de entrada prueba 01",
  );
  const enlaceRelacionado = panelDetalle(p).locator('a[href="/seguridad/registros/5/1"]');
  await expect(enlaceRelacionado).toBeVisible();
  await expect(enlaceRelacionado).toContainText("Buzón TE");
  await expect(enlaceRelacionado).toContainText(
    "#1 · Consulta buzón seguridad industrial prueba 01",
  );
  await expect(enlaceRelacionado).toContainText("El origen es Buzón TE #1");

  await expect(panelDetalle(p)).toContainText("Documentos adjuntos (1)");
  await expect(panelDetalle(p)).toContainText("oficio-entrada-01.pdf");
  await expect(panelDetalle(p).locator(".pill-aviso")).toHaveText("Cifrado");
  const enlaceDescarga = panelDetalle(p).getByRole("link", { name: "Descargar" });
  await expect(enlaceDescarga).toHaveAttribute("href", "/seguridad/api/registros/13/1/adjuntos/3");

  await captura(p, "RL01");

  // Verify clicking "Abrir ficha principal" navigates to the full typed record page.
  await panelDetalle(p).getByRole("link", { name: "Abrir ficha principal" }).click();
  await expect(p).toHaveURL(/\/seguridad\/registros\/13\/1$/);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
});

testConBase(titulo("RL02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/relaciones`);
  await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(8);

  // Export master list to 9-column Excel (IDRegistro..TIS).
  const [descargaLista, respuestaLista] = await Promise.all([
    p.waitForEvent("download"),
    p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/seguridad/api/relaciones/exportar.xlsx",
    ),
    filtrosRelaciones(p).getByRole("button", { name: "Exportar Excel" }).click(),
  ]);
  expect(respuestaLista.status()).toBe(200);
  expect(respuestaLista.headers()["content-type"]).toContain(XLSX_MIME);
  expect(descargaLista.suggestedFilename()).toMatch(/^registros-relacionados-\d{8}\.xlsx$/);

  const rutaLista = await descargaLista.path();
  expect(rutaLista).toBeTruthy();
  const { libro: libroLista } = await leerLibroDescargado(rutaLista as string);
  const hojaLista = libroLista.getWorksheet("Registros relacionados");
  expect(cabecerasDeHoja(hojaLista)).toEqual(CABECERAS_RELACIONES);
  expect(hojaLista?.rowCount).toBe(9);

  // Select Correspondencia #1 and export its related records: the same 9 columns and the origin.
  await listadoRelaciones(p)
    .getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ })
    .click();
  await expect(
    panelDetalle(p).getByRole("button", { name: "Exportar relacionados" }),
  ).toBeEnabled();
  await captura(p, "RL02");

  const [descargaDetalle, respuestaDetalle] = await Promise.all([
    p.waitForEvent("download"),
    p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/seguridad/api/relaciones/13/1/exportar.xlsx",
    ),
    panelDetalle(p).getByRole("button", { name: "Exportar relacionados" }).click(),
  ]);
  expect(respuestaDetalle.status()).toBe(200);
  expect(respuestaDetalle.headers()["content-type"]).toContain(XLSX_MIME);
  expect(descargaDetalle.suggestedFilename()).toMatch(/^relacionados-13-1-\d{8}\.xlsx$/);

  const rutaDetalle = await descargaDetalle.path();
  expect(rutaDetalle).toBeTruthy();
  const { libro: libroDetalle } = await leerLibroDescargado(rutaDetalle as string);
  const hojaDetalle = libroDetalle.getWorksheet("Registros relacionados");
  expect(cabecerasDeHoja(hojaDetalle)).toEqual([...CABECERAS_RELACIONES, "Origen"]);
  expect(hojaDetalle?.rowCount).toBe(2);
  expect(hojaDetalle?.getRow(2).values).toEqual(
    expect.arrayContaining([
      1,
      5,
      "Buzón TE",
      "Consulta buzón seguridad industrial prueba 01",
      "Sí",
      "No",
      "#1 · Buzón TE",
    ]),
  );
});

testConBase(titulo("RL03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });

  const peticionesComprobar: string[] = [];
  p.on("request", (req) => {
    if (new URL(req.url()).pathname === "/seguridad/api/anexos-inalcanzables/comprobar") {
      peticionesComprobar.push(req.method());
    }
  });

  await p.goto(`${url}/seguridad/anexos-inalcanzables`);
  await expect(p.getByRole("heading", { name: "Anexos inalcanzables", level: 1 })).toBeVisible();
  const botonComprobar = p.getByRole("button", { name: "Comprobar anexos ahora" });
  await expect(botonComprobar).toBeVisible();
  await p.waitForLoadState("networkidle");

  // Strictly on-demand: ZERO automatic check calls on page load.
  expect(peticionesComprobar).toHaveLength(0);

  // Trigger the check explicitly and verify KPIs (4 reviewed, 3 accessible, 1 unreachable).
  const [respuesta] = await Promise.all([
    p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/seguridad/api/anexos-inalcanzables/comprobar",
    ),
    botonComprobar.click(),
  ]);
  expect(respuesta.status()).toBe(200);
  expect(peticionesComprobar).toEqual(["POST"]);

  const tarjetas = resumenKpi(p).locator(".kpi-tarjeta");
  await expect(tarjetas).toHaveCount(3);
  await expect(tarjetas.nth(0)).toContainText("Adjuntos revisados");
  await expect(tarjetas.nth(0).locator(".kpi-valor")).toHaveText("4");
  await expect(tarjetas.nth(1)).toContainText("Accesibles en almacén");
  await expect(tarjetas.nth(1).locator(".kpi-valor")).toHaveText("3");
  await expect(tarjetas.nth(2)).toContainText("Inalcanzables");
  await expect(tarjetas.nth(2).locator(".kpi-valor")).toHaveText("1");

  // Verify the missing attachment (`21_00004.pdf`) appears with direct link to record #1 of ENS.
  const tabla = resultadoInalcanzables(p);
  await expect(tabla.locator("tbody tr")).toHaveCount(1);
  await expect(tabla).toContainText("evaluacion-ens-01.pdf");
  await expect(tabla).toContainText("21_00004.pdf");
  await expect(tabla).toContainText("tbensserviciostelefonica");
  const enlaceFicha = tabla.getByRole("link", { name: "Abrir ficha" });
  await expect(enlaceFicha).toHaveAttribute("href", "/seguridad/registros/21/1");

  await captura(p, "RL03");

  // Follow direct link to confirm navigation to the parent record page.
  await enlaceFicha.click();
  await expect(p).toHaveURL(/\/seguridad\/registros\/21\/1$/);
  await expect(
    p.getByRole("heading", { name: "#1 · Evaluación ENS servicio prueba 01", level: 1 }),
  ).toBeVisible();
});

testConBase(titulo("RL04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/anexos-inalcanzables`);
  await p.getByRole("button", { name: "Comprobar anexos ahora" }).click();
  await expect(resultadoInalcanzables(p)).toContainText("evaluacion-ens-01.pdf");

  const botonExportar = resultadoInalcanzables(p).getByRole("button", { name: "Exportar Excel" });
  await expect(botonExportar).toBeEnabled();

  const [descarga, respuesta] = await Promise.all([
    p.waitForEvent("download"),
    p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/seguridad/api/anexos-inalcanzables/exportar.xlsx",
    ),
    botonExportar.click(),
  ]);
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-type"]).toContain(XLSX_MIME);
  expect(descarga.suggestedFilename()).toMatch(/^anexos-inalcanzables-\d{8}\.xlsx$/);

  const rutaDescarga = await descarga.path();
  expect(rutaDescarga).toBeTruthy();
  const { libro } = await leerLibroDescargado(rutaDescarga as string);
  const hoja = libro.getWorksheet("Anexos inalcanzables");
  expect(cabecerasDeHoja(hoja)).toEqual(CABECERAS_INALCANZABLES);
  expect(hoja?.rowCount).toBe(2);

  // Verify expected unreachable metadata and confirm NO server/temp directory path is leaked.
  const celdas: string[] = [];
  hoja?.eachRow((fila) => {
    fila.eachCell((celda) => {
      celdas.push(String(celda.value ?? ""));
    });
  });
  const textoLibro = celdas.join("\n");
  expect(textoLibro).toContain("evaluacion-ens-01.pdf");
  expect(textoLibro).toContain("21_00004.pdf");
  expect(textoLibro).toContain("tbensserviciostelefonica");
  expect(textoLibro).not.toContain("seguridad-anexos-uat");
  expect(textoLibro).not.toMatch(/[A-Za-z]:\\|\/tmp\/|\\\\/);

  await captura(p, "RL04");
});

testConBase(titulo("RL05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/anexos-inalcanzables`);
  await p.getByRole("button", { name: "Comprobar anexos ahora" }).click();
  await expect(resultadoInalcanzables(p)).toContainText("evaluacion-ens-01.pdf");

  // Switch to dark mode via the shared header selector.
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
  await captura(p, "RL05", "-oscuro");

  // Verify mobile viewport (390 px) without horizontal overflow on Anexos inalcanzables.
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(p.getByRole("heading", { name: "Anexos inalcanzables", level: 1 })).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);

  // Verify mobile viewport (390 px) without horizontal overflow on Registros con relaciones.
  await p.goto(`${url}/seguridad/relaciones`);
  await expect(
    p.getByRole("heading", { name: "Registros con relaciones", level: 1 }),
  ).toBeVisible();
  await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(8);
  await listadoRelaciones(p)
    .getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ })
    .click();
  await expect(panelDetalle(p).getByRole("link", { name: "Abrir ficha principal" })).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await captura(p, "RL05");
});

testConBase(titulo("RL06"), async ({ page: p, abrir, servidorConBase }) => {
  const { url } = await abrir({});
  const suplantacion = { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "ver" };
  const viendo = await abrir({ cambios: { suplantacion } });
  const base = new pg.Client({ connectionString: servidorConBase.databaseUrl });
  await base.connect();
  let peticiones = 0;
  let caido = false;
  let soltar = () => {};
  const retenida = new Promise<void>((sigue) => {
    soltar = sigue;
  });
  await p.route("**/api/anexos-inalcanzables/recuento", async (ruta) => {
    peticiones += 1;
    if (caido) return ruta.fulfill({ status: 503, json: { error: "Fallo de prueba." } });
    await retenida;
    await ruta.continue();
  });
  const tarjeta = p.getByRole("main").getByRole("link", { name: /Anexos inalcanzables/ });
  const nombre = tarjeta.locator("b");
  const menu = p.getByRole("navigation", { name: "Menú principal de Seguridad" });
  const ir = (seccion: string) => menu.getByRole("link", { name: seccion, exact: true }).click();
  try {
    await p.clock.install();
    await p.goto(`${url}/seguridad/`);
    await expect(nombre).toHaveText("Anexos inalcanzables");
    await expect.poll(() => peticiones).toBe(1);
    soltar();
    await expect(nombre).toHaveText("Anexos inalcanzables (1)");
    await captura(p, "RL06", "-claro");

    // Coming back within ten minutes does not ask again, although it is out of sight most of them.
    await ir("Ayuda");
    await p.clock.fastForward("09:00");
    await ir("Inicio");
    await expect(nombre).toHaveText("Anexos inalcanzables (1)");
    expect(peticiones).toBe(1);

    // After the check of its page, the number is that one.
    await base.query(`INSERT INTO seguridad_legacy.tb0adjuntos
      (idregistro, idtiporegistro, fechaadjunto, nombreadjuntolocal, nombreadjunto, adjuntoencriptado)
      VALUES (1, 13, now(), 'prueba-rl06.pdf', '13_99999.pdf', 'No')`);
    await ir("Anexos inalcanzables");
    await p.getByRole("button", { name: "Comprobar anexos ahora" }).click();
    await expect(resumenKpi(p).locator(".kpi-valor")).toHaveText(["5", "3", "2"]);
    await ir("Inicio");
    await expect(nombre).toHaveText("Anexos inalcanzables (2)");
    expect(peticiones).toBe(1);

    // It is asked again after removing one here, and the focus is not lost with the button that opened the dialog.
    await p.goto(`${url}/seguridad/registros/13/1`);
    await ir("Inicio");
    await expect(nombre).toHaveText("Anexos inalcanzables (2)");
    expect(peticiones).toBe(2);
    await p.goBack();
    await p.getByRole("button", { name: "Quitar adjunto prueba-rl06.pdf" }).click();
    await p.getByRole("button", { name: "Eliminar adjunto", exact: true }).click();
    await expect(p.getByText("Documento adjunto eliminado correctamente.")).toBeVisible();
    await expect(p.getByRole("main")).toBeFocused();
    await ir("Inicio");
    await expect(nombre).toHaveText("Anexos inalcanzables (1)");
    expect(peticiones).toBe(3);

    // When it cannot be known it says so, and only until the next time.
    await ir("Ayuda");
    await p.clock.fastForward("11:00");
    caido = true;
    await ir("Inicio");
    await expect(tarjeta).toContainText("No se ha podido comprobar cuántos hay.");
    await expect(nombre).toHaveText("Anexos inalcanzables");
    await ir("Ayuda");
    caido = false;
    await ir("Inicio");
    await expect(nombre).toHaveText("Anexos inalcanzables (1)");
    expect(peticiones).toBe(5);

    // Viewing as another person there is a number, but nothing to create.
    await expect(p.getByRole("button", { name: "Nuevo registro", exact: true })).toBeVisible();
    await p.goto(`${viendo.url}/seguridad/`);
    await expect(nombre).toHaveText("Anexos inalcanzables (1)");
    await expect(p.getByRole("button", { name: "Nuevo registro", exact: true })).toHaveCount(0);
    await p.evaluate(() => {
      document.documentElement.dataset.tema = "oscuro";
    });
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "RL06", "-oscuro-movil");
  } finally {
    await base.query(
      "DELETE FROM seguridad_legacy.tb0adjuntos WHERE nombreadjunto = '13_99999.pdf'",
    );
    await base.end();
  }
});
