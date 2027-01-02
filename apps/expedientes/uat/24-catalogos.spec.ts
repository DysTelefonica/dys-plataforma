import type { Browser, Locator, Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo, valorCampo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la edición de catálogos (uat/datos/casos-catalogos.json, casos GU*). Datos de
 * uat/datos/preparacion-catalogos.sql: seis filas «UAT cat …» por catálogo (siete en Comerciales, Lugares, PECAL y
 * RAC, y ocho en RAC) y expedientes «UAT catálogos» (ids 99601-99604 y 99611-99614). La preparación se aplica aquí y no en global-setup: esos expedientes cambiarían los totales
 * de las demás partes. Cada caso usa sus propias filas (no dependen del orden) y deja al final de cada captura lo
 * que el caso afirma: el mensaje con la ventana abierta y la lista tras cancelar.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-catalogos.sql"));

const CLAVE_DE_TITULO: Record<string, string> = {
  comerciales: "Comerciales",
  lugares: "Lugares de ejecución",
  pecal: "PECAL",
  racs: "RAC",
  ejercitos: "Ejércitos",
  cpv: "CPV",
  grados: "Grados de clasificación",
  organos: "Órganos de contratación",
  oficinas: "Oficinas de programa",
};

async function abrir(page: Page, clave: keyof typeof CLAVE_DE_TITULO) {
  await page.goto(`/entidades/${clave}`);
  await expect(page.getByRole("heading", { level: 1, name: CLAVE_DE_TITULO[clave] })).toBeVisible();
  await expect(page.locator(".ph-sub")).toContainText(/\d+ registros?/);
}

/** El número de registros que anuncia la cabecera (sin separador de miles). */
async function registros(page: Page): Promise<number> {
  // biome-ignore lint/performance/useDomNodeTextContent: se lee el texto tal como lo ve la persona
  const texto = (await page.locator(".ph-sub").innerText()).match(/([\d.]+) registros?/);
  if (!texto?.[1]) throw new Error("La cabecera no muestra el número de registros");
  return Number(texto[1].replaceAll(".", ""));
}

/** La fila de la tabla cuyo nombre es exactamente `nombre`. */
const fila = (page: Page, nombre: string): Locator =>
  page
    .locator("tbody tr")
    .filter({ has: page.getByRole("rowheader", { name: nombre, exact: true }) });

/** El aviso del resultado (la cabecera tiene además un `status` oculto para lectores de pantalla). */
const aviso = (page: Page) => page.locator("p.hint");
const dialogo = (page: Page) => page.getByRole("dialog");
const nuevo = (page: Page) => page.getByRole("button", { name: "Nuevo", exact: true });
const error = (dlg: Locator) => dlg.getByRole("alert");

async function altaPorFormulario(page: Page, nombre: string, descripcion?: string) {
  await nuevo(page).click();
  const dlg = dialogo(page);
  await dlg.getByLabel("Nombre").fill(nombre);
  if (descripcion !== undefined) await dlg.getByLabel("Descripción").fill(descripcion);
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  return dlg;
}

async function editarFila(page: Page, nombre: string) {
  await fila(page, nombre)
    .getByRole("button", { name: `Editar ${nombre}`, exact: true })
    .click();
  return dialogo(page);
}

async function eliminarFila(page: Page, nombre: string) {
  await fila(page, nombre)
    .getByRole("button", { name: `Eliminar ${nombre}`, exact: true })
    .click();
  const dlg = dialogo(page);
  await dlg.getByRole("button", { name: "Eliminar", exact: true }).click();
  return dlg;
}

test(`${titulo("GU01")} [EXP-139/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "ejercitos");
  const antes = await registros(page);
  await foto(page, "GU01", "lista-antes");
  const dlg = await altaPorFormulario(page, "UAT alta ejército", "Dado de alta desde la web");
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT alta ejército» dado de alta.");
  const nueva = fila(page, "UAT alta ejército");
  await expect(nueva).toBeVisible();
  await expect(nueva).toContainText("Dado de alta desde la web");
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "GU01", "ejercito-dado-de-alta");
});

test(`${titulo("GU02")} [EXP-136/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "cpv");
  await altaPorFormulario(page, "UAT alta CPV sin descripción");
  await expect(aviso(page)).toHaveText("Registro «UAT alta CPV sin descripción» dado de alta.");
  const nueva = fila(page, "UAT alta CPV sin descripción");
  await expect(nueva).toBeVisible();
  await expect(nueva.locator('td[data-l="Descripción"] .nul')).toHaveText("—");
  await foto(page, "GU02", "cpv-sin-descripcion");
});

test(titulo("GU03"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "ejercitos");
  const antes = await registros(page);
  await nuevo(page).click();
  const dlg = dialogo(page);
  await dlg.getByLabel("Descripción").fill("Sin nombre");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("Falta el campo Ejercito");
  await foto(page, "GU03", "falta-el-campo");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(dlg).toHaveCount(0);
  expect(await registros(page)).toBe(antes);
  await expect(page.getByRole("rowheader", { name: "Sin nombre" })).toHaveCount(0);
  await foto(page, "GU03", "lista-sin-cambios");
});

test(titulo("GU04"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "grados");
  const antes = await registros(page);
  await altaPorFormulario(page, "     ");
  const dlg = dialogo(page);
  await expect(error(dlg)).toContainText("Falta el campo GradoClasificacion");
  await foto(page, "GU04", "solo-espacios-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  expect(await registros(page)).toBe(antes);
  await foto(page, "GU04", "lista-sin-cambios");
});

test(titulo("GU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "cpv");
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  const antes = await registros(page);
  await altaPorFormulario(page, "UAT CAT OTRO");
  const dlg = dialogo(page);
  await expect(error(dlg)).toContainText("Ese nombre de CPV ya está registrado");
  await foto(page, "GU05", "duplicado-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  expect(await registros(page)).toBe(antes);
  await expect(page.getByRole("rowheader", { name: "UAT CAT OTRO", exact: true })).toHaveCount(0);
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  await foto(page, "GU05", "lista-sin-cambios");
});

test(titulo("GU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "grados");
  await expect(fila(page, "UAT cat libre editar")).toContainText("Descripción original");
  await foto(page, "GU06", "antes");
  const dlg = await editarFila(page, "UAT cat libre editar");
  await expect(dlg.getByLabel("Nombre")).toHaveValue("UAT cat libre editar");
  await dlg.getByLabel("Nombre").fill("UAT grado editado");
  await dlg.getByLabel("Descripción").fill("Descripción nueva");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(aviso(page)).toHaveText("Registro «UAT grado editado» guardado.");
  await expect(fila(page, "UAT grado editado")).toContainText("Descripción nueva");
  await expect(page.getByRole("rowheader", { name: "UAT cat libre editar" })).toHaveCount(0);
  await expect(fila(page, "UAT cat otro")).toContainText("Para duplicados");
  await foto(page, "GU06", "despues");
});

test(titulo("GU07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "oficinas");
  await expect(fila(page, "UAT cat sin cambios")).toContainText("Sin tocar");
  const dlg = await editarFila(page, "UAT cat sin cambios");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("No hay cambios que guardar");
  await foto(page, "GU07", "sin-cambios");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat sin cambios")).toContainText("Sin tocar");
  await foto(page, "GU07", "fila-igual");
});

test(titulo("GU08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "organos");
  const dlg = await editarFila(page, "UAT cat libre editar");
  await dlg.getByLabel("Nombre").fill("uat cat otro");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("Ese nombre de OrganoContratacion ya está registrado");
  await foto(page, "GU08", "renombrado-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat libre editar")).toContainText("Descripción original");
  await expect(fila(page, "UAT cat otro")).toContainText("Para duplicados");
  await foto(page, "GU08", "filas-sin-cambios");
});

