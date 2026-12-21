import type { Locator, Page } from "@playwright/test";
import { expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * UAT de la edición de empresas (docs/uat/casos-empresas.json, casos MU*). Datos de docs/uat/preparacion-empresas.sql:
 * veintidós empresas «UAT emp …» (ids 99700001-99700022) y nueve expedientes (99701-99709). La preparación se aplica aquí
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

test(titulo("MU01"), async ({ page }) => {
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

test(titulo("MU08"), async ({ page }) => {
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

test(titulo("MU12"), async ({ page }) => {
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

test(titulo("MU18"), async ({ page }) => {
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
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Prueba UAT de las empresas");
  await dlg.getByRole("button", { name: "Empezar a ver como Carla" }).click();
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
  expect(await intento.text()).toContain("Solo lectura: estás viendo como otra persona");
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
