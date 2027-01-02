import type { Browser, Locator, Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la edición de empresas (uat/datos/casos-empresas.json, casos MU*). Datos de uat/datos/preparacion-empresas.sql:
 * veintidós empresas «UAT emp …» (ids 99700001-99700022) y nueve expedientes (99701-99709), y, para «Ver detalle» y
 * «Nuevo suministrador» de la ficha (MU23-MU31), seis empresas «UAT emp ficha …» (99700023-99700028) y siete expedientes
 * (99720-99726). La preparación se aplica aquí
 * y no en global-setup: esos expedientes cambiarían los totales de las demás partes. Cada caso usa sus propias filas
 * (no dependen del orden) y deja al final de cada captura lo que el caso afirma: el mensaje con la ventana abierta y la
 * lista tras cancelar.
 */

test.beforeAll(() => aplicarPreparacion("preparacion-empresas.sql"));

const MENSAJE_EN_USO = (donde: string) =>
  `Esta empresa está en uso y no se puede eliminar: se usa ${donde}.`;

async function abrir(page: Page) {
  await page.goto("/entidades/empresas");
  await expect(page.getByRole("heading", { level: 1, name: "Empresas" })).toBeVisible();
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

const aviso = (page: Page) => page.locator("p.hint");
const dialogo = (page: Page) => page.getByRole("dialog");
const nuevo = (page: Page) => page.getByRole("button", { name: "Nuevo", exact: true });
const error = (dlg: Locator) => dlg.getByRole("alert");
const registrar = (dlg: Locator) => dlg.getByRole("button", { name: "Registrar", exact: true });
const cancelar = (dlg: Locator) => dlg.getByRole("button", { name: "Cancelar" });

type Campos = {
  nombre?: string;
  cif?: string;
  nemotecnico?: string;
  direccion?: string;
  cp?: string;
  ciudad?: string;
  hps?: "Sí" | "No";
};

async function rellenar(dlg: Locator, c: Campos) {
  if (c.nombre !== undefined) await dlg.getByLabel("Nombre").fill(c.nombre);
  if (c.cif !== undefined) await dlg.getByLabel("CIF").fill(c.cif);
  if (c.nemotecnico !== undefined) await dlg.getByLabel("Nemotécnico").fill(c.nemotecnico);
  if (c.direccion !== undefined) await dlg.getByLabel("Dirección").fill(c.direccion);
  if (c.cp !== undefined) await dlg.getByLabel("Código postal").fill(c.cp);
  if (c.ciudad !== undefined) await dlg.getByLabel("Ciudad").fill(c.ciudad);
  if (c.hps !== undefined) await dlg.getByLabel("Tramitadora de HPS").selectOption(c.hps);
}

async function alta(page: Page, campos: Campos) {
  await nuevo(page).click();
  const dlg = dialogo(page);
  await rellenar(dlg, campos);
  await registrar(dlg).click();
  return dlg;
}

async function editar(page: Page, nombre: string) {
  await fila(page, nombre)
    .getByRole("button", { name: `Editar ${nombre}`, exact: true })
    .click();
  return dialogo(page);
}

/** Pulsa «Eliminar» en la fila y confirma. */
async function eliminar(page: Page, nombre: string) {
  await fila(page, nombre)
    .getByRole("button", { name: `Eliminar ${nombre}`, exact: true })
    .click();
  const dlg = dialogo(page);
  await dlg.getByRole("button", { name: "Eliminar", exact: true }).click();
  return dlg;
}

async function buscar(page: Page, texto: string) {
  await page.getByLabel("Buscar por nombre o CIF").fill(texto);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
}

/** Los campos de la ventana de edición, tal como se ven. */
async function valores(dlg: Locator) {
  return {
    nombre: await dlg.getByLabel("Nombre").inputValue(),
    cif: await dlg.getByLabel("CIF").inputValue(),
    nemotecnico: await dlg.getByLabel("Nemotécnico").inputValue(),
    direccion: await dlg.getByLabel("Dirección").inputValue(),
    cp: await dlg.getByLabel("Código postal").inputValue(),
    ciudad: await dlg.getByLabel("Ciudad").inputValue(),
    hps: await dlg.getByLabel("Tramitadora de HPS").inputValue(),
  };
}

/** Una fila del fixture se deja como estaba por la API: los casos siguientes parten de los mismos datos. */
async function devolver(page: Page, id: number, cuerpo: object) {
  const res = await page.request.put(`/api/entidades/empresas/${id}`, { data: cuerpo });
  expect(res.status(), await res.text()).toBe(200);
}

test(`${titulo("MU01")} [EXP-142/alta]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  await foto(page, "MU01", "lista-antes");
  const dlg = await alta(page, {
    nombre: "UAT alta empresa",
    cif: "UATN-UI01",
    nemotecnico: "UATNUI01",
    direccion: "Calle Ficticia 100",
    cp: "28100",
    ciudad: "Madrid",
    hps: "Sí",
  });
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT alta empresa» dado de alta.");
  const nueva = fila(page, "UAT alta empresa");
  await expect(nueva).toBeVisible();
  await expect(nueva).toContainText("UATN-UI01");
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "MU01", "empresa-dada-de-alta");
  const edicion = await editar(page, "UAT alta empresa");
  expect(await valores(edicion)).toEqual({
    nombre: "UAT alta empresa",
    cif: "UATN-UI01",
    nemotecnico: "UATNUI01",
    direccion: "Calle Ficticia 100",
    cp: "28100",
    ciudad: "Madrid",
    hps: "Sí",
  });
  await foto(page, "MU01", "campos-guardados");
  await cancelar(edicion).click();
});

test(titulo("MU02"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await alta(page, { nombre: "UAT alta mínima", cif: "UATN-UI02" });
  await expect(aviso(page)).toHaveText("Registro «UAT alta mínima» dado de alta.");
  await expect(fila(page, "UAT alta mínima")).toContainText("UATN-UI02");
  await foto(page, "MU02", "empresa-minima-en-la-lista");
  const edicion = await editar(page, "UAT alta mínima");
  expect(await valores(edicion)).toEqual({
    nombre: "UAT alta mínima",
    cif: "UATN-UI02",
    nemotecnico: "",
    direccion: "",
    cp: "",
    ciudad: "",
    hps: "No",
  });
  await foto(page, "MU02", "campos-vacios-y-hps-no");
  await cancelar(edicion).click();
});

test(titulo("MU03"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const dlg = await alta(page, { nombre: "   ", cif: "UATN-UI03" });
  await expect(error(dlg)).toContainText("Falta el campo Nombre");
  await foto(page, "MU03", "falta-el-nombre");
  await cancelar(dlg).click();
  expect(await registros(page)).toBe(antes);
  await buscar(page, "UATN-UI03");
  await expect(
    page.getByRole("cell", { name: "Ningún registro contiene «UATN-UI03»." }),
  ).toBeVisible();
  await foto(page, "MU03", "no-se-ha-guardado");
});

test(titulo("MU04"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const dlg = await alta(page, { nombre: "UAT sin CIF", cif: "  " });
  await expect(error(dlg)).toContainText("Falta el campo CIF");
  await foto(page, "MU04", "falta-el-cif");
  await cancelar(dlg).click();
  expect(await registros(page)).toBe(antes);
  await expect(page.getByRole("rowheader", { name: "UAT sin CIF" })).toHaveCount(0);
  await foto(page, "MU04", "lista-sin-cambios");
});

test(titulo("MU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await expect(fila(page, "UAT emp otra")).toContainText("UATE-0003");
  const antes = await registros(page);
  await foto(page, "MU05", "empresa-con-ese-cif");
  const dlg = await alta(page, { nombre: "UAT CIF repetido", cif: "uate-0003" });
  await expect(error(dlg)).toContainText("Ese CIF de Suministrador ya está registrado");
  await foto(page, "MU05", "cif-repetido-rechazado");
  await cancelar(dlg).click();
  expect(await registros(page)).toBe(antes);
  await expect(page.getByRole("rowheader", { name: "UAT CIF repetido" })).toHaveCount(0);
  await foto(page, "MU05", "lista-sin-cambios");
});

test(titulo("MU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const dlg = await alta(page, {
    nombre: "UAT nemotécnico repetido",
    cif: "UATN-UI06",
    nemotecnico: "uate03",
  });
  await expect(error(dlg)).toContainText("Ese Nemotécnico de Suministrador ya está registrado");
  await foto(page, "MU06", "nemotecnico-repetido-rechazado");
  await cancelar(dlg).click();
  expect(await registros(page)).toBe(antes);
  await buscar(page, "UATN-UI06");
  await expect(
    page.getByRole("cell", { name: "Ningún registro contiene «UATN-UI06»." }),
  ).toBeVisible();
  await foto(page, "MU06", "no-se-ha-guardado");
});

test(titulo("MU07"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await buscar(page, "uat emp sin nemot");
  await expect(page.locator(".ph-sub")).toHaveText("2 registros");
  await expect(fila(page, "UAT emp sin nemotécnico A")).toBeVisible();
  await expect(fila(page, "UAT emp sin nemotécnico B")).toBeVisible();
  await foto(page, "MU07", "dos-sin-nemotecnico");
  await page.getByRole("button", { name: "Limpiar", exact: true }).click();
  await expect(page.locator(".ph-sub")).toContainText(/\d+ registros?/);
  await alta(page, { nombre: "UAT emp sin nemotécnico C", cif: "UATN-UI07" });
  await expect(aviso(page)).toHaveText("Registro «UAT emp sin nemotécnico C» dado de alta.");
  await buscar(page, "uat emp sin nemot");
  await expect(page.locator(".ph-sub")).toHaveText("3 registros");
  await foto(page, "MU07", "las-tres-conviven");
});

test(`${titulo("MU08")} [EXP-203/editar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await expect(fila(page, "UAT emp libre editar")).toContainText("UATE-0001");
  await expect(fila(page, "UAT emp libre editar")).toContainText("Descripción interna");
  await foto(page, "MU08", "antes");
  const dlg = await editar(page, "UAT emp libre editar");
  await rellenar(dlg, { nombre: "UAT emp editada", direccion: "Otra calle 5", ciudad: "Sevilla" });
  await registrar(dlg).click();
  await expect(aviso(page)).toHaveText("Registro «UAT emp editada» guardado.");
  const editada = fila(page, "UAT emp editada");
  await expect(editada).toContainText("UATE-0001");
  await expect(editada).toContainText("Descripción interna");
  await expect(page.getByRole("rowheader", { name: "UAT emp libre editar" })).toHaveCount(0);
  await foto(page, "MU08", "despues-con-la-descripcion-intacta");
  const reabierta = await editar(page, "UAT emp editada");
  expect(await valores(reabierta)).toMatchObject({
    nombre: "UAT emp editada",
    direccion: "Otra calle 5",
    ciudad: "Sevilla",
    nemotecnico: "UATE01",
  });
  await foto(page, "MU08", "campos-guardados");
  await cancelar(reabierta).click();
  await devolver(page, 99700001, {
    nombre: "UAT emp libre editar",
    cif: "UATE-0001",
    nemotecnico: "UATE01",
    direccion: "Calle Ficticia 1",
    cp: "28001",
    ciudad: "Madrid",
    tramitadoraHps: "No",
  });
});

test(titulo("MU09"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await expect(fila(page, "UAT emp sin cambios")).toContainText("Sin tocar");
  const dlg = await editar(page, "UAT emp sin cambios");
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("No hay cambios que guardar");
  await foto(page, "MU09", "sin-cambios");
  await cancelar(dlg).click();
  await expect(fila(page, "UAT emp sin cambios")).toContainText("UATE-0016");
  await expect(fila(page, "UAT emp sin cambios")).toContainText("Sin tocar");
  await foto(page, "MU09", "fila-igual");
});

test(titulo("MU10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const dlg = await editar(page, "UAT emp libre editar");
  await rellenar(dlg, { cif: "uate-0003" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Ese CIF de Suministrador ya está registrado");
  await foto(page, "MU10", "cif-repetido-rechazado");
  await cancelar(dlg).click();
  await expect(fila(page, "UAT emp libre editar")).toContainText("UATE-0001");
  await expect(fila(page, "UAT emp otra")).toContainText("UATE-0003");
  await foto(page, "MU10", "filas-sin-cambios");
});

test(titulo("MU11"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const dlg = await editar(page, "UAT emp libre editar");
  await rellenar(dlg, { nemotecnico: "UATE03" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Ese Nemotécnico de Suministrador ya está registrado");
  await foto(page, "MU11", "nemotecnico-repetido-rechazado");
  await cancelar(dlg).click();
  const reabierta = await editar(page, "UAT emp libre editar");
  expect((await valores(reabierta)).nemotecnico).toBe("UATE01");
  await foto(page, "MU11", "el-nemotecnico-sigue-igual");
  await cancelar(reabierta).click();
});

test(`${titulo("MU12")} [EXP-143/eliminar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  await fila(page, "UAT emp libre borrar")
    .getByRole("button", { name: "Eliminar UAT emp libre borrar", exact: true })
    .click();
  const dlg = dialogo(page);
  await expect(dlg).toContainText("¿Eliminar empresa?");
  await expect(dlg).toContainText("Se eliminará «UAT emp libre borrar» del catálogo.");
  await foto(page, "MU12", "confirmacion");
  await cancelar(dlg).click();
  await expect(fila(page, "UAT emp libre borrar")).toBeVisible();
  expect(await registros(page)).toBe(antes);
  await foto(page, "MU12", "cancelado-la-fila-sigue");
  await eliminar(page, "UAT emp libre borrar");
  await expect(aviso(page)).toHaveText("Registro «UAT emp libre borrar» eliminado.");
  await expect(page.getByRole("rowheader", { name: "UAT emp libre borrar" })).toHaveCount(0);
  expect(await registros(page)).toBe(antes - 1);
  await foto(page, "MU12", "eliminada");
});

/** La baja de `nombre` se rechaza con `mensaje`, y al cancelar la fila y el contador siguen igual. */
async function bajaRechazada(page: Page, id: string, nombre: string, mensaje: string) {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const dlg = await eliminar(page, nombre);
  await expect(error(dlg)).toHaveText(mensaje);
  await foto(page, id, "baja-rechazada");
  await cancelar(dlg).click();
  await expect(fila(page, nombre)).toBeVisible();
  expect(await registros(page)).toBe(antes);
  await foto(page, id, "la-fila-sigue");
}

test(titulo("MU13"), async ({ page }) => {
  await bajaRechazada(
    page,
    "MU13",
    "UAT emp en expedientes",
    MENSAJE_EN_USO("en Expedientes (3 filas)"),
  );
});

test(titulo("MU14"), async ({ page }) => {
  await bajaRechazada(page, "MU14", "UAT emp HPS usuario", MENSAJE_EN_USO("en HPS (1 fila)"));
});

test(titulo("MU15"), async ({ page }) => {
  await bajaRechazada(
    page,
    "MU15",
    "UAT emp Solicitudes usuario",
    MENSAJE_EN_USO("en Solicitudes HPS (1 fila)"),
  );
});

test(titulo("MU16"), async ({ page }) => {
  await bajaRechazada(
    page,
    "MU16",
    "UAT emp Riesgos",
    MENSAJE_EN_USO("en Gestión de Riesgos (1 fila)"),
  );
});

test(titulo("MU17"), async ({ page }) => {
  await bajaRechazada(
    page,
    "MU17",
    "UAT emp en varias",
    MENSAJE_EN_USO(
      "en Expedientes (2 filas), en HPS (3 filas), en Solicitudes HPS (2 filas) y en Gestión de Riesgos (1 fila)",
    ),
  );
});

test(titulo("MU22"), async ({ page }) => {
  await bajaRechazada(
    page,
    "MU22",
    "UAT emp en jurídica",
    MENSAJE_EN_USO("en Expedientes (1 fila)"),
  );
});

test(`${titulo("MU18")} [EXP-141/buscar-y-consultar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  await buscar(page, "uate-0016");
  await expect(page.locator(".ph-sub")).toHaveText("1 registro");
  await expect(fila(page, "UAT emp sin cambios")).toContainText("UATE-0016");
  await foto(page, "MU18", "por-cif");
  await buscar(page, "UAT EMP HPS");
  await expect(page.locator(".ph-sub")).toHaveText("7 registros");
  await expect(fila(page, "UAT emp HPS usuario")).toBeVisible();
  await expect(fila(page, "UAT emp HPS subcontrata tramitadora")).toBeVisible();
  await foto(page, "MU18", "por-nombre", { alto: 900 });
});

test(titulo("MU19"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await page.goto("/entidades/empresas");
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar)/ })).toHaveCount(0);
  await foto(page, "MU19", "sin-acceso");
  const intento = await page.request.post("/api/entidades/empresas", {
    data: { nombre: "UAT técnico no puede", cif: "UATN-UI19" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades.",
  );
});

test(titulo("MU20"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Prueba UAT de las empresas");
  await dlg.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await page.goto("/entidades/empresas");
  await expect(page.getByRole("heading", { level: 1, name: "Empresas" })).toBeVisible();
  await expect(page.locator(".ph-sub")).toContainText("Solo lectura");
  await expect(fila(page, "UAT emp otra")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Editar|Eliminar) / })).toHaveCount(0);
  await foto(page, "MU20", "ver-como-solo-lectura");
  const intento = await page.request.post("/api/entidades/empresas", {
    data: { nombre: "UAT ver como no puede", cif: "UATN-UI20" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
});

test(titulo("MU21"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const largo = "a".repeat(256);
  const dlg = await alta(page, { nombre: largo, cif: "UATN-UI21" });
  await expect(error(dlg)).toContainText("El nombre no puede tener más de 255 caracteres.");
  expect(await registros(page)).toBe(antes);
  await foto(page, "MU21", "256-rechazado");
  await dlg.getByLabel("Nombre").fill(largo.slice(1));
  await registrar(dlg).click();
  await expect(dlg).toHaveCount(0);
  await expect(fila(page, largo.slice(1))).toBeVisible();
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "MU21", "255-guardado");
});

// ---- «Ver detalle» y «Nuevo suministrador» de la pestaña Suministradores de la ficha (T10, EXP-112 y EXP-113) ----
// Expedientes 99720-99726 de uat/datos/preparacion-empresas.sql.

const tarjeta = (page: Page, nombre: string) =>
  page.locator(".fi-nodo", { hasText: nombre }).first();
const btnDetalle = (page: Page) => page.getByRole("button", { name: "Ver detalle" });
const btnNuevoSuministrador = (page: Page) =>
  page.getByRole("button", { name: "Nuevo suministrador" });
const franja = (page: Page) => page.locator(".fs-live");
const buscador = (page: Page) => page.getByLabel("Buscar empresa por nombre, CIF o nemotécnico");
const listaBuscador = (page: Page) => page.getByRole("list", { name: "Empresas encontradas" });
const organo = (page: Page) => page.locator('[data-destino="raiz"]');
const cuenta = (page: Page) => page.locator(".fs-pane-title .badge");

/** Selecciona una tarjeta del árbol y abre «Ver detalle». */
async function verDetalle(page: Page, nombre: string) {
  await tarjeta(page, nombre).click();
  await btnDetalle(page).click();
  const dlg = dialogo(page);
  await expect(dlg).toBeVisible();
  return dlg;
}

async function otraSesion(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: process.env.UAT_BASE_URL });
  return await contexto.newPage();
}

async function empezarVerComo(page: Page) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Prueba UAT de las empresas");
  await dlg.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

/** Lo que el servidor guarda de una empresa, tal como lo ve «Ver detalle» (lo lee cualquier perfil). */
async function empresaPorApi(page: Page, id: number) {
  const res = await page.request.get(`/api/suministradores/${id}`);
  expect(res.status(), await res.text()).toBe(200);
  return await res.json();
}

const FICHA_DETALLE = {
  nombre: "UAT emp ficha detalle",
  cif: "UATE-0023",
  nemotecnico: "UATE23",
  direccion: "Calle Ficticia 23",
  cp: "45001",
  ciudad: "Toledo",
  hps: "Sí",
};

test(`${titulo("MU23")} [EXP-112/ver-detalle]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99720, "suministradores");
  await expect(cuenta(page)).toHaveText("2 empresas");
  await expect(tarjeta(page, "UAT emp ficha detalle")).toBeVisible();
  await foto(page, "MU23", "arbol-con-dos-empresas");
  const antes = await empresaPorApi(page, 99700023);
  const dlg = await verDetalle(page, "UAT emp ficha detalle");
  await expect(dlg.getByRole("heading", { name: "Edición de empresa" })).toBeVisible();
  expect(await valores(dlg)).toEqual(FICHA_DETALLE);
  await expect(registrar(dlg)).toBeVisible();
  await expect(cancelar(dlg)).toBeVisible();
  await expect(dlg.getByLabel("Nombre")).toBeEditable();
  await foto(page, "MU23", "detalle-con-todos-los-campos");
  await cancelar(dlg).click();
  await expect(dlg).toHaveCount(0);
  await expect(tarjeta(page, "UAT emp ficha detalle")).toBeVisible();
  expect(await empresaPorApi(page, 99700023)).toEqual(antes);
  await foto(page, "MU23", "tras-cancelar");
});

test(titulo("MU24"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99721, "suministradores");
  await expect(tarjeta(page, "UAT emp ficha guardar")).toBeVisible();
  const dlg = await verDetalle(page, "UAT emp ficha guardar");
  await rellenar(dlg, { nombre: "UAT emp ficha guardada", ciudad: "Cádiz", hps: "Sí" });
  await foto(page, "MU24", "cambios-escritos");
  await registrar(dlg).click();
  await expect(dlg).toHaveCount(0);
  await expect(franja(page)).toContainText("Empresa «UAT emp ficha guardada» guardada.");
  await expect(tarjeta(page, "UATE24")).toContainText("UAT emp ficha guardada");
  await expect(page.getByText("UAT emp ficha guardar", { exact: true })).toHaveCount(0);
  await foto(page, "MU24", "guardada-en-el-arbol");
  const reabierta = await verDetalle(page, "UAT emp ficha guardada");
  expect(await valores(reabierta)).toEqual({
    nombre: "UAT emp ficha guardada",
    cif: "UATE-0024",
    nemotecnico: "UATE24",
    direccion: "Calle Ficticia 24",
    cp: "28024",
    ciudad: "Cádiz",
    hps: "Sí",
  });
  await foto(page, "MU24", "reabierta-con-lo-guardado");
  await cancelar(reabierta).click();
  // La misma empresa en el Gestor de entidades: es la misma fila.
  await page.goto("/entidades/empresas");
  await buscar(page, "UATE-0024");
  await expect(fila(page, "UAT emp ficha guardada")).toContainText("UATE-0024");
  await foto(page, "MU24", "misma-fila-en-entidades");
  await devolver(page, 99700024, {
    nombre: "UAT emp ficha guardar",
    cif: "UATE-0024",
    nemotecnico: "UATE24",
    direccion: "Calle Ficticia 24",
    cp: "28024",
    ciudad: "Madrid",
    tramitadoraHps: "No",
  });
});

test(titulo("MU25"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 99720, "suministradores");
  await expect(cuenta(page)).toHaveText("2 empresas");
  await expect(btnDetalle(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: /^(Mover|Quitar)/ })).toHaveCount(0);
  const antes = await empresaPorApi(page, 99700023);
  const dlg = await verDetalle(page, "UAT emp ficha detalle");
  await expect(dlg.getByRole("heading", { name: "Detalle de la empresa" })).toBeVisible();
  expect(await valores(dlg)).toEqual(FICHA_DETALLE);
  for (const campo of ["Nombre", "CIF", "Nemotécnico", "Dirección", "Código postal", "Ciudad"]) {
    await expect(dlg.getByLabel(campo), campo).not.toBeEditable();
  }
  await expect(dlg.getByLabel("Tramitadora de HPS")).toBeDisabled();
  await expect(registrar(dlg)).toHaveCount(0);
  await expect(dlg.locator(".dfoot").getByRole("button", { name: "Cerrar" })).toBeVisible();
  await foto(page, "MU25", "tecnico-detalle-solo-lectura");
  await dlg.locator(".dfoot").getByRole("button", { name: "Cerrar" }).click();
  await expect(dlg).toHaveCount(0);
  // El servidor también lo impide, y el Gestor de entidades sigue sin dejar entrar al técnico (S5).
  const intento = await page.request.put("/api/entidades/empresas/99700023", {
    data: { nombre: "UAT técnico no puede", cif: "UATE-0023" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades.",
  );
  const gestor = await page.request.get("/api/entidades/empresas");
  expect(gestor.status()).toBe(403);
  expect(await gestor.text()).toContain(
    "Solo las personas tramitadoras pueden consultar las entidades.",
  );
  expect(await empresaPorApi(page, 99700023)).toEqual(antes);
});

test(titulo("MU26"), async ({ page }) => {
  await empezarVerComo(page);
  await abrirFicha(page, 99720, "suministradores");
  await expect(page.getByText("Solo lectura en «Ver como».")).toBeVisible();
  const antes = await empresaPorApi(page, 99700023);
  const dlg = await verDetalle(page, "UAT emp ficha detalle");
  await expect(dlg.getByRole("heading", { name: "Detalle de la empresa" })).toBeVisible();
  expect(await valores(dlg)).toEqual(FICHA_DETALLE);
  await expect(dlg.getByLabel("Nombre")).not.toBeEditable();
  await expect(registrar(dlg)).toHaveCount(0);
  await foto(page, "MU26", "ver-como-detalle-solo-lectura");
  await dlg.locator(".dfoot").getByRole("button", { name: "Cerrar" }).click();
  const intento = await page.request.put("/api/entidades/empresas/99700023", {
    data: { nombre: "UAT ver como no puede", cif: "UATE-0023" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain("Solo lectura: está viendo como otra persona");
  expect(await empresaPorApi(page, 99700023)).toEqual(antes);
});

test(titulo("MU27"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99724, "suministradores");
  const antes = await empresaPorApi(page, 99700026);
  const dlg = await verDetalle(page, "UAT emp ficha rechazo");
  // Sin cambios.
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("No hay cambios que guardar");
  await foto(page, "MU27", "sin-cambios");
  // CIF de otra empresa.
  await rellenar(dlg, { cif: "UATE-0003" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Ese CIF de Suministrador ya está registrado");
  await foto(page, "MU27", "cif-repetido");
  // Nombre vacío.
  await rellenar(dlg, { cif: "UATE-0026", nombre: "   " });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Falta el campo Nombre");
  await expect(dlg).toBeVisible();
  await foto(page, "MU27", "falta-el-nombre");
  await cancelar(dlg).click();
  await expect(dlg).toHaveCount(0);
  await expect(franja(page)).not.toContainText("guardada");
  await expect(tarjeta(page, "UAT emp ficha rechazo")).toBeVisible();
  expect(await empresaPorApi(page, 99700026)).toEqual(antes);
  await foto(page, "MU27", "sin-cambios-en-la-empresa");
});

test(titulo("MU28"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99720, "suministradores");
  // Sin selección: deshabilitado.
  await expect(btnDetalle(page)).toBeDisabled();
  await foto(page, "MU28", "sin-seleccion");
  // El Órgano de contratación (la raíz del árbol) no tiene empresa: sigue deshabilitado.
  await organo(page).click();
  await expect(organo(page)).toHaveAttribute("aria-pressed", "true");
  await expect(btnDetalle(page)).toBeDisabled();
  await foto(page, "MU28", "organo-seleccionado");
  // Una empresa raíz (contratista principal) sí.
  await tarjeta(page, "UAT emp ficha raíz").click();
  await expect(btnDetalle(page)).toBeEnabled();
  await btnDetalle(page).click();
  const dlg = dialogo(page);
  expect((await valores(dlg)).nombre).toBe("UAT emp ficha raíz");
  await foto(page, "MU28", "empresa-raiz");
  await cancelar(dlg).click();
  // Volver al Órgano lo deshabilita otra vez.
  await organo(page).click();
  await expect(btnDetalle(page)).toBeDisabled();
});

test(`${titulo("MU29")} [EXP-113/nuevo-suministrador]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99725, "suministradores");
  await expect(cuenta(page)).toHaveText("1 empresa");
  await expect(btnNuevoSuministrador(page)).toBeEnabled();
  await page.getByRole("button", { name: "Nuestras Empresas" }).click();
  await expect(page.getByRole("button", { name: "Nuestras Empresas" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await foto(page, "MU29", "antes-del-alta");
  await btnNuevoSuministrador(page).click();
  const dlg = dialogo(page);
  await expect(dlg.getByRole("heading", { name: "Alta de empresa" })).toBeVisible();
  await rellenar(dlg, {
    nombre: "UAT emp ficha alta",
    cif: "UATN-FD29",
    nemotecnico: "UATNFD29",
    ciudad: "Madrid",
  });
  await registrar(dlg).click();
  await expect(dlg).toHaveCount(0);
  // Como `m_FormAltaSuministrador_Alta`: filtra la lista por el nombre nuevo, desmarca «Nuestras Empresas» y NO la añade al árbol.
  await expect(franja(page)).toContainText(
    "Empresa «UAT emp ficha alta» dada de alta. Aún no está en el expediente: colóquela desde el buscador.",
  );
  await expect(buscador(page)).toHaveValue("UAT emp ficha alta");
  await expect(buscador(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Todas" })).toHaveAttribute("aria-pressed", "true");
  await expect(listaBuscador(page).getByRole("listitem")).toHaveCount(2);
  await expect(listaBuscador(page).getByRole("listitem").nth(0)).toContainText("UATNFD29");
  await expect(listaBuscador(page).getByRole("listitem").nth(1)).toContainText("UATE27");
  await expect(cuenta(page)).toHaveText("1 empresa");
  await expect(page.locator(".fi-nodo")).toHaveCount(1);
  await foto(page, "MU29", "alta-filtra-la-lista-sin-anadir-al-arbol");
  // Se coloca después, como cualquier otra empresa del catálogo.
  await listaBuscador(page)
    .getByRole("listitem")
    .filter({ hasText: "UATNFD29" })
    .getByRole("button", { name: /^Colocar/ })
    .click();
  await page
    .locator('[data-hueco="raiz"]')
    .filter({ hasText: "Colocar aquí como contratista principal" })
    .click();
  await expect(cuenta(page)).toHaveText("2 empresas");
  await expect(franja(page)).toContainText("UATNFD29 añadida como contratista principal.");
  await foto(page, "MU29", "colocada-en-el-arbol");
  // Está en el catálogo con lo escrito.
  const guardada = await page.request.get("/api/entidades/empresas?q=UATN-FD29");
  const { filas } = (await guardada.json()) as { filas: Record<string, string | null>[] };
  expect(filas).toHaveLength(1);
  expect(filas[0]).toMatchObject({
    nombre: "UAT emp ficha alta",
    cif: "UATN-FD29",
    nemotecnico: "UATNFD29",
    ciudad: "Madrid",
    tramitadoraHps: "No",
  });
});

test(titulo("MU30"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 99726, "suministradores");
  await expect(cuenta(page)).toHaveText("1 empresa");
  const empresasAntes = await (
    await page.request.get("/api/suministradores?q=UAT emp ficha")
  ).json();
  await btnNuevoSuministrador(page).click();
  const dlg = dialogo(page);
  // Sin nombre ni CIF.
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Falta el campo Nombre");
  await foto(page, "MU30", "falta-el-nombre");
  // Sin CIF.
  await rellenar(dlg, { nombre: "UAT emp ficha rechazada" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Falta el campo CIF");
  // CIF de otra empresa.
  await rellenar(dlg, { cif: "UATE-0003" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Ese CIF de Suministrador ya está registrado");
  await foto(page, "MU30", "cif-repetido");
  // Nemotécnico de otra empresa.
  await rellenar(dlg, { cif: "UATN-FD30", nemotecnico: "UATE03" });
  await registrar(dlg).click();
  await expect(error(dlg)).toContainText("Ese Nemotécnico de Suministrador ya está registrado");
  await expect(dlg).toBeVisible();
  await foto(page, "MU30", "nemotecnico-repetido");
  await cancelar(dlg).click();
  await expect(dlg).toHaveCount(0);
  // Nada cambia: ni el buscador, ni el árbol, ni el catálogo.
  await expect(buscador(page)).toHaveValue("");
  await expect(cuenta(page)).toHaveText("1 empresa");
  await expect(franja(page)).not.toContainText("dada de alta");
  expect(await (await page.request.get("/api/suministradores?q=UAT emp ficha")).json()).toEqual(
    empresasAntes,
  );
  expect(
    (await (await page.request.get("/api/suministradores?q=UATN-FD30")).json()).empresas,
  ).toEqual([]);
  await foto(page, "MU30", "sin-cambios");
});

test(titulo("MU31"), async ({ page, browser }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 99725, "suministradores");
  await expect(tarjeta(page, "UAT emp ficha alta previa")).toBeVisible();
  await expect(btnNuevoSuministrador(page)).toHaveCount(0);
  await expect(buscador(page)).toHaveCount(0);
  await foto(page, "MU31", "tecnico-sin-nuevo-suministrador");
  const intento = await page.request.post("/api/entidades/empresas", {
    data: { nombre: "UAT técnico no puede", cif: "UATN-FD31" },
  });
  expect(intento.status()).toBe(403);
  expect(await intento.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades.",
  );
  const ver = await otraSesion(browser);
  await empezarVerComo(ver);
  await abrirFicha(ver, 99725, "suministradores");
  await expect(tarjeta(ver, "UAT emp ficha alta previa")).toBeVisible();
  await expect(btnNuevoSuministrador(ver)).toHaveCount(0);
  await expect(buscador(ver)).toHaveCount(0);
  await foto(ver, "MU31", "ver-como-sin-nuevo-suministrador");
  const bloqueado = await ver.request.post("/api/entidades/empresas", {
    data: { nombre: "UAT ver como no puede", cif: "UATN-FD31" },
  });
  expect(bloqueado.status()).toBe(403);
  expect(await bloqueado.text()).toContain("Solo lectura: está viendo como otra persona");
  const consulta = await ver.request.get("/api/suministradores?q=UATN-FD31");
  expect(consulta.status()).toBe(200);
  expect((await consulta.json()).empresas).toEqual([]);
  await ver.getByRole("button", { name: "Salir", exact: true }).click();
});

// ---- Cierre de la fase 3: casos añadidos tras la auditoría de fixtures (MU32-MU35) ----

test(titulo("MU32"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const motivo = page.getByRole("dialog");
  await motivo.getByLabel("Motivo").fill("Prueba UAT de las empresas");
  await motivo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  const actuar = page.getByRole("dialog");
  await actuar.getByLabel("Motivo para actuar").fill("Alta, edición y baja UAT de una empresa");
  await actuar.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
  const suplantacion = page.getByLabel("Suplantación activa: actuando como otra persona");
  await expect(suplantacion).toBeVisible();
  const firma = "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario";
  await abrir(page);
  const antes = await registros(page);
  const dlg = await alta(page, { nombre: "UAT actuar empresa", cif: "UATN-UI32" });
  await expect(dlg).toHaveCount(0);
  await expect(aviso(page)).toHaveText("Registro «UAT actuar empresa» dado de alta.");
  await expect(fila(page, "UAT actuar empresa")).toContainText("UATN-UI32");
  await expect(suplantacion).toContainText(firma);
  await foto(page, "MU32", "alta-actuando-como");
  const edicion = await editar(page, "UAT actuar empresa");
  await rellenar(edicion, { ciudad: "Cádiz" });
  await registrar(edicion).click();
  await expect(aviso(page)).toHaveText("Registro «UAT actuar empresa» guardado.");
  const reabierta = await editar(page, "UAT actuar empresa");
  expect((await valores(reabierta)).ciudad).toBe("Cádiz");
  await foto(page, "MU32", "edicion-actuando-como");
  await cancelar(reabierta).click();
  await eliminar(page, "UAT actuar empresa");
  await expect(aviso(page)).toHaveText("Registro «UAT actuar empresa» eliminado.");
  await expect(page.getByRole("rowheader", { name: "UAT actuar empresa" })).toHaveCount(0);
  expect(await registros(page)).toBe(antes);
  await expect(suplantacion).toContainText(firma);
  await foto(page, "MU32", "baja-actuando-como");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("MU33"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const nombre = "UAT O'Brien; «Hnos»";
  await alta(page, { nombre, cif: "UATN-O'1;2", nemotecnico: "O'N1;" });
  await expect(dialogo(page)).toHaveCount(0);
  await expect(aviso(page)).toHaveText(`Registro «${nombre}» dado de alta.`);
  await expect(fila(page, nombre)).toContainText("UATN-O'1;2");
  expect(await registros(page)).toBe(antes + 1);
  await foto(page, "MU33", "alta-con-apostrofo");
  const reabierta = await editar(page, nombre);
  expect(await valores(reabierta)).toMatchObject({
    nombre,
    cif: "UATN-O'1;2",
    nemotecnico: "O'N1;",
  });
  await cancelar(reabierta).click();
  const dlg = await alta(page, { nombre: "UAT O'Brien otra", cif: "UATN-O'1;2" });
  await expect(error(dlg)).toContainText("Ese CIF de Suministrador ya está registrado");
  await foto(page, "MU33", "cif-repetido-rechazado");
  await cancelar(dlg).click();
  expect(await registros(page)).toBe(antes + 1);
  await expect(page.getByRole("rowheader", { name: "UAT O'Brien otra" })).toHaveCount(0);
  await foto(page, "MU33", "lista-sin-segunda-empresa");
});

test(titulo("MU34"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const total = await registros(page);
  expect(total).toBeGreaterThan(20);
  const busquedas: [string, string][] = [
    ["UAT emp%", "emp-con-porcentaje"],
    ["UAT_emp", "emp-con-guion-bajo"],
    ["%", "solo-porcentaje"],
  ];
  for (const [texto, slug] of busquedas) {
    await buscar(page, texto);
    await expect(page.locator(".ph-sub")).toHaveText("0 registros");
    await expect(page.getByText(`Ningún registro contiene «${texto}».`)).toBeVisible();
    await foto(page, "MU34", `filtro-${slug}`);
  }
  await buscar(page, "");
  await expect(page.locator(".ph-sub")).toHaveText(`${total} registros`);
  await foto(page, "MU34", "filtro-vacio-lista-completa");
});

test(titulo("MU35"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrir(page);
  const antes = await registros(page);
  const nombre = "UAT emp solo en reparto de jurídicas";
  await expect(fila(page, nombre)).toBeVisible();
  await foto(page, "MU35", "antes");
  await eliminar(page, nombre);
  await expect(aviso(page)).toHaveText(`Registro «${nombre}» eliminado.`);
  await expect(page.getByRole("rowheader", { name: nombre })).toHaveCount(0);
  expect(await registros(page)).toBe(antes - 1);
  await foto(page, "MU35", "eliminada");
  await expect(fila(page, "UAT emp en jurídica")).toBeVisible();
});
