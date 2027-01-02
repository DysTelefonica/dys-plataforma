import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

test(titulo("U34"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 31, "entidades");
  const panel = page.getByRole("tabpanel");
  const grupo = (nombre: string | RegExp) =>
    panel.locator(".fi-grupo").filter({ has: page.getByRole("heading", { name: nombre }) });
  await expect(grupo("PECAL")).toContainText("PECAL 2310");
  await expect(grupo("CPV")).toContainText("32000000-3");
  await expect(grupo("CPV")).toContainText("32500000-8");
  await expect(grupo("Lugares de ejecución")).toContainText("San Fernando (Cádiz)");
  await expect(grupo("Lugares de ejecución")).toContainText("Valencia");
  await expect(grupo("Comerciales")).toContainText("Responsable 01");
  await expect(grupo("RAC")).toContainText("Tramitadora 09 · tramitadora09@ejemplo.invalid");
  await foto(page, "U34", "grupos");
  const responsables = grupo(/^Responsables \d+$/).locator("tbody tr");
  await expect(responsables).toHaveCount(3);
  // [nombre, preventa, jefe de proyecto, avisos por correo]
  const esperados: [string, boolean, boolean, boolean][] = [
    ["Consulta 02", false, true, true],
    ["Consulta 03", false, false, false],
    ["Tramitadora 05", false, false, true],
  ];
  for (const [i, [nombre, preventa, jefe, avisos]] of esperados.entries()) {
    const fila = responsables.nth(i);
    await expect(fila.locator("td").first()).toHaveText(nombre);
    const casilla = (etiqueta: string) =>
      fila.getByRole("checkbox", { name: `${etiqueta} para ${nombre}` });
    for (const [etiqueta, marcada] of [
      ["Preventa", preventa],
      ["Jefe de proyecto", jefe],
      ["Avisos por correo", avisos],
    ] as const) {
      if (marcada) await expect(casilla(etiqueta)).toBeChecked();
      else await expect(casilla(etiqueta)).not.toBeChecked();
    }
  }
  const anualidades = grupo("Anualidades");
  for (const cab of ["Año", "BI IVA", "BI IPSI", "BI IGIC", "BI exenta", "Presupuesto"]) {
    await expect(anualidades.getByRole("columnheader", { name: cab })).toBeVisible();
  }
  expect(await anualidades.locator("tbody tr").count()).toBeGreaterThan(0);
  await expect(panel.getByRole("combobox", { name: /^Añadir / })).toHaveCount(5);
  await expect(panel.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Añadir responsable", exact: true }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Añadir anualidad" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Quitar a Consulta 02" })).toBeVisible();
  await foto(page, "U34", "responsables-y-anualidades");
});

const grupoResponsables = (page: Page) =>
  page
    .getByRole("tabpanel")
    .locator(".fi-grupo")
    .filter({ has: page.getByRole("heading", { name: /^Responsables \d+$/ }) });
const filaResponsable = (page: Page, nombre: string) =>
  grupoResponsables(page).locator("tbody tr").filter({ hasText: nombre });
const casillaDe = (page: Page, etiqueta: string, nombre: string) =>
  filaResponsable(page, nombre).getByRole("checkbox", { name: `${etiqueta} para ${nombre}` });

type Casillas = [preventa: boolean, jefe: boolean, avisos: boolean];
const ETIQUETAS = ["Preventa", "Jefe de proyecto", "Avisos por correo"] as const;

/** Las tres casillas de un responsable en la tabla, comprobadas una a una. */
async function esperarCasillas(page: Page, nombre: string, esperadas: Casillas) {
  await expect(filaResponsable(page, nombre)).toHaveCount(1);
  for (const [i, etiqueta] of ETIQUETAS.entries()) {
    const casilla = casillaDe(page, etiqueta, nombre);
    if (esperadas[i]) await expect(casilla).toBeChecked();
    else await expect(casilla).not.toBeChecked();
  }
}

/** Añade un responsable con el formulario de «Responsables»; `marcar` son las casillas del formulario. */
async function anadirResponsable(page: Page, nombre: string, marcar: ReadonlyArray<string> = []) {
  const grupo = grupoResponsables(page);
  await grupo.getByLabel("Persona").selectOption({ label: nombre });
  for (const etiqueta of marcar)
    await grupo.getByRole("checkbox", { name: etiqueta, exact: true }).check();
  await grupo.getByRole("button", { name: "Añadir responsable" }).click();
}

