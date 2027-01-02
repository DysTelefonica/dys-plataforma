import type { Page } from "@playwright/test";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo, valorCampo } from "./ayudas";
import { altaAmPorApi, altaLotePorApi, aplicarPreparacion, Registro } from "./desarrollo";

/*
 * UAT del alta de expedientes (uat/datos/casos-alta.json, casos AU*). Datos de uat/datos/preparacion-alta.sql:
 * AM 9501 «AM de pruebas de alta» con su lote 01 (9502) y el individual 9503. Cada caso crea lo que
 * necesita (AU09 su propio AM y lote), de modo que se puede ejecutar solo. La preparación se aplica aquí y
 * no en global-setup: sus expedientes cambiarían los totales del buscador (las suites 14 y 15 van después
 * de las demás).
 */

test.beforeAll(() => aplicarPreparacion("preparacion-alta.sql"));

const barra = (page: Page, id: "am" | "lo") => page.locator(`.bq-lc-${id}`).getByRole("toolbar");
const pulsarFila = (page: Page, id: "am" | "lo", expediente: number) =>
  page.locator(`.bq-lc-${id} tbody tr[data-id="${expediente}"]`).click();
const campo = (page: Page, etiqueta: string) => page.getByLabel(etiqueta, { exact: true });
const registrar = (page: Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const errorAlta = (page: Page) => page.locator(".fi-error");

/** Los combos obligatorios de una cabecera nueva. */
async function datosBasicos(page: Page) {
  // La búsqueda también tiene «Ámbito»: rellenarlo antes de que se pinte el alta devuelve a la búsqueda.
  await expect(campo(page, "Aplica estado")).toBeVisible();
  await campo(page, "Ámbito").selectOption({ label: "DEFENSA" });
  await campo(page, "Aplica estado").selectOption({ label: "Sí" });
  await campo(page, "AGEDYS").selectOption({ label: "No" });
}

async function empezarVerComo(page: Page) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT del alta");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

test(`${titulo("AU01")} [EXP-065/alta-de-acuerdo-marco]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.getByRole("link", { name: "Alta AM/Lote/Exp" }).click();
  const tipos = page.getByRole("region", { name: "Tipo de expediente" });
  await expect(tipos.getByRole("button")).toHaveText([
    "Acuerdo Marco",
    "Lote",
    "Expediente individual",
  ]);
  await foto(page, "AU01", "elegir-tipo");
  await tipos.getByRole("button", { name: "Acuerdo Marco" }).click();
  await datosBasicos(page);
  await campo(page, "Código").fill("UAT-AU01");
  await campo(page, "Título").fill("Acuerdo Marco UAT AU01");
  await foto(page, "AU01", "formulario-relleno");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("UAT-AU01");
  await expect(valorCampo(page, "Tipo")).toHaveText("Acuerdo Marco");
  await foto(page, "AU01", "ficha-nueva");
});

test(`${titulo("AU02")} [EXP-066/alta-de-lote]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  // La lista y su barra se pintan al llegar la búsqueda: se espera a esa respuesta y al botón
  // habilitado antes de pulsar, y se comprueba la navegación antes de rellenar.
  const buscada = page.waitForResponse((r) => r.url().includes("/api/busqueda?"));
  await abrirBusqueda(page);
  await buscada;
  const alta = barra(page, "lo").getByRole("button", { name: "Alta", exact: true });
  await expect(alta).toBeEnabled();
  await alta.click();
  await expect(page).toHaveURL(/\/expedientes\/nuevo\?tipo=lote$/);
  await datosBasicos(page);
  await campo(page, "Título").fill("Lote UAT AU02");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(valorCampo(page, "Tipo")).toHaveText("Lote");
  await foto(page, "AU02", "ficha-lote-sin-am");
});