test(`${titulo("GU09")} [EXP-149/eliminar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "oficinas");
  const antes = await registros(page);
  await fila(page, "UAT cat libre borrar")
    .getByRole("button", { name: "Eliminar UAT cat libre borrar", exact: true })
    .click();
  const dlg = dialogo(page);
  await expect(dlg).toContainText("¿Eliminar oficina de programa?");
  await expect(dlg).toContainText("Se eliminará «UAT cat libre borrar» del catálogo.");
  await foto(page, "GU09", "confirmacion");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat libre borrar")).toBeVisible();
  expect(await registros(page)).toBe(antes);
  await foto(page, "GU09", "cancelado-la-fila-sigue");
  await eliminarFila(page, "UAT cat libre borrar");
  await expect(aviso(page)).toHaveText("Registro «UAT cat libre borrar» eliminado.");
  await expect(page.getByRole("rowheader", { name: "UAT cat libre borrar" })).toHaveCount(0);
  expect(await registros(page)).toBe(antes - 1);
  await foto(page, "GU09", "eliminada");
});

test(titulo("GU10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "ejercitos");
  const dlg = await eliminarFila(page, "N/A");
  await expect(error(dlg)).toContainText(
    "Es una opción Estructural que otras herramientas necesitan.No se puede borrar",
  );
  await foto(page, "GU10", "na-protegida");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "N/A")).toBeVisible();
  await foto(page, "GU10", "na-sigue-en-la-lista");
});

/** Las líneas del mensaje de error de la ventana, tal como las ve la persona (`pre-line`). */
async function lineas(dlg: Locator): Promise<string[]> {
  // biome-ignore lint/performance/useDomNodeTextContent: los saltos de línea solo existen en el texto renderizado (`pre-line`)
  const texto = await dlg.locator(".en-txt").innerText();
  return texto.split("\n").map((l) => l.trim());
}

test(titulo("GU11"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "ejercitos");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  await expect(error(dlg)).toContainText("Ese Ejercito forma parte de estos expedientes");
  expect(await lineas(dlg)).toEqual([
    "Ese Ejercito forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await expect(error(dlg)).not.toContainText("RAC");
  await foto(page, "GU11", "ejercito-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU11", "la-fila-sigue");
});

test(titulo("GU12"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "grados");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  await expect(error(dlg)).toContainText("Al menos un expediente usa este grado de clasificación");
  await foto(page, "GU12", "grado-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU12", "la-fila-sigue");
});

test(titulo("GU13"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "organos");
  let dlg = await eliminarFila(page, "UAT cat en uso");
  await expect(error(dlg)).toContainText("Al menos un expediente usa este OrganoContratacion");
  await foto(page, "GU13", "organo-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await abrir(page, "oficinas");
  dlg = await eliminarFila(page, "UAT cat en uso");
  await expect(error(dlg)).toContainText("Al menos un expediente usa este OficinaPrograma");
  await foto(page, "GU13", "oficina-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU13", "la-oficina-sigue");
});

test(titulo("GU14"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "cpv");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  expect(await lineas(dlg)).toEqual([
    "Ese CPV forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await foto(page, "GU14", "cpv-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU14", "la-fila-sigue");
});

test(titulo("GU15"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "oficinas");
  await altaPorFormulario(page, "UAT O'Neill; Sección 1", "d'esc; ripción");
  await expect(aviso(page)).toHaveText("Registro «UAT O'Neill; Sección 1» dado de alta.");
  const nueva = fila(page, "UAT O'Neill; Sección 1");
  await expect(nueva).toBeVisible();
  await expect(nueva).toContainText("d'esc; ripción");
  await foto(page, "GU15", "apostrofo-y-punto-y-coma");
});

test(titulo("GU16"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "organos");
  const antes = await registros(page);
  const largo = "a".repeat(256);
  await altaPorFormulario(page, largo);
  const dlg = dialogo(page);
  await expect(error(dlg)).toContainText("El nombre no puede tener más de 255 caracteres.");
  expect(await registros(page)).toBe(antes);
  await foto(page, "GU16", "256-rechazado");
  await dlg.getByLabel("Nombre").fill(largo.slice(1));
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(fila(page, largo.slice(1))).toBeVisible();
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "GU16", "255-guardado");
});

test(titulo("GU17"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await foto(page, "GU17", "menu-del-tecnico");
  await page.goto("/entidades/ejercitos");
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar)/ })).toHaveCount(0);
  await foto(page, "GU17", "sin-acceso");
  const intento = await page.request.post("/api/entidades/ejercitos", {
    data: { nombre: "UAT técnico no puede" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades.",
  );
});

async function empezarComo(page: Page, modo: "ver" | "actuar") {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Prueba UAT de los catálogos");
  await dlg.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  if (modo === "actuar") {
    await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
    const d2 = page.getByRole("dialog");
    await d2.getByLabel("Motivo para actuar").fill("Alta UAT de un CPV");
    await d2.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
    await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
  }
}

test(titulo("GU18"), async ({ page }) => {
  await empezarComo(page, "ver");
  await page.goto("/entidades/cpv");
  await expect(page.getByRole("heading", { level: 1, name: "CPV" })).toBeVisible();
  await expect(page.locator(".ph-sub")).toContainText("Solo lectura");
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar) / })).toHaveCount(0);
  await foto(page, "GU18", "ver-como-solo-lectura");
  const intento = await page.request.post("/api/entidades/cpv", {
    data: { nombre: "UAT ver como no puede" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
});

test(titulo("GU19"), async ({ page }) => {
  await empezarComo(page, "actuar");
  await page.goto("/entidades/cpv");
  await expect(page.getByRole("heading", { level: 1, name: "CPV" })).toBeVisible();
  await altaPorFormulario(page, "UAT actuar como CPV", "Alta hecha actuando como Tramitadora");
  await expect(aviso(page)).toHaveText("Registro «UAT actuar como CPV» dado de alta.");
  await expect(fila(page, "UAT actuar como CPV")).toBeVisible();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await foto(page, "GU19", "alta-actuando-como");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

/** Una fila del fixture se deja como estaba por la API: los casos siguientes parten de los mismos datos. */
async function devolver(page: Page, clave: string, id: number, cuerpo: object) {
  const res = await page.request.put(`/api/entidades/${clave}/${id}`, { data: cuerpo });
  expect(res.status(), await res.text()).toBe(200);
}

// ---- Comerciales, Lugares de ejecución, PECAL y RAC (T5-T7) ----

test(`${titulo("GU20")} [EXP-133/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "comerciales");
  const antes = await registros(page);
  const dlg = await altaPorFormulario(page, "UAT alta comercial", "Alta desde la web");
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT alta comercial» dado de alta.");
  await expect(fila(page, "UAT alta comercial")).toContainText("Alta desde la web");
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "GU20", "comercial-dado-de-alta");
});

test(titulo("GU21"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "comerciales");
  const dlg = await eliminarFila(page, "N/A");
  await expect(error(dlg)).toContainText(
    "Es una opción Estructural que otras herramientas necesitan.No se puede borrar",
  );
  await foto(page, "GU21", "na-protegida");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "N/A")).toBeVisible();
  await foto(page, "GU21", "na-sigue-en-la-lista");
});

