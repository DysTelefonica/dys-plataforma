import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT del Gestor E2E (uat/datos/casos-gestor-e2e.json, casos EU*). Datos de uat/datos/preparacion-gestor-e2e.sql:
 * familias UATGE01 a UATGE05 (ids 9601-9632) y tres filas de la cola. La preparación se aplica aquí y no en
 * global-setup: sus enlaces cambiarían lo que ven las demás partes (la suite va después de las demás).
 * Los casos que escriben (EU07, EU09, EU11, EU13) usan cada uno su familia o solo suman filas a la cola, de
 * modo que se pueden ejecutar solos y en cualquier orden entre sí.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-gestor-e2e.sql"));

const tabla = (page: Page) => page.getByRole("table", { name: "Enlaces E2E (expedientes raíz)" });
const filas = (page: Page) => tabla(page).locator("tbody tr");
const filaDe = (page: Page, nemotecnico: string) =>
  filas(page).filter({ has: page.getByText(nemotecnico, { exact: true }) });
const cuadroBuscar = (page: Page) => page.getByLabel("Buscar", { exact: true });
const accion = (page: Page, nombre: string) =>
  page.getByRole("button", { name: nombre, exact: true });
const cola = (page: Page) => page.getByRole("region", { name: "COLA DE EXPORTACIÓN E2E" });
const filasAhora = (page: Page) =>
  cola(page).getByRole("table", { name: "Cola E2E ahora (últimas 50 filas)" }).locator("tbody tr");

/** Cuántas veces llegó una consulta de enlaces con ese modo y ese texto. */
const consultaEnlaces = (page: Page, modo: string, q: string) =>
  page.waitForResponse((r) => {
    const url = new URL(r.url());
    return (
      url.pathname === "/api/e2e/enlaces" &&
      url.searchParams.get("modo") === modo &&
      (url.searchParams.get("q") ?? "") === q
    );
  });

