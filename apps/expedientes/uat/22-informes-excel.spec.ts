import type { Download, Page } from "@playwright/test";
import ExcelJS from "exceljs";
import {
  abrirBusqueda,
  expect,
  foto as fotoBase,
  fotoLibro,
  iniciarSesion,
  leerLibro,
  test,
  titulo,
} from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de los informes Excel de la búsqueda (uat/datos/casos-informes-excel.json, casos XU*). Datos de
 * uat/datos/preparacion-informes-excel.sql: diez expedientes «UAT informes» (ids 9901-9910, Nº Exp UAT-IN-01
 * a UAT-IN-10). La preparación se aplica aquí y no en global-setup: esos expedientes cambiarían los totales
 * de las demás partes. Ningún caso escribe datos: se pueden ejecutar solos y en cualquier orden.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-informes-excel.sql"));

/** Las listas de la búsqueda tienen su propio scroll: con una ventana más alta se ven enteras. */
const foto = (page: Page, id: string, slug: string) => fotoBase(page, id, slug, { alto: 1100 });

const BUSQUEDA = "q=UAT%20informes";
const lista = (page: Page, id: "am" | "lo" | "ba") => page.locator(`.bq-lc-${id}`);
const botonExcel = (page: Page, id: "am" | "lo" | "ba") =>
  lista(page, id)
    .getByRole("toolbar")
    .getByRole("button", { name: /Exportar a Excel/ });
const dialogo = (page: Page) => page.getByRole("dialog", { name: "Tipo de consulta" });

const CABECERAS_SIMPLE = [
  "Contratistas",
  "Tipo",
  "Título",
  "Nº Exp. Corto",
  "Ejército",
  "Estado",
  "Fecha Inicio",
  "Fecha Fin",
  "Jefe Proyecto",
  "Calidad",
  "Seguridad",
  "EnlazadoE2E",
  "OrdinalE2E",
];

async function leer(descarga: Download) {
  return leerLibro((await descarga.path()) as string);
}

type Libro = Awaited<ReturnType<typeof leer>>;

/** Lo que se ve del libro descargado: sus cabeceras y celdas, leídas del propio archivo. */
const vistaDe = (archivo: string, libro: Libro, notas: string[] = [], maxFilas?: number) => ({
  archivo,
  hoja: libro.hoja.name,
  cabeceras: libro.cabeceras,
  filas: libro.filas,
  notas,
  ...(maxFilas ? { maxFilas } : {}),
});

/** Pulsa el botón de la lista, elige el tipo (por defecto no toca la elección) y descarga el libro. */
async function exportar(page: Page, abrir: () => Promise<void>, elegir?: "Completa" | "Simple") {
  await abrir();
  await expect(dialogo(page)).toBeVisible();
  if (elegir) await dialogo(page).getByLabel(`Consulta ${elegir}`).check();
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  return { descarga, libro: await leer(descarga) };
}

/** Los Nº Exp que muestra una lista, en orden. */
const codigosDe = (page: Page, id: "am" | "lo" | "ba") =>
  lista(page, id).locator("tbody tr").locator("td span.num.bq-tx").allTextContents();

const TITULOS_UNIFICADO = [
  "UAT informes: acuerdo marco",
  "UAT informes: lote",
  "UAT informes: basado completo",
  "UAT informes: basado sin enlace E2E",
  "UAT informes: basado directo uno",
  "UAT informes: individual AGEDYS genérico",
  "UAT informes: acuerdo marco dos",
  "UAT informes: lote dos",
  "UAT informes: basado del lote dos",
  "UAT informes: basado directo dos",
];

test(`${titulo("XU01")} [EXP-051/exportar-a-excel-desde-cada-lista]`, async ({ page }) => {
  let descargas = 0;
  page.on("download", () => descargas++);
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(3);

  await botonExcel(page, "am").click();
  await expect(dialogo(page)).toBeVisible();
  await expect(dialogo(page).getByLabel("Consulta Completa")).not.toBeChecked();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU01", "dialogo-tipo-de-consulta");

  await dialogo(page).getByRole("button", { name: "Salir" }).click();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toHaveCount(0);
  expect(descargas).toBe(0);
  await foto(page, "XU01", "dialogo-cerrado-sin-descarga");
});

