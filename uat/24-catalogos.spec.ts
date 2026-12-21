import type { Locator, Page } from "@playwright/test";
import { expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la edición de catálogos (docs/uat/casos-catalogos.json, casos GU*). Datos de
 * docs/uat/preparacion-catalogos.sql: seis filas «UAT cat …» por catálogo y tres expedientes «UAT catálogos»
 * (ids 99601-99603). La preparación se aplica aquí y no en global-setup: esos expedientes cambiarían los totales
 * de las demás partes. Cada caso usa sus propias filas (no dependen del orden) y deja al final de cada captura lo
 * que el caso afirma: el mensaje con la ventana abierta y la lista tras cancelar.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-catalogos.sql"));

const CLAVE_DE_TITULO: Record<string, string> = {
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

test(titulo("GU01"), async ({ page }) => {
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

test(titulo("GU02"), async ({ page }) => {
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

test(titulo("GU09"), async ({ page }) => {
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
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Prueba UAT de los catálogos");
  await dlg.getByRole("button", { name: "Empezar a ver como Carla" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  if (modo === "actuar") {
    await page.getByRole("button", { name: "Actuar como Carla" }).click();
    const d2 = page.getByRole("dialog");
    await d2.getByLabel("Motivo para actuar").fill("Alta UAT de un CPV");
    await d2.getByRole("button", { name: "Empezar a actuar como Carla" }).click();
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
  expect(await intento.text()).toContain("Solo lectura: estás viendo como otra persona");
});

test(titulo("GU19"), async ({ page }) => {
  await empezarComo(page, "actuar");
  await page.goto("/entidades/cpv");
  await expect(page.getByRole("heading", { level: 1, name: "CPV" })).toBeVisible();
  await altaPorFormulario(page, "UAT actuar como CPV", "Alta hecha actuando como Carla");
  await expect(aviso(page)).toHaveText("Registro «UAT actuar como CPV» dado de alta.");
  await expect(fila(page, "UAT actuar como CPV")).toBeVisible();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toContainText(
    "Actuando como Persona Prueba06 · cada acción queda firmada con tu usuario",
  );
  await foto(page, "GU19", "alta-actuando-como");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});