async function abrirGestor(page: Page) {
  await page.getByRole("link", { name: "Gestor E2E" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Gestor E2E" })).toBeVisible();
  await expect(tabla(page)).toBeVisible();
  await expect(cola(page).getByRole("table")).toBeVisible();
}

async function buscar(page: Page, q: string, modo = "activos") {
  const llega = consultaEnlaces(page, modo, q);
  await cuadroBuscar(page).fill(q);
  await llega;
}

async function elegirModo(page: Page, modo: "Activos" | "Histórico" | "Todos", q = "") {
  const llega = consultaEnlaces(page, modo.toLowerCase().replace("ó", "o"), q);
  await page.getByRole("radio", { name: modo, exact: true }).check();
  await llega;
}

/** Número de un contador de la cola (`Pendiente 3`). */
async function contador(page: Page, nombre: "Pendiente" | "Enviado" | "Error") {
  const li = cola(page)
    .getByRole("list", { name: "Resumen de la cola ahora" })
    .getByRole("listitem")
    .filter({ hasText: nombre });
  return Number(((await li.locator("b").textContent()) ?? "").trim());
}

const totalAhora = async (page: Page) =>
  Number(
    (
      (await cola(page)
        .getByText(/^Total encolado = /)
        .textContent()) ?? ""
    ).match(/Total encolado = (\d+)/)?.[1],
  );

async function empezarVerComo(page: Page, motivo: string) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill(motivo);
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

test(`${titulo("EU01")} [EXP-166/consultar-la-lista-de-enlaces]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const menu = page.getByRole("navigation", { name: "Menú principal de Expedientes" });
  await expect(menu.getByRole("link", { name: "Gestor E2E" })).toBeVisible();
  await expect(menu.getByText("Gestión batch E2E")).toHaveCount(0);
  await abrirGestor(page);

  await expect(page).toHaveURL(/\/e2e$/);
  await expect(page.getByRole("radio", { name: "Activos", exact: true })).toBeChecked();
  await expect(tabla(page).locator("thead th")).toHaveText([
    "Nemotécnico",
    "Título",
    "Ordinal",
    "F. alta",
    "F. baja",
    "Motivo",
  ]);
  await expect(page.getByText(/^\d+ enlaces?$/)).toBeVisible();
  for (const nombre of ["Desvincular", "Exportar a E2E ahora", "Generar JSON"]) {
    await expect(accion(page, nombre)).toBeDisabled();
  }
  await expect(
    page.getByText("Seleccione un enlace de la lista para actuar sobre él."),
  ).toBeVisible();
  await expect(cola(page).getByRole("radio", { name: /^Ahora/ })).toBeChecked();
  await expect(cola(page).getByRole("radio", { name: "Ayer" })).toBeVisible();
  await expect(cola(page).getByRole("list", { name: "Resumen de la cola ahora" })).toContainText(
    /Pendiente\s*\d+\s*Enviado\s*\d+\s*Error\s*\d+/,
  );
  // La fila 8003 espera desde ayer a las 18:00 (preparacion-gestor-e2e.sql).
  await expect(
    cola(page).getByText(
      /^La fila pendiente más antigua espera desde hace (\d+ h( \d+ min)?|1 día( y \d+ h)?)\.$/,
    ),
  ).toBeVisible();
  await expect(cola(page).getByRole("button", { name: "Refrescar" })).toBeVisible();
  await expect(
    cola(page).getByText(/^Generado el \d\d\/\d\d\/\d{4} a las \d\d:\d\d:\d\d$/),
  ).toBeVisible();
  await foto(page, "EU01", "gestor-e2e");
});

test(titulo("EU02"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await buscar(page, "UATGE");

  await expect(filaDe(page, "UATGE01")).toBeVisible();
  await expect(filaDe(page, "UATGE02")).toBeVisible();
  await expect(filaDe(page, "UATGE03")).toBeVisible();
  await expect(filaDe(page, "UATGE04")).toHaveCount(0);
  await expect(filaDe(page, "UATGE05")).toHaveCount(0);
  // Solo las raíces: ningún lote ni basado de las familias.
  await expect(filaDe(page, "UATGE01_L01")).toHaveCount(0);
  const ordenActivos = (await filas(page).locator("td:first-child").allInnerTexts()).filter((t) =>
    t.startsWith("UATGE"),
  );
  expect(ordenActivos.slice(0, 3)).toEqual(["UATGE01", "UATGE02", "UATGE03"]);
  await foto(page, "EU02", "activos");

  await elegirModo(page, "Histórico", "UATGE");
  await expect(filaDe(page, "UATGE04")).toBeVisible();
  await expect(filaDe(page, "UATGE05")).toBeVisible();
  await expect(filaDe(page, "UATGE01")).toHaveCount(0);
  await expect(filaDe(page, "UATGE04").locator("td").nth(4)).toHaveText("30/09/2026");
  await foto(page, "EU02", "historico");

  await elegirModo(page, "Todos", "UATGE");
  for (const nem of ["UATGE01", "UATGE02", "UATGE03", "UATGE04", "UATGE05"]) {
    await expect(filaDe(page, nem)).toBeVisible();
  }
  await expect(filas(page).first()).toContainText("UATGE01");
  await foto(page, "EU02", "todos");
});

test(titulo("EU03"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await elegirModo(page, "Histórico");
  await buscar(page, "UATGE", "historico");

  await expect(filaDe(page, "UATGE04").locator("td").nth(5)).toHaveText(
    "Baja desde form de Gestión",
  );
  await expect(filaDe(page, "UATGE05").locator("td").nth(5)).toHaveText("Manual desde Gestión");
  await foto(page, "EU03", "motivo-historico");

  await elegirModo(page, "Activos", "UATGE");
  await expect(filaDe(page, "UATGE01").locator("td").nth(5)).toHaveText("—Sin motivo");
  await foto(page, "EU03", "motivo-activos-sin-dato");
});

test(`${titulo("EU04")} [EXP-233/buscar-en-la-lista-de-enlaces]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);

  await buscar(page, "Gestor E2E uno");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).first()).toContainText("UATGE01");
  await foto(page, "EU04", "por-titulo");

  await buscar(page, "uatge02");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).first()).toContainText("UATGE02");

  await buscar(page, "UAT-GE-03");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).first()).toContainText("UATGE03");
  await buscar(page, "9621");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).first()).toContainText("UATGE03");
  await foto(page, "EU04", "por-id");

  await buscar(page, "UAT-GE");
  await expect(page.getByText("Ningún enlace coincide con «UAT-GE»")).toBeVisible();
  await foto(page, "EU04", "sin-resultados");
  const lista = consultaEnlaces(page, "activos", "");
  await page.getByRole("button", { name: "Limpiar la búsqueda" }).click();
  await lista;
  await expect(cuadroBuscar(page)).toHaveValue("");
  await expect(filaDe(page, "UATGE01")).toBeVisible();
});

