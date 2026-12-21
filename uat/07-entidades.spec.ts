import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

test(titulo("U34"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 31, "entidades");
  const panel = page.getByRole("tabpanel");
  const grupo = (nombre: string) =>
    panel.locator(".fi-grupo").filter({ has: page.getByRole("heading", { name: nombre }) });
  await expect(grupo("PECAL")).toContainText("PECAL 2310");
  await expect(grupo("CPV")).toContainText("32000000-3");
  await expect(grupo("CPV")).toContainText("32500000-8");
  await expect(grupo("Lugares de ejecución")).toContainText("San Fernando (Cádiz)");
  await expect(grupo("Lugares de ejecución")).toContainText("Valencia");
  await expect(grupo("Comerciales")).toContainText("Persona Prueba03");
  await expect(grupo("RAC")).toContainText(
    "Persona Prueba14 · persona.prueba14@ejemplo.invalid",
  );
  await foto(page, "U34", "grupos");
  const responsables = grupo("Responsables").locator("tbody tr");
  await expect(responsables).toHaveCount(3);
  // [nombre, preventa, jefe de proyecto, avisos por correo]
  const esperados: [string, boolean, boolean, boolean][] = [
    ["Persona Prueba17", false, true, true],
    ["Persona Prueba18", false, false, false],
    ["Persona Prueba10", false, false, true],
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
  await expect(panel.getByRole("button", { name: "Añadir responsable" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Añadir anualidad" })).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Quitar a Persona Prueba17" }),
  ).toBeVisible();
  await foto(page, "U34", "responsables-y-anualidades");
});

const grupoResponsables = (page: Page) =>
  page
    .getByRole("tabpanel")
    .locator(".fi-grupo")
    .filter({ has: page.getByRole("heading", { name: "Responsables" }) });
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

test(titulo("U36"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 121, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba03", [false, true, false]);
  await foto(page, "U36", "antes");

  await anadirResponsable(page, "Persona Prueba05");
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await esperarCasillas(page, "Persona Prueba05", [false, false, false]);
  await expect(grupoResponsables(page).getByLabel("Persona")).toHaveValue("");

  await anadirResponsable(page, "Persona Prueba07", ETIQUETAS);
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Persona Prueba07", [true, true, true]);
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
  expect(nombres).toEqual(["Persona Prueba03", "Persona Prueba05", "Persona Prueba07"]);
  await esperarCasillas(page, "Persona Prueba03", [false, true, false]);
  await esperarCasillas(page, "Persona Prueba05", [false, false, false]);
  await esperarCasillas(page, "Persona Prueba07", [true, true, true]);
  await foto(page, "U36", "tras-recargar");
});

test(titulo("U37"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 123, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba08", [false, true, false]);
  await foto(page, "U37", "antes");

  await grupoResponsables(page).getByRole("button", { name: "Añadir responsable" }).click();
  await expect(page.getByRole("alert")).toHaveText("No se ha indicado el usuario del responsable");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await foto(page, "U37", "sin-persona");

  await page.reload();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba08", [false, true, false]);
  await foto(page, "U37", "sin-cambios-tras-recargar");
});