test(titulo("GU22"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "comerciales");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  expect(await lineas(dlg)).toEqual([
    "Ese comercial forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await foto(page, "GU22", "comercial-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU22", "la-fila-sigue");
});

test(`${titulo("GU23")} [EXP-145/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "lugares");
  const antes = await registros(page);
  const largo = Array.from({ length: 80 }, (_, i) => `Base${i + 1}`)
    .join(",")
    .slice(0, 300);
  expect(largo.length).toBe(300);
  const dlg = await altaPorFormulario(page, largo);
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toContainText("dado de alta.");
  const guardada = fila(page, largo);
  await expect(guardada).toBeVisible();
  // El nombre completo, de 300 caracteres, está en la celda (la captura lo parte en líneas).
  await expect(guardada.getByRole("rowheader")).toHaveText(largo);
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "GU23", "lugar-de-300-caracteres");
});

test(titulo("GU24"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "lugares");
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  const antes = await registros(page);
  await altaPorFormulario(page, "UAT CAT OTRO");
  const dlg = dialogo(page);
  await expect(error(dlg)).toContainText("Ese nombre de LugarEjecucion ya está registrado");
  await foto(page, "GU24", "duplicado-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  expect(await registros(page)).toBe(antes);
  await expect(page.getByRole("rowheader", { name: "UAT CAT OTRO", exact: true })).toHaveCount(0);
  await foto(page, "GU24", "lista-sin-cambios");
});

test(titulo("GU25"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "lugares");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  expect(await lineas(dlg)).toEqual([
    "Ese Lugar de Ejecución forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await foto(page, "GU25", "lugar-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU25", "la-fila-sigue");
});

test(titulo("GU26"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "pecal");
  await expect(fila(page, "UAT cat familia")).toContainText("Usada por una familia enlazada");
  await foto(page, "GU26", "antes");
  const dlg = await editarFila(page, "UAT cat familia");
  await dlg.getByLabel("Nombre").fill("UAT PECAL renombrado");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(aviso(page)).toHaveText("Registro «UAT PECAL renombrado» guardado.");
  await expect(fila(page, "UAT PECAL renombrado")).toContainText("Usada por una familia enlazada");
  await expect(page.getByRole("rowheader", { name: "UAT cat familia" })).toHaveCount(0);
  await foto(page, "GU26", "despues");
  await devolver(page, "pecal", 999007, {
    nombre: "UAT cat familia",
    descripcion: "Usada por una familia enlazada",
  });
});

test(titulo("GU27"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "pecal");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  expect(await lineas(dlg)).toEqual([
    "Esa PECAL forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await foto(page, "GU27", "pecal-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU27", "la-fila-sigue");
});

test(titulo("GU28"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "pecal");
  const dlg = await eliminarFila(page, "N/A");
  await expect(error(dlg)).toContainText(
    "Es una opción Estructural que otras herramientas necesitan.No se puede borrar",
  );
  await foto(page, "GU28", "na-protegida");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "N/A")).toBeVisible();
  await foto(page, "GU28", "na-sigue-en-la-lista");
});

/** El campo «Correo» de la ventana de un RAC. */
const correo = (dlg: Locator) => dlg.getByLabel("Correo");

test(`${titulo("GU29")} [EXP-157/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  await expect(page.getByRole("columnheader", { name: "Correo" })).toBeVisible();
  await nuevo(page).click();
  const dlg = dialogo(page);
  await dlg.getByLabel("Nombre").fill("UAT alta RAC");
  await correo(dlg).fill("  alta.rac@ejemplo.invalid  ");
  await dlg.getByLabel("Descripción").fill("RAC con correo");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT alta RAC» dado de alta.");
  const nueva = fila(page, "UAT alta RAC");
  await expect(nueva.locator('td[data-l="Correo"]')).toHaveText("alta.rac@ejemplo.invalid");
  await expect(nueva).toContainText("RAC con correo");
  await foto(page, "GU29", "rac-con-correo");
});

test(titulo("GU30"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  await expect(fila(page, "UAT cat con correo").locator('td[data-l="Correo"]')).toHaveText(
    "con.correo@ejemplo.invalid",
  );
  await foto(page, "GU30", "antes");
  const dlg = await editarFila(page, "UAT cat con correo");
  await expect(correo(dlg)).toHaveValue("con.correo@ejemplo.invalid");
  await correo(dlg).fill("cambiado.rac@ejemplo.invalid");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(aviso(page)).toHaveText("Registro «UAT cat con correo» guardado.");
  const guardada = fila(page, "UAT cat con correo");
  await expect(guardada.locator('td[data-l="Correo"]')).toHaveText("cambiado.rac@ejemplo.invalid");
  await expect(guardada).toContainText("Para el correo");
  await foto(page, "GU30", "despues");
  await devolver(page, "racs", 9910008, {
    nombre: "UAT cat con correo",
    descripcion: "Para el correo",
    correo: "con.correo@ejemplo.invalid",
  });
});

test(titulo("GU31"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  const dlg = await editarFila(page, "UAT cat sin cambios");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("No hay cambios que guardar");
  await foto(page, "GU31", "sin-cambios");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat sin cambios")).toContainText("Sin tocar");
  await foto(page, "GU31", "fila-igual");
});

test(titulo("GU32"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  const dlg = await eliminarFila(page, "UAT cat en uso");
  expect(await lineas(dlg)).toEqual([
    "Ese RAC forma parte de estos expedientes",
    "UAT-CT-01",
    "UAT-CT-02",
  ]);
  await foto(page, "GU32", "rac-en-uso");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(fila(page, "UAT cat en uso")).toBeVisible();
  await foto(page, "GU32", "la-fila-sigue");
});

test(titulo("GU33"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  const antes = await registros(page);
  await nuevo(page).click();
  const dlg = dialogo(page);
  await dlg.getByLabel("Nombre").fill("UAT RAC correo largo");
  const largo = "c".repeat(256);
  await correo(dlg).fill(largo);
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("El correo no puede tener más de 255 caracteres.");
  expect(await registros(page)).toBe(antes);
  await foto(page, "GU33", "256-rechazado");
  await correo(dlg).fill(largo.slice(1));
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(fila(page, "UAT RAC correo largo")).toBeVisible();
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "GU33", "255-guardado");
});

test(titulo("GU34"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "racs");
  const antes = await registros(page);
  await nuevo(page).click();
  const dlg = dialogo(page);
  await correo(dlg).fill("sin.nombre@ejemplo.invalid");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(error(dlg)).toContainText("Falta el campo RAC");
  await foto(page, "GU34", "falta-el-campo");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(dlg).toHaveCount(0);
  expect(await registros(page)).toBe(antes);
  await foto(page, "GU34", "lista-sin-cambios");
});

test(titulo("GU35"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await page.goto("/entidades/racs");
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar)/ })).toHaveCount(0);
  await foto(page, "GU35", "sin-acceso-a-rac");
  for (const clave of ["comerciales", "lugares", "pecal", "racs"]) {
    const intento = await page.request.post(`/api/entidades/${clave}`, {
      data: { nombre: "UAT técnico no puede" },
    });
    expect(intento.status(), clave).toBe(403);
    expect(await intento.text()).toContain(
      "Solo las personas tramitadoras pueden modificar las entidades.",
    );
  }
});