test(titulo("EU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);

  await buscar(page, "*");
  await expect(page.getByText("Ningún enlace coincide con «*»")).toBeVisible();
  await buscar(page, "Gestor?");
  await expect(page.getByText("Ningún enlace coincide con «Gestor?»")).toBeVisible();
  await foto(page, "EU05", "comodines-como-texto");

  await elegirModo(page, "Todos", "Gestor?");
  await buscar(page, "(baja)", "todos");
  await expect(filas(page)).toHaveCount(2);
  await expect(filaDe(page, "UATGE04")).toBeVisible();
  await expect(filaDe(page, "UATGE05")).toBeVisible();
  await foto(page, "EU05", "parentesis-literal");
});

test(titulo("EU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await buscar(page, "UATGE01");
  await filaDe(page, "UATGE01").click();

  await expect(page.getByText("Familia: 2 hijos")).toBeVisible();
  await expect(
    page.getByText(
      "Actúan sobre la familia completa: 4 expedientes (la raíz y toda su descendencia).",
    ),
  ).toBeVisible();
  for (const nombre of ["Desvincular", "Exportar a E2E ahora", "Generar JSON"]) {
    await expect(accion(page, nombre)).toBeEnabled();
  }
  await page.getByText("Ver miembros").click();
  const miembros = page.locator(".ge-fam li");
  await expect(miembros).toHaveCount(4);
  await expect(miembros.nth(0)).toContainText("AM");
  await expect(miembros.nth(0)).toContainText("#5601");
  await expect(miembros.filter({ hasText: "Basado del lote 01" })).toContainText("#5603");
  await foto(page, "EU06", "familia-desplegada");

  await elegirModo(page, "Histórico", "UATGE01");
  await buscar(page, "UATGE04", "historico");
  await filaDe(page, "UATGE04").click();
  await expect(page.getByText("Familia: 0 hijos")).toBeVisible();
  await expect(
    page.getByText(
      "Este enlace está dado de baja desde el 30/09/2026: solo puede generarse su JSON.",
    ),
  ).toBeVisible();
  await expect(accion(page, "Desvincular")).toBeDisabled();
  await expect(accion(page, "Exportar a E2E ahora")).toBeDisabled();
  await expect(accion(page, "Generar JSON")).toBeEnabled();
  await foto(page, "EU06", "enlace-de-baja");
});

test(`${titulo("EU07")} [EXP-168/exportar-a-e2e-ahora]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await expect(filasAhora(page).first()).toBeVisible();
  const antesTotal = await totalAhora(page);
  const antesPendiente = await contador(page, "Pendiente");
  await foto(page, "EU07", "cola-antes");

  await buscar(page, "UATGE01");
  await filaDe(page, "UATGE01").click();
  await accion(page, "Exportar a E2E ahora").click();

  const aviso = page.getByRole("status").filter({ hasText: "encolado" });
  await expect(aviso).toContainText(
    "JSON generado y encolado para su exportación: lo entregará el siguiente ciclo del proceso de E2E.",
  );
  await expect(aviso).toContainText("en estado «Pendiente»");
  await expect(aviso).not.toContainText("enviado");
  const nueva = cola(page).locator("tbody tr.nuevo");
  await expect(nueva).toHaveCount(1);
  await expect(filasAhora(page).first()).toHaveClass(/nuevo/);
  await expect(nueva.locator("td").nth(1)).toHaveText("9601");
  await expect(nueva.locator("td").nth(5)).toHaveText("Manual");
  await expect(nueva.getByText("Pendiente", { exact: true })).toBeVisible();
  await expect(nueva.locator("td").nth(7)).toContainText("Sin procesar");
  expect(await totalAhora(page)).toBe(antesTotal + 1);
  expect(await contador(page, "Pendiente")).toBe(antesPendiente + 1);
  await foto(page, "EU07", "fila-manual-pendiente");
});

test(`${titulo("EU08")} [EXP-169/generar-json]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await buscar(page, "UATGE03");
  await filaDe(page, "UATGE03").click();

  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    accion(page, "Generar JSON").click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^E2E_Expediente_9621_\d{14}\.json$/);
  const bytes = readFileSync((await descarga.path()) as string);
  expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  expect(String.fromCharCode(bytes[0] as number)).toBe("{");
  expect(() => JSON.parse(bytes.toString("utf8"))).not.toThrow();
  await expect(
    page.getByRole("status").filter({ hasText: descarga.suggestedFilename() }),
  ).toContainText("(descargado en su navegador)");
  await foto(page, "EU08", "json-descargado");

  await elegirModo(page, "Histórico", "UATGE03");
  await buscar(page, "UATGE04", "historico");
  await filaDe(page, "UATGE04").click();
  const [otra] = await Promise.all([
    page.waitForEvent("download"),
    accion(page, "Generar JSON").click(),
  ]);
  expect(otra.suggestedFilename()).toMatch(/^E2E_Expediente_9631_\d{14}\.json$/);
  await foto(page, "EU08", "json-de-un-enlace-de-baja");
});