test(`${titulo("AU03")} [EXP-067/alta-de-expediente-individual]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo");
  await page
    .getByRole("region", { name: "Tipo de expediente" })
    .getByRole("button", { name: "Expediente individual" })
    .click();
  await datosBasicos(page);
  await campo(page, "Código").fill("UAT-AU03");
  await campo(page, "Título").fill("Individual UAT AU03");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(valorCampo(page, "Tipo")).toHaveText("Expediente individual");
  await foto(page, "AU03", "ficha-individual");
});

test(titulo("AU04"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=am");
  await datosBasicos(page);
  await campo(page, "Código").fill("UAT-AU04");
  await campo(page, "Título").fill("AM de pruebas de alta");
  await registrar(page);
  await expect(errorAlta(page)).toContainText("El Título ya existe en el Expediente ID: 9501");
  await expect(page).toHaveURL(/\/expedientes\/nuevo\?tipo=am$/);
  await foto(page, "AU04", "titulo-repetido");
});

test(titulo("AU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=am");
  await datosBasicos(page);
  await campo(page, "Título").fill("AM UAT AU05");
  await registrar(page);
  await expect(errorAlta(page)).toContainText(
    "El código de Expediente es obligatorio (salvo para Lotes)",
  );
  await expect(page).toHaveURL(/\/expedientes\/nuevo\?tipo=am$/);
  await foto(page, "AU05", "codigo-obligatorio");
});

test(`${titulo("AU06")} [EXP-068/alta-de-un-lote-de-un-acuerdo-marco] [EXP-177/propuesta-automatica-de-nemotecnico-titulo]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await pulsarFila(page, "am", 9501);
  await barra(page, "am").getByRole("button", { name: "Alta Deriv.", exact: true }).click();
  const tipos = page.getByRole("region", { name: "Tipo de expediente" });
  await expect(tipos.getByRole("button")).toHaveText(["Lote", "Contrato basado"]);
  await tipos.getByRole("button", { name: "Lote" }).click();
  await expect(campo(page, "N.º de lote")).toHaveValue("02");
  await expect(campo(page, "Nemotécnico")).toHaveValue("UATALTA_L02");
  await expect(campo(page, "Título")).toHaveValue("L2 del AM de pruebas de alta");
  await expect(campo(page, "Código")).toHaveValue("");
  await foto(page, "AU06", "propuesta-del-lote");
  await registrar(page);
  await expect(errorAlta(page)).toContainText("El NPedido ya existe en el Expediente ID: 9501");
  await foto(page, "AU06", "pedido-heredado-repetido");
  await campo(page, "N.º de pedido").fill("");
  await campo(page, "Código de proyecto").fill("");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(valorCampo(page, "Tipo")).toHaveText("Lote");
  await foto(page, "AU06", "ficha-lote-derivado");
});

test(`${titulo("AU07")} [EXP-221/alta-de-un-contrato-basado-de-un-lote]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await pulsarFila(page, "am", 9501);
  await pulsarFila(page, "lo", 9502);
  await barra(page, "lo").getByRole("button", { name: "Alta Deriv.", exact: true }).click();
  await expect(page).toHaveURL(/\/expedientes\/nuevo\?tipo=basado&padre=9502$/);
  await expect(campo(page, "N.º de basado")).toHaveValue("01");
  await expect(campo(page, "Nemotécnico")).toHaveValue(/^UATALTA_L01_CB01_.+/);
  await foto(page, "AU07", "propuesta-del-basado");
  await campo(page, "Código").fill("UAT-AU07");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(valorCampo(page, "Tipo")).toHaveText("Contrato Basado de Lote");
  await foto(page, "AU07", "ficha-basado");
});

test(titulo("AU08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await pulsarFila(page, "am", 9503);
  await expect(
    barra(page, "am").getByRole("button", { name: "Alta Deriv.", exact: true }),
  ).toBeDisabled();
  await expect(barra(page, "am").getByRole("button", { name: "Alta", exact: true })).toBeEnabled();
  await foto(page, "AU08", "individual-sin-alta-derivada");
});

test(titulo("AU09"), async ({ page }) => {
  const reg = new Registro("AU09");
  await iniciarSesion(page, "tramitadora");
  // Un AM propio con un lote 05 creado por la API: el caso no depende de lo que dejen otros.
  const am = await altaAmPorApi(page, reg, { titulo: "AM UAT AU09", codexp: "UAT-AU09" });
  await altaLotePorApi(page, reg, am, {
    titulo: "Lote UAT AU09 existente",
    nemotecnico: "UATAU09_05",
    ordinal: "05",
  });
  await page.goto(`/expedientes/nuevo?tipo=lote&padre=${am}`);
  await campo(page, "N.º de lote").selectOption({ label: "05" });
  await campo(page, "Nemotécnico").fill("UATAU09_05B");
  await campo(page, "Título").fill("Lote UAT AU09");
  await registrar(page);
  const creado = page.getByRole("status").filter({ hasText: "Expediente dado de alta." });
  await expect(creado).toContainText("El número ya ha sido usado para el Expediente : UATAU09_05");
  await expect(page.getByRole("link", { name: "Abrir la ficha" })).toBeVisible();
  await foto(page, "AU09", "aviso-numero-usado");
});

test(`${titulo("AU10")} [EXP-210/pecal-adjudicado-con-responsable-de-calidad]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=lote&padre=9501");
  await campo(page, "Título").fill("Lote UAT AU10");
  await campo(page, "N.º de pedido").fill("");
  await campo(page, "Código de proyecto").fill("");
  await page.getByRole("tab", { name: "Fechas", exact: true }).click();
  await campo(page, "Adjudicación").fill("2026-11-01");
  await registrar(page);
  await expect(errorAlta(page)).toContainText(
    "Expediente adjudicado con PECAL requiere un Responsable de Calidad. Cree el expediente sin fecha de adjudicación, asigne el responsable en «Entidades» y registre después la adjudicación.",
  );
  await foto(page, "AU10", "pecal-sin-responsable-calidad");
});