test(titulo("GU36"), async ({ page }) => {
  await empezarComo(page, "ver");
  await page.goto("/entidades/racs");
  await expect(page.getByRole("heading", { level: 1, name: "RAC" })).toBeVisible();
  await expect(page.locator(".ph-sub")).toContainText("Solo lectura");
  await expect(page.getByRole("columnheader", { name: "Correo" })).toBeVisible();
  await expect(fila(page, "UAT cat con correo").locator('td[data-l="Correo"]')).toHaveText(
    "con.correo@ejemplo.invalid",
  );
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar) / })).toHaveCount(0);
  await foto(page, "GU36", "ver-como-solo-lectura");
  const intento = await page.request.post("/api/entidades/racs", {
    data: { nombre: "UAT ver como no puede", correo: "x@ejemplo.invalid" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
});

// ---- Alta rápida desde la ficha (T10): el «+» de los combos de General y de los bloques de Entidades ----
// Expedientes 99621-99627 de uat/datos/preparacion-catalogos.sql (sin ninguna fila de catálogo ni vínculo).

const editarFicha = (page: Page) => page.getByRole("button", { name: "Editar", exact: true });
const combo = (page: Page, etiqueta: string) => page.getByLabel(etiqueta, { exact: true });
const elegida = (page: Page, etiqueta: string) => combo(page, etiqueta).locator("option:checked");
const mas = (page: Page, nombre: string) => page.getByRole("button", { name: nombre, exact: true });
const grupo = (page: Page, nombre: string) =>
  page
    .getByRole("tabpanel")
    .locator(".fi-grupo")
    .filter({ has: page.getByRole("heading", { name: nombre }) });
const avisoFicha = (page: Page, texto: string) =>
  page.getByRole("status").filter({ hasText: texto });

/** El combo «Añadir …» de un bloque de Entidades (los combos de la pestaña añaden al elegir, L12). */
const comboDe = (bloque: Locator, etiqueta: string) =>
  bloque.getByRole("combobox", { name: etiqueta, exact: true });
const opcionesDe = (bloque: Locator) => bloque.getByRole("option");

/** Abre la lista del combo, cuenta las opciones que cumplen `nombre` y la cierra con Escape sin elegir nada. */
async function ofrece(
  bloque: Locator,
  etiqueta: string,
  nombre?: string | RegExp,
): Promise<number> {
  const campo = comboDe(bloque, etiqueta);
  await campo.click();
  const n = await opcionesDe(bloque)
    .filter(nombre === undefined ? {} : { hasText: nombre })
    .count();
  await campo.press("Escape");
  await expect(opcionesDe(bloque)).toHaveCount(0);
  return n;
}

/** Pulsa un «+», rellena la ventana de alta y la envía. */
async function altaDesdeMas(
  page: Page,
  boton: string,
  datos: { nombre: string; descripcion?: string; correo?: string },
) {
  await mas(page, boton).click();
  const dlg = dialogo(page);
  await dlg.getByLabel("Nombre").fill(datos.nombre);
  if (datos.correo !== undefined) await dlg.getByLabel("Correo").fill(datos.correo);
  if (datos.descripcion !== undefined) await dlg.getByLabel("Descripción").fill(datos.descripcion);
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  return dlg;
}

/** Cuántas filas tiene un catálogo, leído por la API (lo que ve el Gestor de entidades). */
async function filasDe(page: Page, clave: string): Promise<string[]> {
  const res = await page.request.get(`/api/entidades/${clave}`);
  expect(res.status()).toBe(200);
  return ((await res.json()) as { filas: { nombre: string }[] }).filas.map((f) => f.nombre);
}

async function otraSesion(browser: Browser, modo: "ver" | "actuar" | "tecnico"): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: process.env.UAT_BASE_URL });
  const page = await contexto.newPage();
  if (modo === "tecnico") await iniciarSesion(page, "tecnico");
  else await empezarComo(page, modo);
  return page;
}

test(`${titulo("GU37")} [EXP-082/alta-rapida-de-un-grado-de-clasificacion]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99621);
  await editarFicha(page).click();
  await expect(elegida(page, "Clasificación")).toHaveText("—");
  await page.getByLabel("Título", { exact: true }).fill("UAT AR título sin registrar");
  await foto(page, "GU37", "antes-del-alta");
  const dlg = await altaDesdeMas(page, "Nuevo grado de clasificación", {
    nombre: "UAT AR grado",
    descripcion: "Alta rápida desde la ficha",
  });
  await expect(dlg).toHaveCount(0);
  await expect(elegida(page, "Clasificación")).toHaveText("UAT AR grado");
  // Lo escrito sin registrar sigue ahí: el alta solo recarga y elige en su combo.
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue(
    "UAT AR título sin registrar",
  );
  await foto(page, "GU37", "grado-elegido");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(valorCampo(page, "Clasificación")).toHaveText("—");
  await expect(valorCampo(page, "Título")).toHaveText("UAT alta rápida: grado sin guardar");
  await foto(page, "GU37", "expediente-sin-guardar");
  expect(await filasDe(page, "grados")).toContain("UAT AR grado");
  await abrir(page, "grados");
  await expect(fila(page, "UAT AR grado")).toBeVisible();
  await foto(page, "GU37", "grado-en-el-catalogo");
});

test(`${titulo("GU38")} [EXP-081/clasificacion-y-organismos] [EXP-222/alta-rapida-de-un-organo-de-contratacion] [EXP-223/alta-rapida-de-una-oficina-de-programa] [EXP-224/alta-rapida-de-un-ejercito]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99622);
  await editarFicha(page).click();
  await altaDesdeMas(page, "Nuevo ejército", { nombre: "UAT AR ejército" });
  await expect(dialogo(page)).toHaveCount(0);
  await expect(elegida(page, "Ejército")).toHaveText("UAT AR ejército");
  await expect(elegida(page, "Órgano de contratación")).toHaveText("—");
  await altaDesdeMas(page, "Nuevo órgano de contratación", { nombre: "UAT AR órgano" });
  await expect(dialogo(page)).toHaveCount(0);
  await expect(elegida(page, "Órgano de contratación")).toHaveText("UAT AR órgano");
  await altaDesdeMas(page, "Nueva oficina de programa", { nombre: "UAT AR oficina" });
  await expect(dialogo(page)).toHaveCount(0);
  await expect(elegida(page, "Oficina de programa")).toHaveText("UAT AR oficina");
  await expect(elegida(page, "Ejército")).toHaveText("UAT AR ejército");
  await expect(elegida(page, "Clasificación")).toHaveText("—");
  await foto(page, "GU38", "tres-elegidos");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Ejército")).toHaveText("UAT AR ejército");
  await expect(valorCampo(page, "Órgano de contratación")).toHaveText("UAT AR órgano");
  await expect(valorCampo(page, "Oficina de programa")).toHaveText("UAT AR oficina");
  await expect(valorCampo(page, "Clasificación")).toHaveText("—");
  await foto(page, "GU38", "registrado-tras-recargar");
});

test(titulo("GU39"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const antes = await filasDe(page, "ejercitos");
  await abrirFicha(page, 99623);
  await editarFicha(page).click();
  // Las opciones llegan con el catálogo: se espera a la fila «N/A» antes de leerlas.
  await expect(combo(page, "Ejército").locator("option", { hasText: "N/A" })).toHaveCount(1);
  const opciones = await combo(page, "Ejército").locator("option").allTextContents();
  for (const nombre of ["", "     "]) {
    await mas(page, "Nuevo ejército").click();
    const dlg = dialogo(page);
    await dlg.getByLabel("Nombre").fill(nombre);
    await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(error(dlg)).toContainText("Falta el campo Ejercito");
    await expect(dlg).toBeVisible();
    if (nombre === "") await foto(page, "GU39", "falta-el-campo");
    await dlg.getByRole("button", { name: "Cancelar" }).click();
    await expect(dlg).toHaveCount(0);
  }
  await expect(elegida(page, "Ejército")).toHaveText("—");
  expect(await combo(page, "Ejército").locator("option").allTextContents()).toEqual(opciones);
  expect(await filasDe(page, "ejercitos")).toEqual(antes);
  await foto(page, "GU39", "combo-sin-cambios");
});