test(`${titulo("EU09")} [EXP-167/desvincular]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await buscar(page, "UATGE02");
  await filaDe(page, "UATGE02").click();
  await accion(page, "Desvincular").click();

  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toContainText(
    "¿Desvincular «UATGE02» y toda su familia (3 expedientes) de E2E? Se les dará de baja con el motivo «Baja desde form de Gestión».",
  );
  await foto(page, "EU09", "confirmacion");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(filaDe(page, "UATGE02")).toBeVisible();

  await accion(page, "Desvincular").click();
  await dialogo.getByRole("button", { name: "Desvincular", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "desvinculados de E2E" })).toContainText(
    "Expediente 9611 y toda su familia desvinculados de E2E",
  );
  await expect(filaDe(page, "UATGE02")).toHaveCount(0);
  await foto(page, "EU09", "desvinculado");

  const historico = consultaEnlaces(page, "historico", "UATGE02");
  await page.getByRole("button", { name: "Ver en Histórico" }).click();
  await historico;
  const fila = filaDe(page, "UATGE02");
  await expect(fila).toBeVisible();
  await expect(fila.locator("td").nth(5)).toHaveText("Baja desde form de Gestión");
  await fila.click();
  await expect(accion(page, "Desvincular")).toBeDisabled();
  await expect(accion(page, "Exportar a E2E ahora")).toBeDisabled();
  await expect(accion(page, "Generar JSON")).toBeEnabled();
  await foto(page, "EU09", "en-historico");
});

test(`${titulo("EU10")} [EXP-170/panel-de-cola-e2e]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await cola(page).getByRole("radio", { name: "Ayer" }).check();

  const ayer = cola(page).getByRole("table", { name: /^Cola E2E de ayer/ });
  await expect(ayer).toBeVisible();
  await expect(cola(page).getByText(/^Total ayer = /)).toHaveText(
    "Total ayer = 2 filas (0 pendientes + 1 procesadas + 1 fallidas)",
  );
  await expect(ayer.locator("tbody tr")).toHaveCount(2);
  await expect(ayer.locator("tbody tr").filter({ hasText: "9601" })).toHaveCount(1);
  const fallida = ayer.locator("tbody tr").filter({ hasText: "9611" });
  await expect(fallida).toHaveCount(1);
  await expect(fallida).toContainText("Fallido");
  await expect(fallida).toContainText("El JSON no supera la validación de esquema de E2E");
  await expect(ayer.locator("tbody tr").filter({ hasText: "9621" })).toHaveCount(0);
  await foto(page, "EU10", "ayer-sin-duplicados");
});

test(titulo("EU11"), async ({ page, context }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await expect(filasAhora(page).first()).toBeVisible();
  const generado = cola(page).getByText(/^Generado el /);
  const antesHora = (await generado.textContent()) ?? "";
  const antesTotal = await totalAhora(page);
  await foto(page, "EU11", "antes");

  // Otra pestaña de la misma sesión exporta; la primera no se entera hasta «Refrescar».
  const otra = await context.newPage();
  await otra.goto("/e2e");
  await expect(tabla(otra)).toBeVisible();
  await cuadroBuscar(otra).fill("UATGE01");
  await filaDe(otra, "UATGE01").click();
  await accion(otra, "Exportar a E2E ahora").click();
  await expect(otra.getByRole("status").filter({ hasText: "encolado" })).toBeVisible();
  await otra.close();

  expect(await totalAhora(page)).toBe(antesTotal);
  await page.waitForTimeout(1_100);
  await cola(page).getByRole("button", { name: "Refrescar" }).click();
  await expect.poll(() => totalAhora(page)).toBe(antesTotal + 1);
  await expect(generado).not.toHaveText(antesHora);
  await expect(
    page.getByRole("status").filter({ hasText: /^Cola actualizada a las / }),
  ).toBeVisible();
  await foto(page, "EU11", "despues-de-refrescar");
});