test(titulo("AU11"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  const menu = page.locator(".side");
  await expect(menu.getByRole("link", { name: "Alta AM/Lote/Exp" })).toHaveCount(0);
  await expect(menu).toContainText("Solo personas tramitadoras");
  await abrirBusqueda(page);
  for (const id of ["am", "lo"] as const) {
    await expect(barra(page, id).getByRole("button", { name: /^Alta/ })).toHaveCount(0);
  }
  await foto(page, "AU11", "tecnico-sin-alta");
  await page.goto("/expedientes/nuevo");
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  await foto(page, "AU11", "tecnico-pantalla-de-alta");

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await empezarVerComo(page);
  await expect(page.locator(".side")).toContainText("No disponible en «Ver como»");
  await expect(page.locator(".side").getByRole("link", { name: "Alta AM/Lote/Exp" })).toHaveCount(
    0,
  );
  await foto(page, "AU11", "ver-como-sin-alta");
  await abrirBusqueda(page);
  for (const id of ["am", "lo"] as const) {
    await expect(barra(page, id).getByRole("button", { name: "Alta", exact: true })).toHaveCount(0);
    await expect(
      barra(page, id).getByRole("button", { name: "Alta Deriv.", exact: true }),
    ).toHaveCount(0);
  }
  await foto(page, "AU11", "ver-como-buscador-sin-alta");
});

/*
 * EXP-080: Nº de lote / Nº de basado. Cada caso usa su propio Acuerdo Marco de uat/datos/preparacion-alta.sql
 * (P4): 9511 (lotes 01, 02 y 03; el lote 02 tiene basados 01, 03 y «x»), 9521 (un lote 99), 9531 (sin
 * derivados) y 9541 (un lote cuyo número guardado es «x»).
 */
const creado = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Expediente dado de alta." });
const editarFicha = (page: Page) =>
  page.getByRole("button", { name: "Editar", exact: true }).click();

test(titulo("AU12"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await pulsarFila(page, "am", 9511);
  const lotes = page.locator(".bq-lc-lo tbody tr[data-id]");
  await expect(lotes).toHaveCount(3);
  await expect(lotes.nth(0)).toContainText("L1 del AM UAT ordinales");
  await expect(lotes.nth(0).locator("td").first()).toHaveText("01");
  await expect(lotes.nth(1).locator("td").first()).toHaveText("02");
  await expect(lotes.nth(2).locator("td").first()).toHaveText("03");
  await foto(page, "AU12", "lotes-01-02-03");
  await barra(page, "am").getByRole("button", { name: "Alta Deriv.", exact: true }).click();
  await page
    .getByRole("region", { name: "Tipo de expediente" })
    .getByRole("button", { name: "Lote" })
    .click();
  await expect(campo(page, "N.º de lote")).toHaveValue("04");
  await expect(campo(page, "Nemotécnico")).toHaveValue("UATORD_L04");
  await expect(campo(page, "Título")).toHaveValue("L4 del AM UAT ordinales");
  await foto(page, "AU12", "propuesta-04");
});