test(titulo("GU40"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const antes = await filasDe(page, "organos");
  await abrirFicha(page, 99623);
  await editarFicha(page).click();
  // Las opciones llegan con el catálogo: se espera a «UAT cat otro» antes de leerlas.
  await expect(
    combo(page, "Órgano de contratación").locator("option", { hasText: "UAT cat otro" }),
  ).toHaveCount(1);
  const opciones = await combo(page, "Órgano de contratación").locator("option").allTextContents();
  expect(opciones.filter((o) => o === "UAT cat otro")).toHaveLength(1);
  const dlg = await altaDesdeMas(page, "Nuevo órgano de contratación", { nombre: "UAT CAT OTRO" });
  await expect(error(dlg)).toContainText("Ese nombre de OrganoContratacion ya está registrado");
  await expect(dlg).toBeVisible();
  await foto(page, "GU40", "duplicado-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(elegida(page, "Órgano de contratación")).toHaveText("—");
  expect(await combo(page, "Órgano de contratación").locator("option").allTextContents()).toEqual(
    opciones,
  );
  expect(await filasDe(page, "organos")).toEqual(antes);
  await foto(page, "GU40", "combo-sin-cambios");
});

test(titulo("GU41"), async ({ page, browser }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 99623);
  await expect(editarFicha(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Nuev[ao] / })).toHaveCount(0);
  await foto(page, "GU41", "tecnico-sin-editar");
  const ver = await otraSesion(browser, "ver");
  await abrirFicha(ver, 99623);
  await expect(editarFicha(ver)).toHaveCount(0);
  await expect(ver.getByRole("button", { name: /^Nuev[ao] / })).toHaveCount(0);
  await foto(ver, "GU41", "ver-como-sin-editar");
  const intento = await ver.request.post("/api/entidades/grados", {
    data: { nombre: "UAT AR ver como no puede" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
  await ver.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("GU42"), async ({ page }) => {
  await empezarComo(page, "actuar");
  await abrirFicha(page, 99623);
  await editarFicha(page).click();
  await altaDesdeMas(page, "Nuevo ejército", { nombre: "UAT AR actuando" });
  await expect(dialogo(page)).toHaveCount(0);
  await expect(elegida(page, "Ejército")).toHaveText("UAT AR actuando");
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await foto(page, "GU42", "alta-actuando-como");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(valorCampo(page, "Ejército")).toHaveText("—");
  expect(await filasDe(page, "ejercitos")).toContain("UAT AR actuando");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(`${titulo("GU43")} [EXP-100/alta-rapida-de-un-comercial]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99624, "entidades");
  const comerciales = grupo(page, "Comerciales");
  await expect(comerciales.locator(".fi-n")).toHaveText("0");
  await expect(comerciales.getByText("Ninguno")).toBeVisible();
  await foto(page, "GU43", "sin-comerciales");
  const dlg = await altaDesdeMas(page, "Nuevo comercial", {
    nombre: "UAT AR comercial",
    descripcion: "Alta rápida desde la ficha",
  });
  await expect(dlg).toHaveCount(0);
  await expect(avisoFicha(page, "dado de alta y añadido al expediente")).toHaveText(
    "Comercial «UAT AR comercial» dado de alta y añadido al expediente.",
  );
  await expect(comerciales.locator(".fi-n")).toHaveText("1");
  await expect(comerciales.locator(".fe-lista")).toContainText("UAT AR comercial");
  expect(await ofrece(comerciales, "Añadir comercial", "UAT AR comercial")).toBe(1);
  await foto(page, "GU43", "comercial-enlazado");
  await page.reload();
  await expect(grupo(page, "Comerciales").locator(".fe-lista")).toContainText("UAT AR comercial");
  await expect(grupo(page, "Comerciales").locator(".fi-n")).toHaveText("1");
  await foto(page, "GU43", "tras-recargar");
});

test(`${titulo("GU44")} [EXP-229/alta-rapida-de-un-codigo-cpv]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99625, "entidades");
  await altaDesdeMas(page, "Nuevo CPV", { nombre: "UAT AR CPV" });
  await expect(avisoFicha(page, "UAT AR CPV")).toHaveText(
    "CPV «UAT AR CPV» dado de alta y añadido al expediente.",
  );
  await expect(grupo(page, "CPV").locator(".fi-n")).toHaveText("1");
  await expect(grupo(page, "CPV").locator(".fe-lista")).toContainText("UAT AR CPV");
  await altaDesdeMas(page, "Nuevo lugar de ejecución", { nombre: "UAT AR lugar" });
  await expect(avisoFicha(page, "UAT AR lugar")).toHaveText(
    "Lugar de ejecución «UAT AR lugar» dado de alta y añadido al expediente.",
  );
  await expect(grupo(page, "Lugares de ejecución").locator(".fi-n")).toHaveText("1");
  await expect(grupo(page, "Lugares de ejecución").locator(".fe-lista")).toContainText(
    "UAT AR lugar",
  );
  expect(await ofrece(grupo(page, "CPV"), "Añadir CPV", "UAT AR CPV")).toBe(1);
  expect(
    await ofrece(grupo(page, "Lugares de ejecución"), "Añadir lugar de ejecución", "UAT AR lugar"),
  ).toBe(1);
  await foto(page, "GU44", "cpv-y-lugar-enlazados");
});

test(`${titulo("GU45")} [EXP-230/alta-rapida-de-una-pecal] [EXP-231/alta-rapida-de-un-rac]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99626, "entidades");
  await altaDesdeMas(page, "Nueva PECAL", { nombre: "UAT AR PECAL" });
  await expect(avisoFicha(page, "UAT AR PECAL")).toHaveText(
    "PECAL «UAT AR PECAL» dada de alta y añadida al expediente.",
  );
  await expect(grupo(page, "PECAL").locator(".fe-lista")).toContainText("UAT AR PECAL");
  await altaDesdeMas(page, "Nuevo RAC", { nombre: "UAT AR RAC", correo: "ar.rac@ejemplo.invalid" });
  await expect(avisoFicha(page, "UAT AR RAC")).toHaveText(
    "RAC «UAT AR RAC» dado de alta y añadido al expediente.",
  );
  await expect(grupo(page, "RAC").locator(".fi-n")).toHaveText("1");
  await expect(grupo(page, "RAC").locator(".fe-lista")).toContainText(
    "UAT AR RAC · ar.rac@ejemplo.invalid",
  );
  await expect(grupo(page, "PECAL").locator(".fi-n")).toHaveText("1");
  await foto(page, "GU45", "pecal-y-rac-enlazados");
});

test(titulo("GU46"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const antes = await filasDe(page, "comerciales");
  await abrirFicha(page, 99627, "entidades");
  const comerciales = grupo(page, "Comerciales");
  const opciones = await ofrece(comerciales, "Añadir comercial");
  const dlg = await altaDesdeMas(page, "Nuevo comercial", { nombre: "     " });
  await expect(error(dlg)).toContainText("Falta el campo Comercial");
  await expect(dlg).toBeVisible();
  await foto(page, "GU46", "falta-el-campo");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(comerciales.locator(".fi-n")).toHaveText("0");
  expect(await ofrece(comerciales, "Añadir comercial")).toBe(opciones);
  await expect(page.getByRole("status").filter({ hasText: "dado de alta" })).toHaveCount(0);
  expect(await filasDe(page, "comerciales")).toEqual(antes);
  await foto(page, "GU46", "sin-cambios");
});

test(titulo("GU47"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const antes = await filasDe(page, "pecal");
  await abrirFicha(page, 99627, "entidades");
  const pecal = grupo(page, "PECAL");
  const dlg = await altaDesdeMas(page, "Nueva PECAL", { nombre: "UAT CAT OTRO" });
  await expect(error(dlg)).toContainText("Ese nombre de PECAL ya está registrado");
  await expect(dlg).toBeVisible();
  await foto(page, "GU47", "duplicado-rechazado");
  await dlg.getByRole("button", { name: "Cancelar" }).click();
  await expect(pecal.locator(".fi-n")).toHaveText("0");
  await expect(pecal.getByText("Ninguno")).toBeVisible();
  expect(await ofrece(pecal, "Añadir PECAL", /^UAT cat otro$/)).toBe(1);
  expect(await filasDe(page, "pecal")).toEqual(antes);
  await foto(page, "GU47", "sin-cambios");
});

test(titulo("GU48"), async ({ page, browser }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 99623, "entidades");
  await expect(page.getByRole("button", { name: /^Nuev[ao] / })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: /^Añadir / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  await foto(page, "GU48", "tecnico-sin-botones");
  const prohibido = await page.request.post("/api/entidades/comerciales", {
    data: { nombre: "UAT AR técnico no puede" },
  });
  expect(prohibido.status()).toBe(403);
  expect(await prohibido.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades.",
  );
  const ver = await otraSesion(browser, "ver");
  await abrirFicha(ver, 99623, "entidades");
  await expect(grupo(ver, "Comerciales")).toBeVisible();
  await expect(ver.getByRole("button", { name: /^Nuev[ao] / })).toHaveCount(0);
  await expect(ver.getByRole("combobox", { name: /^Añadir / })).toHaveCount(0);
  await expect(ver.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  await foto(ver, "GU48", "ver-como-sin-botones");
  const intento = await ver.request.post("/api/entidades/comerciales", {
    data: { nombre: "UAT AR ver como no puede" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
  await ver.getByRole("button", { name: "Salir", exact: true }).click();
});

// ---- Añadir al elegir en los combos de Entidades (L12): `AfterUpdate` del Access ----
// Expedientes 99630-99635 de uat/datos/preparacion-catalogos.sql; filas «UAT sel uno» y «UAT sel dos» de cada catálogo.

/** Los cinco bloques de la pestaña Entidades con su combo, el aviso al añadir y cómo se ve la fila añadida. */
const BLOQUES = [
  { bloque: "PECAL", etiqueta: "Añadir PECAL", aviso: "PECAL añadida.", fila: "UAT sel uno" },
  { bloque: "CPV", etiqueta: "Añadir CPV", aviso: "CPV añadido.", fila: "UAT sel uno" },
  {
    bloque: "Lugares de ejecución",
    etiqueta: "Añadir lugar de ejecución",
    aviso: "Lugar de ejecución añadido.",
    fila: "UAT sel uno",
  },
  {
    bloque: "Comerciales",
    etiqueta: "Añadir comercial",
    aviso: "Comercial añadido.",
    fila: "UAT sel uno",
  },
  {
    bloque: "RAC",
    etiqueta: "Añadir RAC",
    aviso: "RAC añadido.",
    fila: "UAT sel uno · sel.uno@ejemplo.invalid",
  },
] as const;

/** Elige una opción del combo con el ratón: abre la lista y pulsa la opción. */
async function elegirConRaton(bloque: Locator, etiqueta: string, opcion: string | RegExp) {
  await comboDe(bloque, etiqueta).click();
  await bloque.getByRole("option", { name: opcion }).first().click();
}

test(`${titulo("GU49")} [EXP-093/anadir-un-comercial-al-expediente] [EXP-094/anadir-un-codigo-cpv-al-expediente] [EXP-098/anadir-una-pecal-al-expediente] [EXP-099/anadir-un-rac-al-expediente]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99630, "entidades");
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("combobox", { name: /^Añadir / })).toHaveCount(5);
  await expect(panel.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  for (const b of BLOQUES) await expect(grupo(page, b.bloque).locator(".fi-n")).toHaveText("0");
  await comboDe(grupo(page, "PECAL"), "Añadir PECAL").click();
  await expect(grupo(page, "PECAL").getByRole("option", { name: "UAT sel uno" })).toBeVisible();
  await foto(page, "GU49", "lista-abierta-sin-boton-anadir", { alto: 1100 });
  await page.keyboard.press("Escape");
  for (const b of BLOQUES) {
    const g = grupo(page, b.bloque);
    await elegirConRaton(g, b.etiqueta, /^UAT sel uno/);
    await expect(avisoFicha(page, b.aviso)).toBeVisible();
    await expect(g.locator(".fi-n")).toHaveText("1");
    await expect(g.locator(".fe-lista")).toContainText(b.fila);
    await expect(comboDe(g, b.etiqueta)).toHaveValue("");
    await expect(g.getByRole("option")).toHaveCount(0);
  }
  await foto(page, "GU49", "cinco-filas-anadidas", { alto: 1300 });
  await page.reload();
  for (const b of BLOQUES) {
    await expect(grupo(page, b.bloque).locator(".fi-n")).toHaveText("1");
    await expect(grupo(page, b.bloque).locator(".fe-lista")).toContainText(b.fila);
  }
  await foto(page, "GU49", "tras-recargar", { alto: 1300 });
});

test(titulo("GU50"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99631, "entidades");
  const comerciales = grupo(page, "Comerciales");
  const campo = comboDe(comerciales, "Añadir comercial");
  await campo.focus();
  // Recorrer la lista con las flechas solo resalta una opción: no añade nada (como el Access, que añade al confirmar).
  await campo.press("ArrowDown");
  await campo.press("ArrowDown");
  await campo.press("ArrowDown");
  await expect(campo).toHaveAttribute("aria-expanded", "true");
  const activa = comerciales.locator('[role="option"][aria-selected="true"]');
  await expect(activa).toHaveCount(1);
  const idActiva = await activa.getAttribute("id");
  await expect(campo).toHaveAttribute("aria-activedescendant", idActiva as string);
  await expect(comerciales.locator(".fi-n")).toHaveText("0");
  await expect(comerciales.getByText("Ninguno")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Comercial añadido." })).toHaveCount(0);
  await foto(page, "GU50", "flechas-sin-anadir");
  // Escape cierra la lista sin añadir y vacía el campo.
  await campo.press("Escape");
  await expect(campo).toHaveAttribute("aria-expanded", "false");
  await expect(comerciales.locator(".fi-n")).toHaveText("0");
  // Tab con una opción resaltada tampoco añade.
  await campo.press("ArrowDown");
  await campo.press("Tab");
  await expect(comerciales.locator(".fi-n")).toHaveText("0");
  await expect(opcionesDe(comerciales)).toHaveCount(0);
  await foto(page, "GU50", "escape-y-tab-sin-anadir");
  // Intro con una opción resaltada sí la añade y el foco se queda en el campo.
  await campo.focus();
  await campo.fill("UAT sel dos");
  await campo.press("ArrowDown");
  await expect(comerciales.getByRole("option")).toHaveCount(1);
  await expect(comerciales.getByRole("option")).toHaveAttribute("aria-selected", "true");
  await foto(page, "GU50", "opcion-resaltada");
  await campo.press("Enter");
  await expect(avisoFicha(page, "Comercial añadido.")).toBeVisible();
  await expect(comerciales.locator(".fi-n")).toHaveText("1");
  await expect(comerciales.locator(".fe-lista")).toContainText("UAT sel dos");
  await expect(comerciales.locator(".fe-lista")).not.toContainText("UAT sel uno");
  await expect(campo).toBeFocused();
  await expect(campo).toHaveValue("");
  await foto(page, "GU50", "anadido-con-intro");
});

test(titulo("GU51"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99632, "entidades");
  const cpv = grupo(page, "CPV");
  const campo = comboDe(cpv, "Añadir CPV");
  // Escribir filtra por «contiene», sin distinguir mayúsculas ni tildes.
  await campo.fill("uat sel");
  await expect(cpv.getByRole("option")).toHaveCount(2);
  await expect(cpv.getByRole("option").nth(0)).toHaveText("UAT sel dos");
  await expect(cpv.getByRole("option").nth(1)).toHaveText("UAT sel uno");
  await foto(page, "GU51", "filtrado-por-texto");
  await campo.fill("ÚAT SEL UNO");
  await expect(cpv.getByRole("option")).toHaveCount(1);
  await expect(cpv.getByRole("option")).toHaveText("UAT sel uno");
  // Sin coincidencias: se avisa y Intro no añade nada.
  await campo.fill("zzz no existe");
  await expect(cpv.getByRole("option")).toHaveCount(0);
  await expect(cpv.getByText("Sin coincidencias")).toBeVisible();
  await campo.press("Enter");
  await expect(cpv.locator(".fi-n")).toHaveText("0");
  await expect(page.getByRole("status").filter({ hasText: "CPV añadido." })).toHaveCount(0);
  await foto(page, "GU51", "sin-coincidencias");
  // Una única coincidencia escrita y Intro (sin flechas) la confirma.
  await campo.fill("UAT sel uno");
  await campo.press("Enter");
  await expect(avisoFicha(page, "CPV añadido.")).toBeVisible();
  await expect(cpv.locator(".fi-n")).toHaveText("1");
  await expect(cpv.locator(".fe-lista")).toContainText("UAT sel uno");
  await expect(cpv.locator(".fe-lista")).not.toContainText("UAT sel dos");
  await foto(page, "GU51", "unica-coincidencia-con-intro");
  // Dos coincidencias y Intro sin elegir ninguna: no se añade nada.
  await campo.fill("uat sel");
  await campo.press("Enter");
  await expect(cpv.locator(".fi-n")).toHaveText("1");
  await expect(cpv.getByRole("option")).toHaveCount(2);
  await foto(page, "GU51", "dos-coincidencias-sin-elegir");
});