test(`${titulo("U36")} [EXP-101/anadir-responsable-al-expediente]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 121, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Responsable 01", [false, true, false]);
  await foto(page, "U36", "antes");

  await anadirResponsable(page, "Responsable 02");
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await esperarCasillas(page, "Responsable 02", [false, false, false]);
  await expect(grupoResponsables(page).getByLabel("Persona")).toHaveValue("");

  await anadirResponsable(page, "Tramitadora 02", ETIQUETAS);
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Tramitadora 02", [true, true, true]);
  for (const etiqueta of ETIQUETAS) {
    await expect(
      grupoResponsables(page)
        .locator("form")
        .getByRole("checkbox", { name: etiqueta, exact: true }),
    ).not.toBeChecked();
  }
  await foto(page, "U36", "responsables-anadidos");

  await page.reload();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  const nombres = await grupoResponsables(page).locator("tbody tr td:first-child").allInnerTexts();
  expect(nombres).toEqual(["Responsable 01", "Responsable 02", "Tramitadora 02"]);
  await esperarCasillas(page, "Responsable 01", [false, true, false]);
  await esperarCasillas(page, "Responsable 02", [false, false, false]);
  await esperarCasillas(page, "Tramitadora 02", [true, true, true]);
  await foto(page, "U36", "tras-recargar");
});

test(titulo("U37"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 123, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 03", [false, true, false]);
  await foto(page, "U37", "antes");

  await grupoResponsables(page).getByRole("button", { name: "Añadir responsable" }).click();
  await expect(page.getByRole("alert")).toHaveText("No se ha indicado el usuario del responsable");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await foto(page, "U37", "sin-persona");

  await page.reload();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 03", [false, true, false]);
  await foto(page, "U37", "sin-cambios-tras-recargar");
});

test(titulo("U42"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 129, "entidades");
  const grupo = grupoResponsables(page);
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 07", [false, true, true]);
  await foto(page, "U42", "antes");

  const formulario = grupo.locator("form");
  const casilla = (etiqueta: string) =>
    formulario.getByRole("checkbox", { name: etiqueta, exact: true });
  await anadirResponsable(page, "Tramitadora 07");
  await expect(page.getByRole("status")).toContainText(
    "«Tramitadora 07» ya es responsable: se abre su edición.",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(formulario.getByRole("button", { name: "Guardar responsable" })).toBeVisible();
  await expect(casilla("Preventa")).not.toBeChecked();
  await expect(casilla("Jefe de proyecto")).toBeChecked();
  await expect(casilla("Avisos por correo")).toBeChecked();
  await foto(page, "U42", "edicion-abierta");
  await page.reload();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 07", [false, true, true]);

  await anadirResponsable(page, "Tramitadora 07");
  await formulario.getByRole("button", { name: "Cancelar" }).click();
  await expect(formulario.getByRole("button", { name: "Añadir responsable" })).toBeVisible();
  await expect(casilla("Jefe de proyecto")).not.toBeChecked();
  await esperarCasillas(page, "Tramitadora 07", [false, true, true]);
  await foto(page, "U42", "cancelado");

  await anadirResponsable(page, "Tramitadora 07");
  await casilla("Preventa").check();
  await casilla("Avisos por correo").uncheck();
  await formulario.getByRole("button", { name: "Guardar responsable" }).click();
  await expect(page.getByText("Responsable actualizado.")).toBeVisible();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 07", [true, true, false]);
  await foto(page, "U42", "guardado");
  await page.reload();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 07", [true, true, false]);
});

test(`${titulo("U38")} [EXP-102/editar-responsable] [EXP-106/es-preventa-es-jp-notificaciones] [EXP-182/aviso-de-correo-a-responsables]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 124, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Tramitadora 04", [false, false, false]);
  await esperarCasillas(page, "Tramitadora 05", [true, true, true]);
  await esperarCasillas(page, "Tramitadora 06", [false, false, true]);
  await foto(page, "U38", "antes");

  const actualizado = page.getByText("Responsable actualizado.");
  // Guardar sin cambiar nada: marcar y volver a desmarcar.
  await casillaDe(page, "Preventa", "Tramitadora 04").click();
  await expect(actualizado).toBeVisible();
  await esperarCasillas(page, "Tramitadora 04", [true, false, false]);
  await casillaDe(page, "Preventa", "Tramitadora 04").click();
  await esperarCasillas(page, "Tramitadora 04", [false, false, false]);
  await casillaDe(page, "Avisos por correo", "Tramitadora 04").click();
  await esperarCasillas(page, "Tramitadora 04", [false, false, true]);
  await casillaDe(page, "Avisos por correo", "Tramitadora 05").click();
  await esperarCasillas(page, "Tramitadora 05", [true, true, false]);
  await casillaDe(page, "Jefe de proyecto", "Tramitadora 06").click();
  await esperarCasillas(page, "Tramitadora 06", [false, true, true]);
  await expect(actualizado).toBeVisible();
  await foto(page, "U38", "casillas-cambiadas");

  await page.reload();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Tramitadora 04", [false, false, true]);
  await esperarCasillas(page, "Tramitadora 05", [true, true, false]);
  await esperarCasillas(page, "Tramitadora 06", [false, true, true]);
  await foto(page, "U38", "tras-recargar");
});