test(`${titulo("XU02")} [EXP-049/consulta-simple]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const enLista = await codigosDe(page, "ba");
  expect(enLista).toHaveLength(5);

  await botonExcel(page, "ba").click();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU02", "simple-preseleccionada");
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-expedientes-\d{8}\.xlsx$/);
  const libro = await leer(descarga);
  const { cabeceras, filas, hojas } = libro;
  expect(hojas).toBe(1);
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => `EXP-${f["Nº Exp. Corto"]}`)).toEqual(enLista);
  expect(new Set(filas.map((f) => f["Nº Exp. Corto"])).size).toBe(5);
  const sinEnlace = filas.find((f) => f["Título"] === "UAT informes: basado sin enlace E2E");
  expect(sinEnlace?.Seguridad).toBe("N/A");
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()}.`,
  );
  await foto(page, "XU02", "excel-descargado");
  await fotoLibro(
    page,
    "XU02",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      `Hojas: ${hojas}; columnas: ${cabeceras.length}; filas de datos: ${filas.length} (las ${enLista.length} de la lista «Basados», en su orden).`,
      `Seguridad de «UAT informes: basado sin enlace E2E»: «${sinEnlace?.Seguridad}».`,
    ]),
  );
});

test(`${titulo("XU03")} [EXP-050/consulta-completa]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const { descarga, libro } = await exportar(
    page,
    () => botonExcel(page, "ba").click(),
    "Completa",
  );
  await foto(page, "XU03", "excel-descargado");

  expect(libro.cabeceras).toHaveLength(54);
  expect(libro.cabeceras.slice(-2)).toEqual(["EnlazadoE2E", "OrdinalE2E"]);
  const completo = libro.filas.find((f) => f["Título"] === "UAT informes: basado completo");
  expect(completo?.["Jefe Proyecto"]).toBe(
    "Informes 01 JP (JP)|Informes 02 Preventa (Preventa)|Informes 03 Técnica (Técnico)|Informes 04 Doble (JP) (Preventa)",
  );
  expect(completo?.EnlazadoE2E).toBe("Sí");
  expect(completo?.OrdinalE2E).toBe(4001);
  const sinEnlace = libro.filas.find((f) => f["Título"] === "UAT informes: basado sin enlace E2E");
  expect(sinEnlace?.EnlazadoE2E).toBe("No");
  expect(sinEnlace?.OrdinalE2E ?? null).toBeNull();
  await fotoLibro(
    page,
    "XU03",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      `Columnas: ${libro.cabeceras.length}; las dos últimas: ${libro.cabeceras.slice(-2).join(", ")}.`,
      "«UAT informes: basado completo» (Fila 1): Jefe Proyecto con el rol de cada responsable, EnlazadoE2E «Sí» y OrdinalE2E 4001.",
      "«UAT informes: basado sin enlace E2E» (Fila 2): EnlazadoE2E «No» y OrdinalE2E vacía (su enlace está dado de baja).",
    ]),
  );
});

test(`${titulo("XU04")} [EXP-053/exportar-a-excel]`, async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await page.getByRole("link", { name: "Abrir como técnico" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda Simplificada" }),
  ).toBeVisible();
  await page.locator("#bt-q").fill("UAT informes");
  await page.locator("#bt-q").press("Enter");
  await expect(page.locator("table.bt-tb tbody tr[data-id]")).toHaveCount(10);

  await page.getByRole("button", { name: "Exportar" }).click();
  await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
  await foto(page, "XU04", "dialogo-tipo-de-consulta");
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-simplificada-\d{8}\.xlsx$/);
  const libro = await leer(descarga);
  const { cabeceras, filas } = libro;
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => f["Nº Exp. Corto"])).toEqual(
    Array.from({ length: 10 }, (_, i) => `UAT-IN-${String(i + 1).padStart(2, "0")}`),
  );
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()} con 10 expedientes, por id.`,
  );
  await foto(page, "XU04", "excel-descargado");
  await fotoLibro(
    page,
    "XU04",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      `${cabeceras.length} columnas y ${filas.length} filas, de UAT-IN-01 a UAT-IN-10, por id (el orden de la lista).`,
    ]),
  );
});

test(`${titulo("XU05")} [EXP-052/informe-unificado]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const boton = page.getByRole("button", { name: "Informe Unificado" });
  await expect(boton).toHaveAttribute(
    "title",
    "Va a generar un excel partiendo de los registros padres con los hijos en sus posiciones correspondientes",
  );
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await boton.click();
      await expect(dialogo(page).getByLabel("Consulta Simple")).toBeChecked();
      await foto(page, "XU05", "dialogo-tipo-de-consulta");
      await dialogo(page).getByRole("button", { name: "Ejecutar consulta" }).click();
    })(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^informe-unificado-\d{8}\.xlsx$/);
  const libro = await leer(descarga);
  const { cabeceras, filas } = libro;
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => f["Título"])).toEqual(TITULOS_UNIFICADO);
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()}.`,
  );
  await foto(page, "XU05", "informe-unificado-descargado");
  await fotoLibro(
    page,
    "XU05",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      "Orden: Acuerdos Marco e individuales, luego lotes y luego basados; cada fila va seguida, en profundidad, de sus derivados. Ningún título se repite.",
    ]),
  );
});