test(`${titulo("AU13")} [EXP-220/alta-de-un-contrato-basado-de-un-acuerdo-marco]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=basado&padre=9513");
  await expect(campo(page, "N.º de basado")).toHaveValue("01");
  await foto(page, "AU13", "propuesta-01");
  await campo(page, "Código").fill("UAT-AU13");
  await registrar(page);
  // Sin aviso, el alta va directa a la ficha (con aviso se detiene en «Expediente dado de alta.»).
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(page.getByText("El número ya ha sido usado")).toHaveCount(0);
  await expect(valorCampo(page, "N.º de basado")).toHaveText("01");
  await foto(page, "AU13", "alta-sin-aviso");
});

test(titulo("AU14"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=basado&padre=9513");
  await campo(page, "N.º de basado").selectOption({ label: "03" });
  await campo(page, "Código").fill("UAT-AU14");
  await campo(page, "Nemotécnico").fill("UATORD_L02_CB03B");
  await campo(page, "Título").fill("Basado UAT AU14");
  await foto(page, "AU14", "numero-03-elegido");
  await registrar(page);
  await expect(creado(page)).toContainText(
    "El número ya ha sido usado para el Expediente : UAT-ORD-B3",
  );
  await expect(page.getByRole("link", { name: "Abrir la ficha" })).toBeVisible();
  await foto(page, "AU14", "aviso-numero-usado");
});

test(titulo("AU15"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=lote&padre=9521");
  await expect(campo(page, "N.º de lote")).toHaveValue("100");
  await expect(campo(page, "Nemotécnico")).toHaveValue("UATCIEN_L100");
  await foto(page, "AU15", "propuesta-100");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(page.getByText("El número ya ha sido usado")).toHaveCount(0);
  await editarFicha(page);
  await expect(campo(page, "N.º de lote")).toHaveValue("100");
  await foto(page, "AU15", "ficha-con-100");
});

test(titulo("AU16"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=lote&padre=9531");
  await expect(campo(page, "N.º de lote")).toHaveValue("01");
  await campo(page, "N.º de lote").selectOption({ label: "—" });
  await campo(page, "Nemotécnico").fill("UATVAC_L");
  await campo(page, "Título").fill("Lote UAT AU16 sin número");
  await foto(page, "AU16", "numero-vacio");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/\d+$/);
  await expect(page.getByText("El número ya ha sido usado")).toHaveCount(0);
  await editarFicha(page);
  await expect(campo(page, "N.º de lote")).toHaveValue("");
  await foto(page, "AU16", "ficha-sin-numero");
});

test(titulo("AU17"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  // El lote 9542 no tiene código: el título de la página no empieza por «EXP-» y `abrirFicha` no vale.
  await page.goto("/expedientes/9542");
  await expect(valorCampo(page, "Tipo")).toHaveText("Lote");
  await editarFicha(page);
  await expect(campo(page, "N.º de lote")).toHaveValue("");
  await foto(page, "AU17", "numero-guardado-x-se-ve-vacio");
  await campo(page, "Observaciones").fill("UAT AU17: solo cambia la observación");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(errorAlta(page)).toHaveCount(0);
  await foto(page, "AU17", "registrado-sin-error");
  await editarFicha(page);
  await expect(campo(page, "N.º de lote")).toHaveValue("");
  await foto(page, "AU17", "numero-vacio-tras-registrar");
});

test(titulo("AU18"), async ({ page, context }) => {
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/nuevo?tipo=lote&padre=9531");
  await expect(campo(page, "N.º de lote")).toBeVisible();
  await campo(page, "N.º de lote").selectOption({ label: "—" });
  await campo(page, "Nemotécnico").fill("UATVAC_RED");
  await campo(page, "Título").fill("Lote UAT AU18 sin conexión");
  await context.setOffline(true);
  await registrar(page);
  // `soft`: si no avisa, interesa ver también si se crea solo.
  await expect
    .soft(errorAlta(page))
    .toContainText("No se ha podido dar de alta el expediente. Inténtelo de nuevo.");
  await foto(page, "AU18", "sin-conexion");
  await context.setOffline(false);
  await page.waitForTimeout(2_000);
  await expect(page).toHaveURL(/\/expedientes\/nuevo/);
  await expect(campo(page, "Título")).toHaveValue("Lote UAT AU18 sin conexión");
  await foto(page, "AU18", "no-se-ha-creado");
});