test(titulo("U42"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 129, "entidades");
  const grupo = grupoResponsables(page);
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba12", [false, true, true]);
  await foto(page, "U42", "antes");

  const formulario = grupo.locator("form");
  const casilla = (etiqueta: string) =>
    formulario.getByRole("checkbox", { name: etiqueta, exact: true });
  await anadirResponsable(page, "Persona Prueba12");
  await expect(page.getByRole("status")).toContainText(
    "«Persona Prueba12» ya es responsable: se abre su edición.",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(formulario.getByRole("button", { name: "Guardar responsable" })).toBeVisible();
  await expect(casilla("Preventa")).not.toBeChecked();
  await expect(casilla("Jefe de proyecto")).toBeChecked();
  await expect(casilla("Avisos por correo")).toBeChecked();
  await foto(page, "U42", "edicion-abierta");
  await page.reload();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba12", [false, true, true]);

  await anadirResponsable(page, "Persona Prueba12");
  await formulario.getByRole("button", { name: "Cancelar" }).click();
  await expect(formulario.getByRole("button", { name: "Añadir responsable" })).toBeVisible();
  await expect(casilla("Jefe de proyecto")).not.toBeChecked();
  await esperarCasillas(page, "Persona Prueba12", [false, true, true]);
  await foto(page, "U42", "cancelado");

  await anadirResponsable(page, "Persona Prueba12");
  await casilla("Preventa").check();
  await casilla("Avisos por correo").uncheck();
  await formulario.getByRole("button", { name: "Guardar responsable" }).click();
  await expect(page.getByText("Responsable actualizado.")).toBeVisible();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba12", [true, true, false]);
  await foto(page, "U42", "guardado");
  await page.reload();
  await expect(grupo.locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba12", [true, true, false]);
});

test(titulo("U38"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 124, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Persona Prueba09", [false, false, false]);
  await esperarCasillas(page, "Persona Prueba10", [true, true, true]);
  await esperarCasillas(page, "Persona Prueba11", [false, false, true]);
  await foto(page, "U38", "antes");

  const actualizado = page.getByText("Responsable actualizado.");
  // Guardar sin cambiar nada: marcar y volver a desmarcar.
  await casillaDe(page, "Preventa", "Persona Prueba09").click();
  await expect(actualizado).toBeVisible();
  await esperarCasillas(page, "Persona Prueba09", [true, false, false]);
  await casillaDe(page, "Preventa", "Persona Prueba09").click();
  await esperarCasillas(page, "Persona Prueba09", [false, false, false]);
  await casillaDe(page, "Avisos por correo", "Persona Prueba09").click();
  await esperarCasillas(page, "Persona Prueba09", [false, false, true]);
  await casillaDe(page, "Avisos por correo", "Persona Prueba10").click();
  await esperarCasillas(page, "Persona Prueba10", [true, true, false]);
  await casillaDe(page, "Jefe de proyecto", "Persona Prueba11").click();
  await esperarCasillas(page, "Persona Prueba11", [false, true, true]);
  await expect(actualizado).toBeVisible();
  await foto(page, "U38", "casillas-cambiadas");

  await page.reload();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(3);
  await esperarCasillas(page, "Persona Prueba09", [false, false, true]);
  await esperarCasillas(page, "Persona Prueba10", [true, true, false]);
  await esperarCasillas(page, "Persona Prueba11", [false, true, true]);
  await foto(page, "U38", "tras-recargar");
});

test(titulo("U39"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 125, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);
  await esperarCasillas(page, "Persona Prueba12", [false, true, true]);
  await esperarCasillas(page, "Persona Prueba13", [true, false, false]);
  await foto(page, "U39", "antes");

  const quitar = (nombre: string) => page.getByRole("button", { name: `Quitar a ${nombre}` });
  const dialogo = page.getByRole("dialog");
  await quitar("Persona Prueba12").click();
  await expect(dialogo).toContainText("¿Quitar responsable?");
  await expect(dialogo).toContainText(
    "Se quitará a «Persona Prueba12» de los responsables de este expediente.",
  );
  await foto(page, "U39", "dialogo-de-confirmacion");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);

  await quitar("Persona Prueba12").click();
  await dialogo.getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(page.getByText("Responsable quitado.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await esperarCasillas(page, "Persona Prueba13", [true, false, false]);
  await foto(page, "U39", "sin-jefe-de-proyecto");

  await quitar("Persona Prueba13").click();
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
  const celdas = filaResponsable(page, "Persona Prueba14").locator("td");
  await expect(celdas).toHaveText(["Persona Prueba14", "No", "No", "No"]);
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
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de responsables");
  await page.getByRole("dialog").getByRole("button", { name: "Empezar a ver como Carla" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirFicha(page, 126, "entidades");
  await esperarSoloLectura(page);
  await foto(page, "U40", "ver-como-solo-lectura");
  const verComo = await page.request.post("/api/expedientes/126/responsables", {
    data: { idUsuario: 900012 },
  });
  expect(verComo.status()).toBe(403);
  expect(await verComo.text()).toContain("Solo lectura: estás viendo como otra persona");
  await page.reload();
  await esperarSoloLectura(page);
  await page.getByRole("button", { name: "Salir", exact: true }).click();
});

test(titulo("U41"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de responsables");
  await page.getByRole("dialog").getByRole("button", { name: "Empezar a ver como Carla" }).click();
  await page.getByRole("button", { name: "Actuar como Carla" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Motivo para actuar")
    .fill("Añadir responsable en su nombre");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a actuar como Carla" })
    .click();
  const aviso = page.getByLabel("Suplantación activa: actuando como otra persona");
  await expect(aviso).toContainText(
    "Actuando como Persona Prueba06 · cada acción queda firmada con tu usuario",
  );
  await abrirFicha(page, 126, "entidades");
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(1);
  await foto(page, "U41", "actuando-como-carla");
  await anadirResponsable(page, "Persona Prueba15", ["Jefe de proyecto"]);
  await expect(page.getByText("Responsable añadido.")).toBeVisible();
  await expect(grupoResponsables(page).locator("tbody tr")).toHaveCount(2);
  await esperarCasillas(page, "Persona Prueba14", [false, false, false]);
  await esperarCasillas(page, "Persona Prueba15", [false, true, false]);
  await foto(page, "U41", "responsable-anadido");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(aviso).toHaveCount(0);
});