test(titulo("GU52"), async ({ page }) => {
  await empezarComo(page, "actuar");
  await abrirFicha(page, 99633, "entidades");
  const pecal = grupo(page, "PECAL");
  await expect(pecal.locator(".fi-n")).toHaveText("0");
  await elegirConRaton(pecal, "Añadir PECAL", /^UAT sel uno/);
  await expect(avisoFicha(page, "PECAL añadida.")).toBeVisible();
  await expect(pecal.locator(".fi-n")).toHaveText("1");
  await expect(pecal.locator(".fe-lista")).toContainText("UAT sel uno");
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await foto(page, "GU52", "anadido-actuando-como");
  await page.reload();
  await expect(grupo(page, "PECAL").locator(".fe-lista")).toContainText("UAT sel uno");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("GU53"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const creada = await page.request.post("/api/entidades/pecal", {
    data: { nombre: "UAT sel retirada" },
  });
  expect(creada.status()).toBe(201);
  const { id } = (await creada.json()) as { id: number };
  await abrirFicha(page, 99635, "entidades");
  const pecal = grupo(page, "PECAL");
  const antes = await ofrece(pecal, "Añadir PECAL", "UAT sel retirada");
  expect(antes).toBe(1);
  // Otra persona retira la fila del catálogo mientras la ficha sigue abierta con su lista antigua.
  const retirada = await page.request.delete(`/api/entidades/pecal/${id}`);
  expect(retirada.status()).toBe(204);
  await elegirConRaton(pecal, "Añadir PECAL", "UAT sel retirada");
  await expect(page.getByRole("alert")).toContainText(
    "Se ha elegido una PECAL que parece no estar registrada previamente",
  );
  await expect(pecal.locator(".fi-n")).toHaveText("0");
  await expect(pecal.getByText("Ninguno")).toBeVisible();
  await foto(page, "GU53", "opcion-retirada-rechazada");
  // El combo sigue usable: se elige una fila que sí existe.
  await elegirConRaton(pecal, "Añadir PECAL", /^UAT sel dos/);
  await expect(pecal.locator(".fi-n")).toHaveText("1");
  await expect(pecal.locator(".fe-lista")).toContainText("UAT sel dos");
  await foto(page, "GU53", "combo-sigue-usable");
});

// ---- Cierre de la fase 3: casos añadidos tras la auditoría de fixtures (GU54-GU56) ----

test(titulo("GU54"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "grados");
  await altaPorFormulario(page, "UAT mayus original");
  await expect(aviso(page)).toHaveText("Registro «UAT mayus original» dado de alta.");
  const tras = await registros(page);
  await foto(page, "GU54", "alta-en-minusculas");
  const dlg = await editarFila(page, "UAT mayus original");
  await dlg.getByLabel("Nombre").fill("UAT MAYUS ORIGINAL");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT MAYUS ORIGINAL» guardado.");
  await expect(fila(page, "UAT MAYUS ORIGINAL")).toBeVisible();
  await expect(
    page.getByRole("rowheader", { name: "UAT mayus original", exact: true }),
  ).toHaveCount(0);
  expect(await registros(page)).toBe(tras);
  await foto(page, "GU54", "renombrado-solo-mayusculas");
});