test(`${titulo("U39")} [EXP-103/quitar-responsable]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 125, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);
  await esperarCasillas(page, "Tramitadora 07", [false, true, true]);
  await esperarCasillas(page, "Tramitadora 08", [true, false, false]);
  await foto(page, "U39", "antes");

  const quitar = (nombre: string) => page.getByRole("button", { name: `Quitar a ${nombre}` });
  const dialogo = page.getByRole("dialog");
  await quitar("Tramitadora 07").click();
  await expect(dialogo).toContainText("¿Quitar responsable?");
  await expect(dialogo).toContainText(
    "Se quitará a «Tramitadora 07» de los responsables de este expediente.",
  );
  await foto(page, "U39", "dialogo-de-confirmacion");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);

  await quitar("Tramitadora 07").click();
  await dialogo.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(page.getByText("Responsable quitado.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Tramitadora 08", [true, false, false]);
  await foto(page, "U39", "sin-jefe-de-proyecto");

  await quitar("Tramitadora 08").click();
  await dialogo.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(page.getByText("Responsable quitado.")).toBeVisible();
  await expect(grupoResponsables(page)).toContainText("Ninguno");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(0);
  await foto(page, "U39", "sin-responsables");

  await page.reload();
  await expect(grupoResponsables(page)).toContainText("Ninguno");
  await foto(page, "U39", "tras-recargar");
});

/** Que el grupo «Responsables» solo se lee: ni formulario, ni casillas, ni «Quitar», y los valores como texto. */
async function esperarSoloLectura(page: Page) {
  const grupo = grupoResponsables(page);
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await expect(grupo.locator("form")).toHaveCount(0);
  await expect(grupo.getByRole("checkbox")).toHaveCount(0);
  await expect(grupo.getByRole("button")).toHaveCount(0);
  await expect(grupo.getByLabel("Persona")).toHaveCount(0);
  const celdas = filaResponsable(page, "Tramitadora 09").locator("td");
  await expect(celdas).toHaveText(["Tramitadora 09", "No", "No", "No"]);
}

test(titulo("U40"), async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 126, "entidades");
  await esperarSoloLectura(page);
  await foto(page, "U40", "tecnico-solo-lectura");
  const tecnico = await page.request.post("/api/expedientes/126/responsables", {
    data: { idUsuario: 900012 },
  });
  expect(tecnico.status()).toBe(403);
  expect(await tecnico.json()).toEqual({
    error: "Solo las personas tramitadoras pueden modificar las entidades del expediente.",
  });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();

  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de responsables");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirFicha(page, 126, "entidades");
  await esperarSoloLectura(page);
  await foto(page, "U40", "ver-como-solo-lectura");
  const verComo = await page.request.post("/api/expedientes/126/responsables", {
    data: { idUsuario: 900012 },
  });
  expect(verComo.status()).toBe(403);
  expect(await verComo.text()).toContain("Solo lectura: está viendo como otra persona");
  await page.reload();
  await esperarSoloLectura(page);
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("U41"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de responsables");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Motivo para actuar")
    .fill("Añadir responsable en su nombre");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a actuar como Tramitadora" })
    .click();
  const aviso = page.getByLabel("Suplantación activa: actuando como otra persona");
  await expect(aviso).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await abrirFicha(page, 126, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await foto(page, "U41", "actuando-como-tramitadora1");
  await anadirResponsable(page, "Tramitadora 10", ["Jefe de proyecto"]);
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);
  await esperarCasillas(page, "Tramitadora 09", [false, false, false]);
  await esperarCasillas(page, "Tramitadora 10", [false, true, false]);
  await foto(page, "U41", "responsable-anadido");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(aviso).toHaveCount(0);
});

/*
 * Quitar, Copiar y anualidades de la pestaña Entidades (EXP-093, 094, 096, 098, 099 y 105). Expedientes reservados 131,
 * 132, 136 y 139, con las filas de `uat/datos/preparacion-ficha.sql` (P5).
 */
const bloque = (page: Page, nombre: string) =>
  page
    .getByRole("tabpanel")
    .locator(".fi-grupo")
    .filter({ has: page.getByRole("heading", { name: nombre }) });
const elementos = (page: Page, nombre: string) => bloque(page, nombre).locator("li.fe-item");
const avisoDe = (page: Page, texto: string) => page.getByRole("status").filter({ hasText: texto });
const confirmacion = (page: Page) => page.getByRole("dialog");
/** Las filas del bloque son exactamente estas (la lista sale ordenada por nombre, no por el orden de alta). */
async function esperarFilas(page: Page, nombreBloque: string, textos: string[]) {
  await expect(elementos(page, nombreBloque)).toHaveCount(textos.length);
  for (const texto of textos) {
    await expect(elementos(page, nombreBloque).filter({ hasText: texto })).toHaveCount(1);
  }
}

/** Quita `fila` del bloque confirmando el diálogo: lo que queda es `queda` y el aviso es `mensaje`. */
async function quitarYConfirmar(
  page: Page,
  nombreBloque: string,
  fila: string,
  mensaje: string,
  queda: string,
) {
  await page.getByRole("button", { name: `Quitar ${fila}` }).click();
  await confirmacion(page).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(confirmacion(page)).toHaveCount(0);
  await expect(avisoDe(page, mensaje)).toBeVisible();
  await expect(elementos(page, nombreBloque)).toHaveCount(1);
  await expect(elementos(page, nombreBloque).first()).toContainText(queda);
}

test(`${titulo("U57")} [EXP-187/quitar-un-comercial-del-expediente] [EXP-188/quitar-un-codigo-cpv-del-expediente] [EXP-189/quitar-una-pecal-del-expediente] [EXP-190/quitar-un-rac-del-expediente]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 131, "entidades");
  const nombres = ["Comerciales", "CPV", "Lugares de ejecución", "PECAL", "RAC"];
  for (const nombre of nombres) await expect(elementos(page, nombre)).toHaveCount(2);
  await esperarFilas(page, "Comerciales", ["Tramitadora 05", "Tramitadora 01"]);
  await esperarFilas(page, "CPV", ["35400000-9", "72000000-5"]);
  await esperarFilas(page, "Lugares de ejecución", ["Valencia", "Rota (Cádiz)"]);
  await esperarFilas(page, "PECAL", ["PECAL 2130", "PECAL 2210"]);
  await esperarFilas(page, "RAC", ["Tramitadora 10", "Tramitadora 09"]);
  await foto(page, "U57", "antes");

  // Comerciales: el diálogo, «Cancelar» no quita nada y «Quitar» quita solo esa fila.
  await page.getByRole("button", { name: "Quitar Tramitadora 05" }).click();
  await expect(confirmacion(page)).toContainText("¿Quitar comercial?");
  await expect(confirmacion(page)).toContainText("Se quitará «Tramitadora 05» de este expediente.");
  await foto(page, "U57", "dialogo-de-confirmacion");
  await confirmacion(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(confirmacion(page)).toHaveCount(0);
  await expect(elementos(page, "Comerciales")).toHaveCount(2);
  await quitarYConfirmar(
    page,
    "Comerciales",
    "Tramitadora 05",
    "Comercial quitado.",
    "Tramitadora 01",
  );
  await foto(page, "U57", "comercial-quitado");

  await quitarYConfirmar(page, "CPV", "35400000-9", "CPV quitado.", "72000000-5");
  await foto(page, "U57", "cpv-quitado");
  await quitarYConfirmar(
    page,
    "Lugares de ejecución",
    "Valencia",
    "Lugar de ejecución quitado.",
    "Rota (Cádiz)",
  );
  await foto(page, "U57", "lugar-quitado");
  await quitarYConfirmar(page, "PECAL", "PECAL 2130", "PECAL quitada.", "PECAL 2210");
  await foto(page, "U57", "pecal-quitada");
  await quitarYConfirmar(page, "RAC", "Tramitadora 10", "RAC quitado.", "Tramitadora 09");
  await foto(page, "U57", "rac-quitado");

  await page.reload();
  for (const nombre of nombres) await expect(elementos(page, nombre)).toHaveCount(1);
  await expect(elementos(page, "Comerciales")).toContainText("Tramitadora 01");
  await expect(elementos(page, "CPV")).toContainText("72000000-5");
  await expect(elementos(page, "Lugares de ejecución")).toContainText("Rota (Cádiz)");
  await expect(elementos(page, "PECAL")).toContainText("PECAL 2210");
  await expect(elementos(page, "RAC")).toContainText("Tramitadora 09");
  await foto(page, "U57", "tras-recargar");

  // Un técnico ve las cinco listas pero no puede quitar nada; el servidor tampoco se lo permite.
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 131, "entidades");
  for (const nombre of nombres) await expect(elementos(page, nombre)).toHaveCount(1);
  await expect(page.getByRole("tabpanel").getByRole("button", { name: /^Quitar/ })).toHaveCount(0);
  await foto(page, "U57", "tecnico-sin-quitar");
  const listaComerciales = await page.request.delete("/api/expedientes/131/comerciales/1");
  expect(listaComerciales.status()).toBe(403);
  expect(await listaComerciales.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades del expediente.",
  );
});

