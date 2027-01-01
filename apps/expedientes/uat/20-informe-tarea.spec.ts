import type { Locator, Page } from "@playwright/test";
import { expect, foto as fotoBase, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT del informe de la tarea (uat/datos/casos-informe-tarea.json, casos IU*). Datos de
 * uat/datos/preparacion-informe-tarea.sql: expedientes «UAT informe» (ids 9802-9811) con fechas relativas a
 * hoy. La preparación se aplica aquí y no en global-setup: esos expedientes entrarían en las listas de
 * tareas y cambiarían los recuentos de las demás partes. Ningún caso escribe datos: se pueden ejecutar solos
 * y en cualquier orden.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-informe-tarea.sql"));

/**
 * La tabla del informe tiene hasta 13 columnas y en 1366 px se corta por la derecha (la última, «Días para el
 * FIN», queda fuera): las fotos del informe se hacen con una ventana de 1920 px de ancho.
 */
const foto = (page: Page, id: string, slug: string) => fotoBase(page, id, slug, { ancho: 1920 });

const HOY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
/** El día de hoy más `dias`, en `dd/mm/aaaa` como el informe. */
function en(dias: number): string {
  const d = new Date(`${HOY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

const COMUNES = ["IDExp", "CÓDIGO", "NEMOTÉCNICO", "TÍTULO", "RESP. CALIDAD", "RESP. SEGURIDAD"];
const CALIDAD = "Tramitadora 01";
const SEGURIDAD = "Consulta 01";

const tabla = (page: Page) => page.locator("table.it-tabla");
const cabeceras = (page: Page) => tabla(page).locator("thead th").allTextContents();
const filasDe = (page: Page, id: number): Locator =>
  tabla(page)
    .locator("tbody tr")
    .filter({ has: page.locator("td:first-child", { hasText: new RegExp(`^${id}$`) }) });
const celdas = (fila: Locator) => fila.locator("td").allTextContents();
const idsDe = (page: Page) => tabla(page).locator("tbody tr td:first-child").allTextContents();

/** Despliega «Filtros» y elige la lista de trabajo. */
async function elegirLista(page: Page, nombre: string) {
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Lista de trabajo").selectOption({ label: nombre });
}

/** Bandeja → lista de trabajo → «Ver informe», como lo hace la persona. */
async function abrirInforme(page: Page, nombre: string, tipo: number) {
  await page.goto("/bandeja");
  await elegirLista(page, nombre);
  await page.getByRole("link", { name: "Ver informe" }).click();
  await expect(page).toHaveURL(new RegExp(`/tareas/${tipo}/informe$`));
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toBeVisible();
  await expect(tabla(page)).toBeVisible();
}

test(titulo("IU01"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/bandeja");
  await expect(page.getByRole("button", { name: "Exportar a Excel" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver informe" })).toHaveCount(0);
  await foto(page, "IU01", "bandeja-sin-lista");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  expect(
    await page.getByLabel("Lista de trabajo").locator("option").allTextContents(),
  ).not.toContain("Estado desconocido");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await elegirLista(page, "A punto de recepcionar");
  const enlace = page.getByRole("link", { name: "Ver informe" });
  await expect(enlace).toBeVisible();
  await foto(page, "IU01", "bandeja-con-lista");
  await enlace.click();
  await expect(page).toHaveURL(/\/tareas\/2\/informe$/);
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toBeVisible();
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR",
  );
  await expect(page.locator(".ph-sub")).toContainText(
    new RegExp(`^A punto de recepcionar · \\d+ filas? · a ${en(0)}$`),
  );
  await foto(page, "IU01", "informe");
  await page.getByRole("link", { name: "Volver a la bandeja" }).click();
  await expect(page).toHaveURL(/\/bandeja\?tarea=2$/);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByLabel("Lista de trabajo")).toHaveValue("2");
});

test(titulo("IU03"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "A punto de recepcionar", 2);
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR",
  );
  expect(await cabeceras(page)).toEqual([
    ...COMUNES,
    "F.INICIO",
    "F.FIN",
    "F.FIN GARANTÍA",
    "MESES GARANTÍA",
    "F.CERTIFICACIÓN",
    "Días para el FIN",
  ]);
  const comunes = (id: number, n: string, calidad = "", seguridad = "") => [
    String(id),
    `UAT-IT-0${id - 9800}`,
    `UATIT0${id - 9800}`,
    n,
    calidad,
    seguridad,
  ];
  expect(await celdas(filasDe(page, 9802))).toEqual([
    ...comunes(9802, "UAT informe: fin con certificación posterior", CALIDAD, SEGURIDAD),
    en(-300),
    en(3),
    en(368),
    "12",
    en(9),
    "9",
  ]);
  expect(await celdas(filasDe(page, 9803))).toEqual([
    ...comunes(9803, "UAT informe: fin con certificación anterior"),
    en(-200),
    en(5),
    en(735),
    "24",
    en(1),
    "5",
  ]);
  expect(await celdas(filasDe(page, 9804))).toEqual([
    ...comunes(9804, "UAT informe: fin sin meses de garantía"),
    en(-100),
    en(7),
    "",
    "",
    "",
    "",
  ]);
  const ids = (await idsDe(page)).map(Number);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  await foto(page, "IU03", "a-punto-de-recepcionar");
});

test(titulo("IU04"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Algún hito a punto de recepcionar", 3);
  await expect(tabla(page).locator("caption")).toHaveText("HITOS A PUNTO DE FINALIZAR/RECEPCIONAR");
  expect(await cabeceras(page)).toEqual([
    ...COMUNES,
    "F.INICIO",
    "F.FIN",
    "F.FIN GARANTÍA",
    "MESES GARANTÍA",
    "DESC. HITO",
    "F.HITO",
    "Días para el FIN",
  ]);
  const filas = filasDe(page, 9805);
  await expect(filas).toHaveCount(2);
  const comunes = [
    "9805",
    "UAT-IT-05",
    "UATIT05",
    "UAT informe: <b>cierre</b> & «entrega»",
    "",
    "",
    en(-100),
    en(100),
    en(465),
    "12",
  ];
  expect(await celdas(filas.nth(0))).toEqual([...comunes, "Entrega de documentación", en(2), "2"]);
  expect(await celdas(filas.nth(1))).toEqual([...comunes, "Recepción parcial", en(10), "10"]);
  await expect(tabla(page)).not.toContainText("Hito fuera del plazo de aviso");
  await foto(page, "IU04", "un-hito-por-fila");
});

test(titulo("IU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Adjudicados sin contrato", 4);
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES ADJUDICADOS SIN DATOS DE CONTRATO",
  );
  expect(await cabeceras(page)).toEqual([...COMUNES, "F.INICIO", "F.FIN", "F.ADJUDICACIÓN"]);
  expect(await celdas(filasDe(page, 9806))).toEqual([
    "9806",
    "UAT-IT-06",
    "UATIT06",
    "UAT informe: adjudicado sin contrato",
    "",
    "",
    "",
    "",
    en(-30),
  ]);
  await foto(page, "IU05", "adjudicados-sin-contrato");
});

test(titulo("IU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Adjudicados TSOL sin CodS4H", 5);
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES ADJUDICADOS DE TSOL SIN DATOS DE CodS4H",
  );
  expect(await cabeceras(page)).toEqual([...COMUNES, "F.INICIO", "F.FIN", "F.ADJUDICACIÓN"]);
  expect(await celdas(filasDe(page, 9807))).toEqual([
    "9807",
    "UAT-IT-07",
    "UATIT07",
    "UAT informe: adjudicado de TSOL sin CodS4H",
    "",
    "",
    en(-10),
    en(200),
    en(-20),
  ]);
  await expect(filasDe(page, 9806)).toHaveCount(0);
  await foto(page, "IU06", "adjudicados-tsol");
});

test(titulo("IU07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "En fase de oferta por mucho tiempo", 6);
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES EN FASE DE OFERTA SIN RESOLUCIÓN POR MÁS DE 45 DÍAS",
  );
  expect(await cabeceras(page)).toEqual([...COMUNES, "F.OFERTA"]);
  expect(await celdas(filasDe(page, 9808))).toEqual([
    "9808",
    "UAT-IT-08",
    "UATIT08",
    "UAT informe: oferta sin resolución",
    "",
    "",
    en(-60),
  ]);
  await expect(filasDe(page, 9807)).toHaveCount(0);
  await foto(page, "IU07", "ofertas-sin-resolucion");
});

test(titulo("IU08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "En fase de oferta por mucho tiempo", 6);
  expect(await celdas(filasDe(page, 9811))).toEqual([
    "9811",
    "UAT-IT-11",
    "UATIT10_CB02",
    "UAT informe: basado en oferta",
    "",
    "",
    en(-50),
  ]);
  await foto(page, "IU08", "nemotecnico-calculado");
});

test(titulo("IU09"), async ({ page }) => {
  // Con `window.print` sustituido: el diálogo de impresión del navegador no se puede observar.
  await page.addInitScript(() => {
    const w = window as unknown as { impresiones: number };
    w.impresiones = 0;
    window.print = () => {
      w.impresiones += 1;
    };
  });
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "A punto de recepcionar", 2);
  const imprimir = page.getByRole("button", { name: "Imprimir" });
  await expect(imprimir).toBeEnabled();
  await expect(page.getByRole("link", { name: "Volver a la bandeja" })).toBeVisible();
  await imprimir.click();
  expect(
    await page.evaluate(() => (window as unknown as { impresiones: number }).impresiones),
  ).toBe(1);
  await foto(page, "IU09", "pantalla");

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toBeVisible();
  await expect(tabla(page)).toBeVisible();
  await expect(tabla(page).locator("caption")).toBeVisible();
  await expect(page.locator("nav.side")).toBeHidden();
  await expect(page.locator("header.top")).toBeHidden();
  await expect(imprimir).toBeHidden();
  await expect(page.getByRole("link", { name: "Volver a la bandeja" })).toBeHidden();
  await foto(page, "IU09", "vista-de-impresion");
});

test(titulo("IU10"), async ({ page }) => {
  // La semilla compartida deja filas en todas las listas: se simula la respuesta vacía del servidor
  // (la lista vacía real la comprueba ID05 con Vitest).
  await page.route("**/api/tareas/2/informe", async (route) => {
    const respuesta = await route.fetch();
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;
    await route.fulfill({ response: respuesta, json: { ...cuerpo, filas: [] } });
  });
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "A punto de recepcionar", 2);
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR",
  );
  expect(await cabeceras(page)).toHaveLength(12);
  await expect(tabla(page).locator("tbody tr")).toHaveCount(0);
  await expect(page.locator(".ph-sub")).toContainText("0 filas");
  await expect(page.getByText("Sin expedientes", { exact: true })).toBeVisible();
  await expect(page.getByText("Ninguno cumple hoy las condiciones de esta tarea.")).toBeVisible();
  await foto(page, "IU10", "lista-vacia");
});

test(titulo("IU11"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirInforme(page, "A punto de recepcionar", 2);
  await expect(page.getByRole("button", { name: /Guardar|Registrar|Eliminar|Nuevo/ })).toHaveCount(
    0,
  );
  expect((await celdas(filasDe(page, 9802))).at(-1)).toBe("9");
  expect((await celdas(filasDe(page, 9803))).at(-1)).toBe("5");
  expect((await celdas(filasDe(page, 9804))).at(-1)).toBe("");
  await foto(page, "IU11", "tecnico");
});

test(titulo("IU12"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT del informe");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirInforme(page, "A punto de recepcionar", 2);
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  expect((await celdas(filasDe(page, 9802))).at(-1)).toBe("9");
  expect((await celdas(filasDe(page, 9803))).at(-1)).toBe("5");
  expect((await celdas(filasDe(page, 9804))).at(-1)).toBe("");
  await foto(page, "IU12", "ver-como");
});

test(titulo("IU13"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/tareas/9/informe");
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toBeVisible();
  await expect(page.locator(".ph-sub")).toHaveText("Tipo de tarea no codificada");
  await expect(tabla(page)).toHaveCount(0);
  await foto(page, "IU13", "tipo-no-codificado");
});

const comunesDe = (id: number, nombre: string) => [
  String(id),
  `UAT-IT-${id - 9800}`,
  `UATIT${id - 9800}`,
  nombre,
  "",
  "",
];

test(titulo("IU14"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "A punto de recepcionar", 2);
  expect(await celdas(filasDe(page, 9812))).toEqual([
    ...comunesDe(9812, "UAT informe: fin de contrato hoy"),
    en(-100),
    en(0),
    en(365),
    "12",
    "",
    "0",
  ]);
  expect(await celdas(filasDe(page, 9813))).toEqual([
    ...comunesDe(9813, "UAT informe: fin dentro de 14 días sin garantía"),
    en(-100),
    en(14),
    "",
    "0",
    "",
    "14",
  ]);
  for (const id of [9814, 9815, 9816]) await expect(filasDe(page, id)).toHaveCount(0);
  const ids = (await idsDe(page)).map(Number);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  await foto(page, "IU14", "fronteras-de-la-ventana");
});

test(titulo("IU15"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Algún hito a punto de recepcionar", 3);
  const filas = filasDe(page, 9817);
  await expect(filas).toHaveCount(3);
  const comunes = [...comunesDe(9817, "UAT informe: hitos en los bordes"), "", "", "", ""];
  expect(await celdas(filas.nth(0))).toEqual([...comunes, "Hito de hoy", en(0), "0"]);
  expect(await celdas(filas.nth(1))).toEqual([...comunes, "Hito del último día A", en(14), "14"]);
  expect(await celdas(filas.nth(2))).toEqual([...comunes, "Hito del último día B", en(14), "14"]);
  await expect(tabla(page)).not.toContainText("Hito dentro de 15 días");
  await expect(tabla(page)).not.toContainText("Hito de ayer");
  await foto(page, "IU15", "hitos-en-los-bordes");
});

test(titulo("IU16"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "En fase de oferta por mucho tiempo", 6);
  expect(await celdas(filasDe(page, 9818))).toEqual([
    ...comunesDe(9818, "UAT informe: oferta de hace 45 días"),
    en(-45),
  ]);
  for (const id of [9819, 9820, 9821]) await expect(filasDe(page, id)).toHaveCount(0);
  await foto(page, "IU16", "ofertas-de-45-dias");
});

test(titulo("IU18"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Adjudicados sin contrato", 4);
  await expect(filasDe(page, 9806)).toHaveCount(1);
  for (const id of [9824, 9825]) await expect(filasDe(page, id)).toHaveCount(0);
  await foto(page, "IU18", "adjudicados-sin-contrato");

  await page.getByRole("link", { name: "Volver a la bandeja" }).click();
  await expect(page).toHaveURL(/\/bandeja\?tarea=4$/);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Lista de trabajo").selectOption({ label: "Adjudicados TSOL sin CodS4H" });
  await page.getByRole("link", { name: "Ver informe" }).click();
  await expect(page).toHaveURL(/\/tareas\/5\/informe$/);
  await expect(tabla(page)).toBeVisible();
  await expect(filasDe(page, 9807)).toHaveCount(1);
  await expect(filasDe(page, 9828)).toHaveCount(1);
  for (const id of [9826, 9827]) await expect(filasDe(page, id)).toHaveCount(0);
  await foto(page, "IU18", "adjudicados-tsol");
});

test(titulo("IU19"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirInforme(page, "Adjudicados sin contrato", 4);
  const ids = (await idsDe(page)).map(Number);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  expect(ids).toContain(9806);
  const masivos = ids.filter((id) => id >= 9830 && id <= 9874);
  expect(masivos).toEqual(Array.from({ length: 45 }, (_, i) => 9830 + i));
  const resumen = (await page.locator(".ph-sub").textContent()) ?? "";
  const n = Number(/· (\d+) filas ·/.exec(resumen)?.[1]);
  expect(n).toBe(ids.length);
  expect(n).toBeGreaterThanOrEqual(46);
  expect(await celdas(filasDe(page, 9874))).toEqual([
    "9874",
    "UAT-IM-45",
    "UATIM45",
    "UAT informe masivo 45",
    "",
    "",
    "",
    "",
    en(-50),
  ]);
  await expect(page.getByRole("button", { name: /Siguiente|Página/ })).toHaveCount(0);
  await foto(page, "IU19", "informe-con-decenas-de-filas");
});

test(titulo("IU20"), async ({ page }) => {
  await page.goto("/tareas/2/informe");
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toHaveCount(0);
  await expect(tabla(page)).toHaveCount(0);
  await foto(page, "IU20", "sin-sesion");

  await iniciarSesion(page, "tramitadora");
  await page.goto("/tareas/2/informe");
  await expect(page.getByRole("heading", { level: 1, name: "Informe de la tarea" })).toBeVisible();
  await expect(tabla(page).locator("caption")).toHaveText(
    "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR",
  );
  await foto(page, "IU20", "con-sesion");
});

test(titulo("IU21"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  let peticiones = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/tareas/") && r.url().endsWith("/informe")) peticiones++;
  });
  for (const tipo of ["0", "1", "7", "abc"]) {
    await page.goto(`/tareas/${tipo}/informe`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Informe de la tarea" }),
    ).toBeVisible();
    await expect(page.locator(".ph-sub")).toHaveText("Tipo de tarea no codificada");
    await expect(tabla(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Imprimir" })).toBeDisabled();
    await foto(page, "IU21", `tipo-${tipo}`);
  }
  expect(peticiones).toBe(0);
});

const LISTAS_ACTIVAS = [
  {
    id: 2,
    nombre: "A punto de recepcionar",
    descripcion:
      "Contratos y basados cuyo fin de contrato entra en el plazo de aviso. Prepara la recepción.",
  },
  {
    id: 3,
    nombre: "Algún hito a punto de recepcionar",
    descripcion:
      "Expedientes con un hito dentro del plazo de aviso. Confirma entrega y documentación.",
  },
  {
    id: 4,
    nombre: "Adjudicados sin contrato",
    descripcion: "Adjudicados sin fechas de contrato ni garantía. Completa los datos del contrato.",
  },
  {
    id: 5,
    nombre: "Adjudicados TSOL sin CodS4H",
    descripcion: "Adjudicados de TSOL a los que falta el código S4H.",
  },
  {
    id: 6,
    nombre: "En fase de oferta por mucho tiempo",
    descripcion:
      "Ofertas sin decidir desde hace 45 días o más (ni adjudicadas, perdidas ni desestimadas).",
  },
] as const;

test(titulo("IU22"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Panel de Expedientes" })).toBeVisible();
  await expect(page.locator("ul.wls > li")).toHaveCount(5);

  const menu = page.getByRole("navigation", { name: "Menú principal de Expedientes" });
  const enlaceTareas = menu.getByRole("link", { name: /^Tareas/ });
  const insignia = enlaceTareas.locator(".nb.num");
  await expect(insignia).toBeVisible();

  const recuentos = (await page.locator("ul.wls .wc .num").allTextContents()).map((t) =>
    Number(t.trim()),
  );
  const sumaTarjetas = recuentos.reduce((a, b) => a + b, 0);
  expect(sumaTarjetas).toBeGreaterThan(0);

  await expect(insignia).toHaveText(`${sumaTarjetas} tareas pendientes`);
  await expect(page.locator(".ph-sub b.num").first()).toHaveText(String(sumaTarjetas));

  const respuestaApi = await page.request.get("/api/tareas");
  expect(respuestaApi.status()).toBe(200);
  const datosApi = (await respuestaApi.json()) as { tareas: { recuento: number }[] };
  const sumaApi = datosApi.tareas.reduce((a, t) => a + t.recuento, 0);
  expect(sumaApi).toBe(sumaTarjetas);
  await foto(page, "IU22", "contador-en-panel");

  await page.goto("/expedientes");
  await expect(
    page.getByRole("heading", { level: 1, name: "Búsqueda de expedientes" }),
  ).toBeVisible();
  await expect(insignia).toBeVisible();
  await expect(insignia).toHaveText(`${sumaTarjetas} tareas pendientes`);
  await enlaceTareas.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Panel de Expedientes" })).toBeVisible();
  await foto(page, "IU22", "navegacion-desde-menu");
});

test(titulo("IU23"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Panel de Expedientes" })).toBeVisible();

  const seccion = page.getByRole("region", { name: "Listas de trabajo" });
  const tarjetas = seccion.locator("ul.wls > li > a.wl");
  await expect(tarjetas).toHaveCount(5);

  for (const lista of LISTAS_ACTIVAS) {
    const tarjeta = seccion.locator(`a.wl[href="/bandeja?tarea=${lista.id}"]`);
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta.locator(".wn")).toHaveText(lista.nombre);
    await expect(tarjeta.locator(".wd")).toHaveText(lista.descripcion);
    await expect(tarjeta).toContainText("Abrir bandeja filtrada");
    const recuento = Number((await tarjeta.locator(".wc .num").textContent())?.trim());
    expect(recuento).toBeGreaterThan(0);
  }

  await expect(seccion).not.toContainText("Estado desconocido");
  await expect(seccion.locator('a[href="/bandeja?tarea=1"]')).toHaveCount(0);
  await foto(page, "IU23", "cinco-listas-en-panel");

  await seccion.locator('a.wl[href="/bandeja?tarea=2"]').click();
  await expect(page).toHaveURL(/\/bandeja\?tarea=2$/);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByLabel("Lista de trabajo")).toHaveValue("2");
  await foto(page, "IU23", "bandeja-filtrada-desde-panel");
});