test(titulo("EU12"), async ({ page }) => {
  await empezarVerComo(page, "Prueba UAT del Gestor E2E");
  await abrirGestor(page);
  await buscar(page, "UATGE01");
  await filaDe(page, "UATGE01").click();
  await page.getByText("Ver miembros").click();

  await expect(page.getByText("Familia: 2 hijos")).toBeVisible();
  await expect(page.locator(".ge-fam li")).toHaveCount(4);
  await expect(filasAhora(page).first()).toBeVisible();
  for (const nombre of ["Desvincular", "Exportar a E2E ahora", "Generar JSON"]) {
    await expect(accion(page, nombre)).toBeDisabled();
  }
  await expect(
    page.getByText("«Ver como» es de solo lectura: las acciones están desactivadas."),
  ).toBeVisible();
  await foto(page, "EU12", "ver-como-sin-acciones");

  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
});

test(titulo("EU13"), async ({ page }) => {
  await empezarVerComo(page, "Prueba UAT del Gestor E2E");
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo para actuar").fill("Prueba UAT del Gestor E2E");
  await dialogo.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await abrirGestor(page);
  await buscar(page, "UATGE01");
  await filaDe(page, "UATGE01").click();
  for (const nombre of ["Desvincular", "Exportar a E2E ahora", "Generar JSON"]) {
    await expect(accion(page, nombre)).toBeEnabled();
  }
  await accion(page, "Exportar a E2E ahora").click();
  await expect(page.getByRole("status").filter({ hasText: "encolado" })).toBeVisible();
  await expect(cola(page).locator("tbody tr.nuevo")).toHaveCount(1);
  await expect(cola(page).locator("tbody tr.nuevo").locator("td").nth(5)).toHaveText("Manual");
  await foto(page, "EU13", "actuando-como-exporta");

  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("EU14"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  const entrada = page.getByRole("navigation", { name: "Menú principal de Expedientes" });
  await expect(entrada.getByRole("link", { name: "Gestor E2E" })).toHaveCount(0);
  await expect(entrada.locator(".sl.off", { hasText: "Gestor E2E" })).toContainText(
    "Solo personas tramitadoras",
  );
  await foto(page, "EU14", "menu-tecnico");
  await page.goto("/e2e");
  await expect(page.getByRole("alert")).toContainText(
    "Solo para personas tramitadoras Esta página no está disponible con su perfil.",
  );
  await expect(tabla(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "COLA DE EXPORTACIÓN E2E" })).toHaveCount(0);
  await foto(page, "EU14", "sin-acceso");
});

/** Luminancia relativa y contraste de WCAG 2.x entre dos colores `rgb(r, g, b)`. */
const canales = (rgb: string) => (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
const luz = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = canales(rgb).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [claro, oscuro] = [luz(a), luz(b)].sort((x, y) => y - x) as [number, number];
  return (claro + 0.05) / (oscuro + 0.05);
};

async function colores(guion: Locator) {
  return guion.evaluate((el) => {
    let fondo = "rgba(0, 0, 0, 0)";
    for (let n: Element | null = el; n; n = n.parentElement) {
      fondo = getComputedStyle(n).backgroundColor;
      if (fondo !== "rgba(0, 0, 0, 0)") break;
    }
    return { texto: getComputedStyle(el).color, fondo };
  });
}

test(titulo("EU15"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirGestor(page);
  await buscar(page, "UATGE01");
  const fila = filaDe(page, "UATGE01");
  for (const [columna, lectura] of [
    [4, "Sin baja"],
    [5, "Sin motivo"],
  ] as const) {
    const celda = fila.locator("td").nth(columna);
    await expect(celda.locator(".sr")).toHaveText(lectura);
    const guion = celda.locator(".nul");
    await expect(guion).toHaveText("—");
    const { texto, fondo } = await colores(guion);
    expect(contraste(texto, fondo)).toBeGreaterThanOrEqual(4.5);
  }
  await foto(page, "EU15", "guiones-sin-dato");
});