test(`${titulo("U58")} [EXP-095/copiar-cpv-al-portapapeles]`, async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 136, "entidades");
  await esperarFilas(page, "CPV", ["34700000-6", "32000000-3"]);
  await esperarFilas(page, "Lugares de ejecución", ["Torrejón de Ardoz (Madrid)"]);
  await foto(page, "U58", "antes");
  const portapapeles = () => page.evaluate(() => navigator.clipboard.readText());

  // Lo copiado se pega en el selector del propio bloque (sin elegir ninguna opción) para que la captura lo muestre.
  const pegarEn = async (selector: string, esperado: string) => {
    const campo = page.getByRole("combobox", { name: selector });
    await campo.click();
    await page.keyboard.press("Control+V");
    await expect(campo).toHaveValue(esperado);
    return campo;
  };

  await page.getByRole("button", { name: "Copiar 34700000-6" }).click();
  await expect(avisoDe(page, "CPV copiado al portapapeles.")).toBeVisible();
  expect(await portapapeles()).toBe("34700000-6");
  const campoCpv = await pegarEn("Añadir CPV", "34700000-6");
  await foto(page, "U58", "cpv-copiado-y-pegado");
  await campoCpv.fill("");

  await page.getByRole("button", { name: "Copiar Torrejón de Ardoz (Madrid)" }).click();
  await expect(avisoDe(page, "Lugar de ejecución copiado al portapapeles.")).toBeVisible();
  expect(await portapapeles()).toBe("Torrejón de Ardoz (Madrid)");
  const campoLugar = await pegarEn("Añadir lugar de ejecución", "Torrejón de Ardoz (Madrid)");
  await foto(page, "U58", "lugar-copiado-y-pegado");
  await campoLugar.fill("");

  // Copiar no escribe nada: tras recargar las listas son las mismas.
  await page.reload();
  await expect(elementos(page, "CPV")).toHaveCount(2);
  await expect(elementos(page, "Lugares de ejecución")).toHaveCount(1);
  await foto(page, "U58", "sin-cambios-tras-recargar");
});