test(titulo("GU55"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, "ejercitos");
  await altaPorFormulario(page, "UAT solo descripción", "Primera");
  await expect(fila(page, "UAT solo descripción")).toContainText("Primera");
  const tras = await registros(page);
  const dlg = await editarFila(page, "UAT solo descripción");
  await expect(dlg.getByLabel("Nombre")).toHaveValue("UAT solo descripción");
  await dlg.getByLabel("Descripción").fill("Segunda");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT solo descripción» guardado.");
  await expect(fila(page, "UAT solo descripción")).toContainText("Segunda");
  await foto(page, "GU55", "descripcion-cambiada");
  const vacia = await editarFila(page, "UAT solo descripción");
  await vacia.getByLabel("Descripción").fill("");
  await vacia.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(vacia).toHaveCount(0);
  const nueva = fila(page, "UAT solo descripción");
  await expect(nueva.locator('td[data-l="Descripción"] .nul')).toHaveText("—");
  expect(await registros(page)).toBe(tras);
  await foto(page, "GU55", "descripcion-vacia");
});

test(titulo("GU56"), async ({ page }) => {
  await empezarComo(page, "actuar");
  await page.goto("/entidades/oficinas");
  await expect(page.getByRole("heading", { level: 1, name: "Oficinas de programa" })).toBeVisible();
  const suplantacion = page.getByLabel("Suplantación activa: actuando como otra persona");
  const firma = "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario";
  await altaPorFormulario(page, "UAT actuar oficina");
  await expect(aviso(page)).toHaveText("Registro «UAT actuar oficina» dado de alta.");
  await expect(fila(page, "UAT actuar oficina")).toBeVisible();
  await expect(suplantacion).toContainText(firma);
  await foto(page, "GU56", "alta-actuando-como");
  const dlg = await editarFila(page, "UAT actuar oficina");
  await dlg.getByLabel("Nombre").fill("UAT actuar oficina editada");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(aviso(page)).toHaveText("Registro «UAT actuar oficina editada» guardado.");
  await expect(fila(page, "UAT actuar oficina editada")).toBeVisible();
  await expect(suplantacion).toContainText(firma);
  await foto(page, "GU56", "edicion-actuando-como");
  await eliminarFila(page, "UAT actuar oficina editada");
  await expect(aviso(page)).toHaveText("Registro «UAT actuar oficina editada» eliminado.");
  await expect(page.getByRole("rowheader", { name: "UAT actuar oficina editada" })).toHaveCount(0);
  await expect(suplantacion).toContainText(firma);
  await foto(page, "GU56", "baja-actuando-como");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

// ---- Elegir una fila que el expediente ya tiene (L14, GU57) ----

test(titulo("GU57"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99636, "entidades");
  for (const b of BLOQUES) {
    await expect(grupo(page, b.bloque).locator(".fi-n")).toHaveText("1");
    await expect(grupo(page, b.bloque).locator(".fe-lista")).toContainText(b.fila);
  }
  // Ninguna petición de escritura sobre el expediente mientras se eligen filas ya enlazadas.
  const escrituras: string[] = [];
  page.on("request", (peticion) => {
    if (peticion.method() !== "GET" && peticion.url().includes("/api/expedientes/99636")) {
      escrituras.push(`${peticion.method()} ${peticion.url()}`);
    }
  });
  const ya = [
    { ...BLOQUES[0], texto: "PECAL ya estaba añadida." },
    { ...BLOQUES[1], texto: "CPV ya estaba añadido." },
    { ...BLOQUES[2], texto: "Lugar de ejecución ya estaba añadido." },
    { ...BLOQUES[3], texto: "Comercial ya estaba añadido." },
    { ...BLOQUES[4], texto: "RAC ya estaba añadido." },
  ];
  for (const b of ya) {
    const g = grupo(page, b.bloque);
    await elegirConRaton(g, b.etiqueta, /^UAT sel uno/);
    await expect(avisoFicha(page, b.texto)).toBeVisible();
    await expect(avisoFicha(page, b.aviso)).toHaveCount(0);
    await expect(g.locator(".fi-n")).toHaveText("1");
    await expect(g.locator(".fe-lista")).toContainText(b.fila);
    await expect(comboDe(g, b.etiqueta)).toHaveValue("");
    await expect(g.getByRole("option")).toHaveCount(0);
  }
  expect(escrituras).toEqual([]);
  await foto(page, "GU57", "rac-ya-estaba-anadido", { alto: 1300 });
  // Con el teclado (Intro) ocurre lo mismo que con el ratón.
  const pecal = grupo(page, "PECAL");
  await comboDe(pecal, "Añadir PECAL").fill("UAT sel uno");
  await comboDe(pecal, "Añadir PECAL").press("Enter");
  await expect(avisoFicha(page, "PECAL ya estaba añadida.")).toBeVisible();
  await expect(pecal.locator(".fi-n")).toHaveText("1");
  expect(escrituras).toEqual([]);
  // Otra fila del mismo combo sí se añade.
  await elegirConRaton(pecal, "Añadir PECAL", /^UAT sel dos/);
  await expect(avisoFicha(page, "PECAL añadida.")).toBeVisible();
  await expect(pecal.locator(".fi-n")).toHaveText("2");
  expect(escrituras).toHaveLength(1);
  await foto(page, "GU57", "otra-fila-si-se-anade", { alto: 1300 });
  await page.reload();
  await expect(grupo(page, "PECAL").locator(".fi-n")).toHaveText("2");
  for (const b of BLOQUES.slice(1)) {
    await expect(grupo(page, b.bloque).locator(".fi-n")).toHaveText("1");
  }
  await foto(page, "GU57", "tras-recargar", { alto: 1300 });
});

// ---- Búsqueda por nombre en los nueve catálogos (GU58-GU66) ----

/** Comprueba el filtro «Buscar por nombre» de un catálogo: coincidencia, sin coincidencias y «Limpiar». */
async function probarBusquedaCatalogo(
  page: Page,
  idCaso: string,
  clave: keyof typeof CLAVE_DE_TITULO,
) {
  await iniciarSesion(page, "tramitadora");
  await abrir(page, clave);
  const antes = await registros(page);
  expect(antes).toBeGreaterThan(2);
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  await expect(fila(page, "UAT cat sin cambios")).toBeVisible();

  const campo = page.getByLabel("Buscar por nombre");
  const botonBuscar = page.getByRole("button", { name: "Buscar", exact: true });
  const botonLimpiar = page.getByRole("button", { name: "Limpiar", exact: true });
  await expect(botonLimpiar).toBeDisabled();

  await campo.fill("cat otro");
  await botonBuscar.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("cat otro");
  await expect(page.locator(".ph-sub")).toContainText(/^1 registro\b/);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  await expect(fila(page, "UAT cat sin cambios")).toHaveCount(0);
  await expect(botonLimpiar).toBeEnabled();
  await foto(page, idCaso, "filtrado-por-nombre");

  await campo.fill("zzz-sin-coincidencia-uat");
  await campo.press("Enter");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("q"))
    .toBe("zzz-sin-coincidencia-uat");
  await expect(page.locator(".ph-sub")).toContainText(/^0 registros\b/);
  await expect(page.locator("tbody")).toContainText(
    "Ningún registro contiene «zzz-sin-coincidencia-uat».",
  );
  await foto(page, idCaso, "sin-coincidencias");

  await botonLimpiar.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
  await expect(campo).toHaveValue("");
  await expect(botonLimpiar).toBeDisabled();
  await expect.poll(async () => await registros(page)).toBe(antes);
  await expect(fila(page, "UAT cat otro")).toBeVisible();
  await expect(fila(page, "UAT cat sin cambios")).toBeVisible();
}