test(titulo("XU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, `${BUSQUEDA}&contratista=UATINF`);
  await expect(page.getByLabel("Contratista")).toHaveValue("UATINF");
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(1);
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(0);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(2);
  await foto(page, "XU06", "busqueda-con-contratista");

  const { descarga, libro } = await exportar(
    page,
    () => page.getByRole("button", { name: "Informe Unificado" }).click(),
    "Simple",
  );
  expect(libro.filas.map((f) => f["Título"])).toEqual([
    "UAT informes: acuerdo marco",
    "UAT informes: basado directo uno",
    "UAT informes: basado completo",
  ]);
  await foto(page, "XU06", "informe-unificado-con-criterio");
  await fotoLibro(
    page,
    "XU06",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      "Con el contratista UATINF solo entran los derivados que lo tienen; el lote y el basado sin enlace E2E del acuerdo marco no.",
    ]),
  );
});

test(titulo("XU07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BUSQUEDA);
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "ba").click());
  expect(libro.cabeceras[5]).toBe("Estado");
  expect(libro.cabeceras).not.toContain("ESTADOCalculadoTexto");
  const fila = libro.filas.findIndex((f) => f["Título"] === "UAT informes: basado completo");
  expect(fila).toBeGreaterThanOrEqual(0);
  const notas: string[] = [`Cabecera de la sexta columna: «${libro.cabeceras[5]}».`];
  for (const [nombre, dia] of [
    ["Fecha Inicio", "2026-01-31"],
    ["Fecha Fin", "2027-03-05"],
  ] as const) {
    const col = libro.cabeceras.indexOf(nombre) + 1;
    const celda = libro.hoja.getRow(fila + 2).getCell(col);
    expect(celda.value).toBeInstanceOf(Date);
    expect((celda.value as Date).toISOString().slice(0, 10)).toBe(dia);
    expect(celda.numFmt).toBe("dd/mm/yyyy");
    notas.push(
      `«${nombre}» de «UAT informes: basado completo»: celda de tipo fecha (${(celda.value as Date).toISOString().slice(0, 10)}) con formato ${celda.numFmt}.`,
    );
  }
  await foto(page, "XU07", "excel-descargado");
  await fotoLibro(
    page,
    "XU07",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, notas),
  );
});

const BORDE = "q=UAT%20excel%20borde";
const dePorCodigo = (libro: Libro, codigo: string) =>
  libro.filas.find((f) => f["Nº Exp. Corto"] === codigo);

test(titulo("XU08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BORDE);
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(5);
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "am").click(), "Simple");
  const titulos = {
    "UAT-IX-01": '=SUMA(1+1) UAT excel borde: <b>«fórmula»</b> & "comillas"',
    "UAT-IX-02": "@usuario UAT excel borde: +54 -guion",
  };
  const notas: string[] = [];
  for (const [codigo, esperado] of Object.entries(titulos)) {
    const fila = libro.filas.findIndex((f) => f["Nº Exp. Corto"] === codigo);
    expect(fila).toBeGreaterThanOrEqual(0);
    const celda = libro.hoja.getRow(fila + 2).getCell(libro.cabeceras.indexOf("Título") + 1);
    expect(celda.value).toBe(esperado);
    expect(celda.type).toBe(ExcelJS.ValueType.String);
    expect(celda.formula).toBeUndefined();
    notas.push(
      `«Título» de ${codigo}: celda de tipo texto (no fórmula), valor «${String(celda.value)}».`,
    );
  }
  await foto(page, "XU08", "excel-descargado");
  await fotoLibro(
    page,
    "XU08",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, notas),
  );
});

test(titulo("XU09"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BORDE);
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(5);
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "am").click(), "Simple");
  const f = dePorCodigo(libro, "UAT-IX-03");
  expect(f).toBeDefined();
  for (const vacia of [
    "Contratistas",
    "Ejército",
    "Fecha Inicio",
    "Fecha Fin",
    "Jefe Proyecto",
    "Calidad",
    "OrdinalE2E",
  ]) {
    expect(f?.[vacia] ?? null, vacia).toBeNull();
  }
  expect(f?.Tipo).toBe("Expediente individual");
  expect(f?.Estado).toBe("Oferta");
  expect(f?.Seguridad).toBe("N/A");
  expect(f?.EnlazadoE2E).toBe("No");
  await foto(page, "XU09", "lista-de-borde");
  await fotoLibro(
    page,
    "XU09",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      "Fila «UAT excel borde: sin ningún dato» (UAT-IX-03): Contratistas, Ejército, fechas, Jefe Proyecto, Calidad y OrdinalE2E vacías; Seguridad «N/A»; EnlazadoE2E «No».",
    ]),
  );
});