const filasAnualidades = (page: Page) => bloque(page, "Anualidades").locator("tbody tr");
const rellenarAnualidad = async (
  page: Page,
  datos: { anio?: string; biiva?: string; biipsi?: string; biigic?: string; biexenta?: string },
) => {
  const grupo = bloque(page, "Anualidades");
  await grupo.getByLabel("Año", { exact: true }).fill(datos.anio ?? "");
  await grupo.getByLabel("BI IVA (€)").fill(datos.biiva ?? "");
  await grupo.getByLabel("BI IPSI (€)").fill(datos.biipsi ?? "");
  await grupo.getByLabel("BI IGIC (€)").fill(datos.biigic ?? "");
  await grupo.getByLabel("BI exenta (€)").fill(datos.biexenta ?? "");
  await grupo.getByRole("button", { name: "Añadir anualidad" }).click();
};

test(`${titulo("U59")} [EXP-105/anadir-una-anualidad-con-su-presupuesto]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 132, "entidades");
  await expect(bloque(page, "Anualidades")).toContainText("Ninguna");
  await expect(filasAnualidades(page)).toHaveCount(0);
  await foto(page, "U59", "sin-anualidades");

  await rellenarAnualidad(page, { biiva: "1000" });
  await expect(page.getByRole("alert")).toHaveText("Se ha de incluir el año");
  await rellenarAnualidad(page, { anio: "2026" });
  await expect(page.getByRole("alert")).toHaveText(
    "Se ha de incluir alguno de los cuatro importes",
  );
  await foto(page, "U59", "sin-importe");
  for (const mal of ["mil", "1234.56"]) {
    await rellenarAnualidad(page, { anio: "2026", biiva: mal });
    await expect(page.getByRole("alert")).toHaveText(
      "Alguno de los importes no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
    );
  }
  // Como el Access (`IsNumeric(año)`): un año que no es un número da «Se ha de incluir el año», no un mensaje propio.
  await rellenarAnualidad(page, { anio: "abc", biiva: "1000" });
  await expect(page.getByRole("alert")).toHaveText("Se ha de incluir el año");
  await expect(filasAnualidades(page)).toHaveCount(0);
  await foto(page, "U59", "rechazadas-sin-escribir");

  // Feliz: un 0 cuenta como importe y el presupuesto es la suma de las cuatro bases.
  await rellenarAnualidad(page, { anio: "2026", biiva: "1000,50", biipsi: "0", biexenta: "200" });
  await expect(avisoDe(page, "Anualidad guardada.")).toBeVisible();
  await expect(filasAnualidades(page)).toHaveCount(1);
  // Año, BI IVA, BI IPSI, BI IGIC, BI exenta y Presupuesto (la última celda es el botón «Quitar»).
  const celdas = filasAnualidades(page).first().locator("td");
  await expect(celdas.nth(0)).toHaveText("2026");
  await expect(celdas.nth(1)).toHaveText("1000,50 €");
  await expect(celdas.nth(2)).toHaveText("0,00 €");
  await expect(celdas.nth(3)).not.toContainText("€");
  await expect(celdas.nth(4)).toHaveText("200,00 €");
  await expect(celdas.nth(5)).toHaveText("1200,50 €");
  await foto(page, "U59", "anualidad-guardada");

  // Límite: el mismo año sustituye a la fila (no se duplica) y lo no indicado queda vacío.
  await rellenarAnualidad(page, { anio: "2026", biigic: "300" });
  await expect(avisoDe(page, "Anualidad guardada.")).toBeVisible();
  await expect(filasAnualidades(page)).toHaveCount(1);
  const sustituida = filasAnualidades(page).first().locator("td");
  await expect(sustituida.nth(1)).not.toContainText("€");
  await expect(sustituida.nth(3)).toHaveText("300,00 €");
  await expect(sustituida.nth(5)).toHaveText("300,00 €");
  await foto(page, "U59", "mismo-ano-sustituido");

  // Un año numérico cualquiera vale, también «26»: se guarda tal como se escribe, sin completarlo a cuatro cifras.
  // El punto del importe es de millares: «1.234» se guarda como 1234.
  await rellenarAnualidad(page, { anio: "26", biiva: "1.234" });
  await expect(avisoDe(page, "Anualidad guardada.")).toBeVisible();
  await expect(filasAnualidades(page)).toHaveCount(2);
  const corta = filasAnualidades(page).filter({ has: page.getByText("26", { exact: true }) });
  await expect(corta).toHaveCount(1);
  await expect(corta.locator("td").nth(0)).toHaveText("26");
  await expect(corta.locator("td").nth(1)).toHaveText("1234,00 €");
  await expect(corta.locator("td").nth(5)).toHaveText("1234,00 €");
  await foto(page, "U59", "anio-26-guardado");

  await page.reload();
  await expect(filasAnualidades(page)).toHaveCount(2);
  await expect(filasAnualidades(page).nth(0)).toContainText("26");
  await expect(filasAnualidades(page).nth(1)).toContainText("2026");
  await foto(page, "U59", "tras-recargar");
});

test(`${titulo("U60")} [EXP-191/quitar-una-anualidad]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 139, "entidades");
  await expect(filasAnualidades(page)).toHaveCount(2);
  await expect(filasAnualidades(page).nth(0)).toContainText("2026");
  await expect(filasAnualidades(page).nth(1)).toContainText("2027");
  await foto(page, "U60", "antes");

  await page.getByRole("button", { name: "Quitar la anualidad 2026" }).click();
  await expect(confirmacion(page)).toContainText("¿Quitar la anualidad 2026?");
  await expect(confirmacion(page)).toContainText(
    "Se eliminará la anualidad del año 2026 de este expediente.",
  );
  await foto(page, "U60", "dialogo-de-confirmacion");
  await confirmacion(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(filasAnualidades(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Quitar la anualidad 2026" }).click();
  await confirmacion(page).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(avisoDe(page, "Anualidad quitada.")).toBeVisible();
  await expect(filasAnualidades(page)).toHaveCount(1);
  await expect(filasAnualidades(page).first()).toContainText("2027");
  await foto(page, "U60", "anualidad-quitada");
  await page.reload();
  await expect(filasAnualidades(page)).toHaveCount(1);
  await expect(filasAnualidades(page).first()).toContainText("2027");
  await foto(page, "U60", "tras-recargar");

  const soloLectura = async () => {
    await expect(filasAnualidades(page)).toHaveCount(1);
    await expect(bloque(page, "Anualidades").getByRole("button")).toHaveCount(0);
    await expect(bloque(page, "Anualidades").locator("form")).toHaveCount(0);
  };
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 139, "entidades");
  await soloLectura();
  await foto(page, "U60", "tecnico-solo-lectura");
  const delTecnico = await page.request.delete("/api/expedientes/139/anualidades/2027");
  expect(delTecnico.status()).toBe(403);
  expect(await delTecnico.text()).toContain(
    "Solo las personas tramitadoras pueden modificar las entidades del expediente.",
  );
  await page.getByRole("button", { name: "Cerrar sesión" }).click();

  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de anualidades");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirFicha(page, 139, "entidades");
  await soloLectura();
  await foto(page, "U60", "ver-como-solo-lectura");
  const verComo = await page.request.delete("/api/expedientes/139/anualidades/2027");
  expect(verComo.status()).toBe(403);
  expect(await verComo.text()).toContain("Solo lectura: está viendo como otra persona");
  await page.reload();
  await soloLectura();
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(`${titulo("U61")} [EXP-083/anadir-un-responsable-de-calidad] [EXP-192/anadir-un-responsable-de-seguridad] [EXP-193/elegir-el-responsable-principal-de-calidad] [EXP-194/elegir-el-responsable-principal-de-seguridad] [EXP-195/quitar-un-responsable-de-calidad] [EXP-196/quitar-un-responsable-de-seguridad]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 133, "entidades");

  const calidad = bloque(page, "Responsables de calidad");
  const seguridad = bloque(page, "Responsables de seguridad");
  await expect(calidad).toContainText("Ninguno");
  await expect(seguridad).toContainText("Ninguno");
  await expect(calidad.getByRole("radio")).toHaveCount(0);
  await foto(page, "U61", "antes");

  // S7: primer responsable de calidad pasa a principal automáticamente.
  await calidad.getByLabel("Persona").selectOption({ label: "Tramitadora 01" });
  await calidad.getByRole("button", { name: "Añadir responsable de calidad" }).click();
  await expect(avisoDe(page, "Responsable de calidad añadido.")).toBeVisible();
  await expect(calidad.locator("li")).toHaveCount(1);
  await expect(calidad.locator("li").first()).toContainText("Tramitadora 01");
  await expect(calidad.locator("li").first()).toContainText("Principal");
  await expect(
    calidad.getByLabel("Persona").locator("option", { hasText: "Tramitadora 01" }),
  ).toHaveCount(0);

  // S8: a partir del segundo, requiere elección explícita sin valor preseleccionado.
  await expect(calidad.getByRole("radio", { name: "Principal" })).not.toBeChecked();
  await expect(calidad.getByRole("radio", { name: "Secundario" })).not.toBeChecked();
  await calidad.getByLabel("Persona").selectOption({ label: "Tramitadora 02" });
  await calidad.getByRole("button", { name: "Añadir responsable de calidad" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Hay que indicar si el nuevo responsable de calidad es principal o no." }),
  ).toBeVisible();
  await expect(calidad.locator("li")).toHaveCount(1);

  await calidad.getByRole("radio", { name: "Secundario" }).check();
  await calidad.getByRole("button", { name: "Añadir responsable de calidad" }).click();
  await expect(avisoDe(page, "Responsable de calidad añadido.")).toBeVisible();
  await expect(calidad.locator("li")).toHaveCount(2);
  await expect(calidad.locator("li").nth(1)).toContainText("Tramitadora 02");
  await expect(calidad.locator("li").nth(1)).not.toContainText("Principal");
  await foto(page, "U61", "dos-calidad");

  // S9: promover con «Hacer principal» pide confirmación; cancelar no cambia nada.
  await calidad
    .getByRole("button", { name: "Hacer principal de calidad a Tramitadora 02" })
    .click();
  await expect(confirmacion(page)).toContainText(
    "Ya hay un responsable principal: Tramitadora 01. ¿Quiere que este pase a ser el principal?",
  );
  await confirmacion(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(calidad.locator("li").first()).toContainText("Principal");

  await calidad
    .getByRole("button", { name: "Hacer principal de calidad a Tramitadora 02" })
    .click();
  await confirmacion(page).getByRole("button", { name: "Confirmar" }).click();
  await expect(avisoDe(page, "Responsable principal de calidad actualizado.")).toBeVisible();
  await expect(calidad.locator("li").nth(1)).toContainText("Principal");
  await expect(calidad.locator("li").first()).not.toContainText("Principal");

  // S9: añadir tercero como Principal pide confirmación con el principal actual.
  await calidad.getByLabel("Persona").selectOption({ label: "Tramitadora 03" });
  await calidad.getByRole("radio", { name: "Principal" }).check();
  await calidad.getByRole("button", { name: "Añadir responsable de calidad" }).click();
  await expect(confirmacion(page)).toContainText(
    "Ya hay un responsable principal: Tramitadora 02. ¿Quiere que este pase a ser el principal?",
  );
  await confirmacion(page).getByRole("button", { name: "Confirmar" }).click();
  await expect(avisoDe(page, "Responsable de calidad añadido.")).toBeVisible();
  await expect(calidad.locator("li")).toHaveCount(3);
  await expect(calidad.locator("li").nth(2)).toContainText("Principal");

  // S11: quitar al principal promociona a la primera fila restante y actualiza General.
  await calidad
    .getByRole("button", { name: "Quitar a Tramitadora 03 de responsables de calidad" })
    .click();
  await confirmacion(page).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(avisoDe(page, "Responsable de calidad quitado.")).toBeVisible();
  await expect(calidad.locator("li")).toHaveCount(2);
  await expect(calidad.locator("li").first()).toContainText("Tramitadora 01");
  await expect(calidad.locator("li").first()).toContainText("Principal");
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Tramitadora 01");
  await page.getByRole("tab", { name: "Entidades" }).click();

  // Seguridad: primero automático, segundo secundario, promover y quitar principal.
  await seguridad.getByLabel("Persona").selectOption({ label: "Tramitadora 05" });
  await seguridad.getByRole("button", { name: "Añadir responsable de seguridad" }).click();
  await expect(avisoDe(page, "Responsable de seguridad añadido.")).toBeVisible();
  await expect(seguridad.locator("li")).toHaveCount(1);
  await expect(seguridad.locator("li").first()).toContainText("Principal");

  await seguridad.getByLabel("Persona").selectOption({ label: "Tramitadora 06" });
  await seguridad.getByRole("radio", { name: "Secundario" }).check();
  await seguridad.getByRole("button", { name: "Añadir responsable de seguridad" }).click();
  await expect(avisoDe(page, "Responsable de seguridad añadido.")).toBeVisible();
  await expect(seguridad.locator("li")).toHaveCount(2);

  await seguridad
    .getByRole("button", { name: "Hacer principal de seguridad a Tramitadora 06" })
    .click();
  await confirmacion(page).getByRole("button", { name: "Confirmar" }).click();
  await expect(avisoDe(page, "Responsable principal de seguridad actualizado.")).toBeVisible();
  await expect(seguridad.locator("li").nth(1)).toContainText("Principal");

  await seguridad
    .getByRole("button", { name: "Quitar a Tramitadora 06 de responsables de seguridad" })
    .click();
  await confirmacion(page).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(avisoDe(page, "Responsable de seguridad quitado.")).toBeVisible();
  await expect(seguridad.locator("li")).toHaveCount(1);
  await expect(seguridad.locator("li").first()).toContainText("Tramitadora 05");
  await expect(seguridad.locator("li").first()).toContainText("Principal");
  await foto(page, "U61", "despues");

  // Registrar la cabecera no los cambia: General no los ofrece y Entidades muestra los mismos.
  const deCalidad = await calidad.locator("li").allTextContents();
  const deSeguridad = await seguridad.locator("li").allTextContents();
  await page.getByRole("tab", { name: "General" }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(page.getByLabel("Observaciones")).toBeVisible();
  await expect(page.getByLabel(/^Responsable de (calidad|seguridad)$/)).toHaveCount(0);
  await page.getByLabel("Observaciones").fill("UAT: registrar no cambia los responsables");
  await foto(page, "U61", "general-sin-responsables");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Entidades" }).click();
  await expect(calidad.locator("li")).toHaveText(deCalidad);
  await expect(seguridad.locator("li")).toHaveText(deSeguridad);
  await foto(page, "U61", "entidades-tras-registrar");
});

test(titulo("U62"), async ({ page }) => {
  const comprobarSoloLectura = async () => {
    for (const [tituloBloque, primero, segundo] of [
      ["Responsables de calidad", "Tramitadora 01", "Tramitadora 02"],
      ["Responsables de seguridad", "Tramitadora 05", "Tramitadora 06"],
    ] as const) {
      const b = bloque(page, tituloBloque);
      await expect(b.locator("li")).toHaveCount(2);
      await expect(b.locator("li").nth(0)).toContainText(primero);
      await expect(b.locator("li").nth(0)).toContainText("Principal");
      await expect(b.locator("li").nth(1)).toContainText(segundo);
      await expect(b.locator("form")).toHaveCount(0);
      await expect(b.getByRole("button")).toHaveCount(0);
    }
  };

  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 135, "entidades");
  await comprobarSoloLectura();
  await foto(page, "U62", "tecnico-solo-lectura");
  const postTecnico = await page.request.post("/api/expedientes/135/entidades/calidad", {
    data: { idUsuario: 900005, esPrincipal: false },
  });
  expect(postTecnico.status()).toBe(403);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();

  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de responsables calidad");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirFicha(page, 135, "entidades");
  await comprobarSoloLectura();
  await foto(page, "U62", "ver-como-solo-lectura");
  const postVerComo = await page.request.post("/api/expedientes/135/entidades/seguridad", {
    data: { idUsuario: 900009, esPrincipal: false },
  });
  expect(postVerComo.status()).toBe(403);
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});