const BUSQUEDAS_CATALOGO: readonly {
  id: string;
  clave: keyof typeof CLAVE_DE_TITULO;
  /** La función del catálogo que prueba (`paridad.json`). */
  funcion: string;
}[] = [
  { id: "GU58", clave: "comerciales", funcion: "[EXP-132/buscar-y-consultar]" },
  { id: "GU59", clave: "cpv", funcion: "[EXP-135/buscar-y-consultar]" },
  { id: "GU60", clave: "ejercitos", funcion: "[EXP-138/buscar-y-consultar]" },
  { id: "GU61", clave: "lugares", funcion: "[EXP-144/buscar-y-consultar]" },
  { id: "GU62", clave: "oficinas", funcion: "[EXP-147/buscar-y-consultar]" },
  { id: "GU63", clave: "organos", funcion: "[EXP-150/buscar-y-consultar]" },
  { id: "GU64", clave: "pecal", funcion: "[EXP-153/buscar-y-consultar]" },
  { id: "GU65", clave: "racs", funcion: "[EXP-156/buscar-y-consultar]" },
  { id: "GU66", clave: "grados", funcion: "[EXP-159/buscar-y-consultar]" },
];

for (const { id, clave, funcion } of BUSQUEDAS_CATALOGO) {
  test(`${titulo(id)} ${funcion}`, async ({ page }) => {
    await probarBusquedaCatalogo(page, id, clave);
  });
}