test(titulo("XU10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, BORDE);
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(5);
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "am").click(), "Simple");
  expect(dePorCodigo(libro, "UAT-IX-04")?.Contratistas).toBe("UAT Informes Beta, S.L.|UATINF");
  expect(dePorCodigo(libro, "UAT-IX-05")?.["Jefe Proyecto"]).toBe(
    "Informes 01 JP (JP)|(usuario 999999 no encontrado) (Técnico)",
  );
  await foto(page, "XU10", "lista-de-borde");
  await fotoLibro(
    page,
    "XU10",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      `Contratistas de UAT-IX-04: «${String(dePorCodigo(libro, "UAT-IX-04")?.Contratistas)}» (el subcontratista «UATGAM» no cuenta).`,
      `Jefe Proyecto de UAT-IX-05: «${String(dePorCodigo(libro, "UAT-IX-05")?.["Jefe Proyecto"])}» (el responsable sin usuario sale con su id, para que se vea).`,
    ]),
  );
});

test(titulo("XU11"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, `${BUSQUEDA}&contratista=UATINF`);
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(0);
  await expect(botonExcel(page, "lo")).toBeDisabled();
  await expect(botonExcel(page, "am")).toBeEnabled();
  await expect(botonExcel(page, "ba")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Informe Unificado" })).toBeEnabled();
  await foto(page, "XU11", "lista-de-lotes-vacia");

  await page.getByRole("button", { name: "Quitar todos" }).click();
  await page.getByLabel("Palabra clave").fill("zzzz sin coincidencias");
  await page.getByLabel("Palabra clave").press("Enter");
  await expect(page.getByLabel("Contadores de resultados")).toContainText("TOT 0");
  for (const id of ["am", "lo", "ba"] as const) await expect(botonExcel(page, id)).toBeDisabled();
  const unificado = page.getByRole("button", { name: "Informe Unificado" });
  await expect(unificado).toBeDisabled();
  await unificado.click({ force: true });
  await expect(dialogo(page)).toHaveCount(0);
  await foto(page, "XU11", "sin-resultados");
});

test(titulo("XU12"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page, "q=excel%20masivo%20cupo");
  await expect(page.getByLabel("Contadores de resultados")).toContainText(/TOT\s*2\.?000/);
  await expect(page.getByLabel("Contadores de resultados")).toContainText(/AMS\s*2\.?000/);
  await foto(page, "XU12", "dos-mil-resultados");
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "am").click(), "Simple");
  expect(libro.filas).toHaveLength(2000);
  const titulos = libro.filas.map((f) => String(f["Título"]));
  expect(new Set(titulos).size).toBe(2000);
  expect(titulos.slice().sort()[0]).toBe("UAT excel masivo cupo 0001");
  expect(titulos.slice().sort().at(-1)).toBe("UAT excel masivo cupo 2000");
  await expect(page.getByRole("status").filter({ hasText: "Excel descargado" })).toContainText(
    `Excel descargado: ${descarga.suggestedFilename()}.`,
  );
  await foto(page, "XU12", "excel-descargado");
  await fotoLibro(
    page,
    "XU12",
    "contenido-del-libro",
    vistaDe(
      descarga.suggestedFilename(),
      libro,
      [`Filas de datos: ${libro.filas.length}, todas distintas, de «… cupo 0001» a «… cupo 2000».`],
      14,
    ),
  );

  const unificado = await exportar(
    page,
    () => page.getByRole("button", { name: "Informe Unificado" }).click(),
    "Simple",
  );
  expect(unificado.libro.filas).toHaveLength(2000);

  // La API rechaza con 400 («La búsqueda admite como máximo 2.000 resultados y hay 2.001…»); la pantalla
  // solo dice que no se ha podido hacer la búsqueda (discrepancia anotada en el informe de cierre).
  await page.goto("/expedientes?q=excel%20masivo");
  await expect(
    page.getByRole("alert").filter({ hasText: "No se ha podido hacer la búsqueda." }),
  ).toBeVisible();
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(0);
  await foto(page, "XU12", "dos-mil-y-uno");
});

test(titulo("XU13"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const motivo = page.getByRole("dialog");
  await motivo.getByLabel("Motivo").fill("Prueba UAT de los informes Excel");
  await motivo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirBusqueda(page, BUSQUEDA);
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await expect(lista(page, "ba").locator("tbody tr")).toHaveCount(5);
  const enLista = await codigosDe(page, "ba");
  const { descarga, libro } = await exportar(page, () => botonExcel(page, "ba").click(), "Simple");
  expect(libro.cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(libro.filas.map((f) => `EXP-${f["Nº Exp. Corto"]}`)).toEqual(enLista);
  await foto(page, "XU13", "ver-como-excel-descargado");
  await fotoLibro(
    page,
    "XU13",
    "contenido-del-libro",
    vistaDe(descarga.suggestedFilename(), libro, [
      `Filas del libro: ${libro.filas.length}, las de la lista «Basados» y en su orden (${enLista.join(", ")}).`,
    ]),
  );
});
