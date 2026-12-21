import type { Locator, Page } from "@playwright/test";
import { expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la edición de catálogos (docs/uat/casos-catalogos.json, casos GU*). Datos de
 * docs/uat/preparacion-catalogos.sql: seis filas «UAT cat …» por catálogo (siete en Comerciales, Lugares, PECAL y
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

/** Una fila del fixture se deja como estaba por la API: los casos siguientes parten de los mismos datos. */
async function devolver(page: Page, clave: string, id: number, cuerpo: object) {
  const res = await page.request.put(`/api/entidades/${clave}/${id}`, { data: cuerpo });
  expect(res.status(), await res.text()).toBe(200);
}

// ---- Comerciales, Lugares de ejecución, PECAL y RAC (T5-T7) ----

test(titulo("GU20"), async ({ page }) => {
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

test(titulo("GU23"), async ({ page }) => {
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

test(titulo("GU29"), async ({ page }) => {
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
  expect(await intento.text()).toContain("Solo lectura: estás viendo como otra persona");
});
