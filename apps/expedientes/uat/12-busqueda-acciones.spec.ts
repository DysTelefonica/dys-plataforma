import type { Page } from "@playwright/test";
import ExcelJS from "exceljs";
import {
  abrirBusqueda,
  abrirFicha,
  expect,
  foto,
  iniciarSesion,
  test,
  titulo,
  valorCampo,
} from "./ayudas";
import { aplicarPreparacion, psql, Registro } from "./desarrollo";

const lista = (page: Page, id: "am" | "lo" | "ba") => page.locator(`.bq-lc-${id}`);
const barra = (page: Page, id: "am" | "lo" | "ba") => lista(page, id).getByRole("toolbar");
const filaId = (page: Page, idLista: "am" | "lo" | "ba", idExp: number) =>
  lista(page, idLista).locator(`tbody tr[data-id="${idExp}"]`);

test(titulo("BU20"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  const nAm = await lista(page, "am").locator("tbody tr").count();
  // El botón abre antes el diálogo «Tipo de consulta»; con «Consulta Simple» (la preseleccionada) y «Ejecutar consulta» se descarga.
  await barra(page, "am")
    .getByRole("button", { name: /Exportar a Excel/ })
    .click();
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("dialog", { name: "Tipo de consulta" })
      .getByRole("button", { name: "Ejecutar consulta" })
      .click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^busqueda-expedientes-\d{8}\.xlsx$/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile((await descarga.path()) as string);
  const hoja = wb.worksheets[0];
  expect(hoja).toBeDefined();
  // 1 fila de cabecera + nAm filas de datos
  expect(hoja?.rowCount).toBe(nAm + 1);
  await foto(page, "BU20", "excel-habilitado");

  // Con listas vacías, Excel queda deshabilitado
  const kw = page.getByLabel("Palabra clave");
  await kw.fill("zzz-sin-resultados-uat");
  await kw.press("Enter");
  for (const id of ["am", "lo", "ba"] as const) {
    await expect(lista(page, id).locator("tbody tr")).toHaveCount(0);
    await expect(barra(page, id).getByRole("button", { name: /Exportar a Excel/ })).toBeDisabled();
  }
  await foto(page, "BU20", "excel-deshabilitado-en-vacio");
});

test(`${titulo("BU21")} [EXP-126/convertir-a-basado]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 116).click();
  await barra(page, "am").getByRole("button", { name: "Cambiar Tipo" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByLabel("Tipo actual")).toHaveValue("Expediente individual");
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("basado");
  await dialogo.getByRole("button", { name: "Buscar padre" }).click();
  const palabra = dialogo.getByLabel("Palabra clave: Nº Exp., título o nemotécnico");
  const encontrados = dialogo.getByRole("list", { name: "Expedientes encontrados" });

  // Una palabra clave muy común: salen todos los que la contienen, no solo los primeros.
  const reg = new Registro("BU21");
  const total = Number(
    psql(
      reg,
      "SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE concat_ws(' ', codexplargo, codexp, titulo, nemotecnico) ILIKE '%EXP-20%'",
    ).filas[0]?.[0],
  );
  expect(total).toBeGreaterThan(50);
  await palabra.fill("EXP-20");
  await dialogo.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(encontrados.getByRole("listitem")).toHaveCount(total);

  // Cada fila lleva tipo, códigos, título y las tres fechas, también en una pantalla de 360 px.
  await palabra.fill("EXP-2025-0004");
  await dialogo.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(encontrados.getByRole("listitem")).toHaveCount(1);
  const [codexp, nombre, ...fechas] =
    psql(
      reg,
      "SELECT codexp, titulo, to_char(fechainiciocontrato, 'DD/MM/YYYY'), to_char(fechafincontrato, 'DD/MM/YYYY'), to_char(fechafingarantia, 'DD/MM/YYYY') FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 4",
    ).filas[0] ?? [];
  const candidato = dialogo.getByRole("button", { name: /EXP-2025-0004/ });
  const original = page.viewportSize();
  for (const ancho of [original?.width ?? 1366, 360]) {
    await page.setViewportSize({ width: ancho, height: 740 });
    for (const dato of [
      "AM",
      `EXP-2025-0004 (${codexp})`,
      `${nombre}`,
      `Inicio: ${fechas[0] || "—"}`,
      `Fin: ${fechas[1] || "—"}`,
      `Fin de garantía: ${fechas[2] || "—"}`,
    ]) {
      await expect(candidato.getByText(dato, { exact: true })).toBeVisible();
    }
    for (const caja of [dialogo, encontrados]) {
      expect(await caja.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    await candidato.scrollIntoViewIfNeeded();
    await foto(page, "BU21", `buscar-padre-${ancho}`);
  }
  if (original) await page.setViewportSize(original);
  await candidato.click();
  await expect(dialogo.getByLabel("ID padre")).toHaveValue("4");
  await foto(page, "BU21", "dialogo-cambiar-tipo-con-buscador");

  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.locator(".ct-ok")).toHaveText("Tipo cambiado: ahora es un Contrato basado.");
  await expect(filaId(page, "ba", 116)).toBeVisible();
  await foto(page, "BU21", "convertido-a-basado");
});

test(`${titulo("BU22")} [EXP-125/convertir-a-lote-a-lote-de-acuerdo-marco]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 119).click();
  await barra(page, "am").getByRole("button", { name: "Cambiar Tipo" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("lote");
  await expect(dialogo.getByLabel("ID padre")).toHaveValue("");
  await foto(page, "BU22", "convertir-a-lote-sin-padre");

  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.locator(".ct-ok")).toHaveText("Tipo cambiado: ahora es un Lote.");
  await expect(filaId(page, "lo", 119)).toBeVisible();
  await foto(page, "BU22", "lote-sin-padre-en-lista");
});

test(titulo("BU23"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 4).click();
  await barra(page, "am").getByRole("button", { name: "Cambiar Tipo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "El AM tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
  );
  await foto(page, "BU23", "bloqueo-am-con-derivados");

  await abrirBusqueda(page);
  await filaId(page, "lo", 11).click();
  await barra(page, "lo").getByRole("button", { name: "Cambiar Tipo" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "El Lote tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
  );
  await foto(page, "BU23", "bloqueo-lote-con-derivados");
});

test(`${titulo("BU24")} [EXP-128/buscar-el-expediente-padre]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "lo", 28).click();
  await barra(page, "lo").getByRole("button", { name: "Cambiar Tipo" }).click();
  const dialogo = page.getByRole("dialog");

  // 1. Propio padre
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("basado");
  await dialogo.getByLabel("ID padre").fill("28");
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo.getByRole("alert")).toHaveText("Un expediente no puede ser su propio padre");
  await foto(page, "BU24", "rechaza-propio-padre");

  // 2. Lote de AM con padre inexistente
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("lote-de-acuerdo-marco");
  await dialogo.getByLabel("ID padre").fill("999999");
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo.getByRole("alert")).toHaveText(
    "El IDExpediente indicado no se encuentra registrado",
  );

  // 3. Lote de AM con padre individual (no AM)
  await dialogo.getByLabel("ID padre").fill("128");
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo.getByRole("alert")).toHaveText(
    "Un Lote puede tener un padre sólo de tipo Acuerdo Marco",
  );
  await foto(page, "BU24", "rechaza-padre-no-am");

  await dialogo.getByRole("button", { name: "Salir" }).click();
  await expect(dialogo).toHaveCount(0);
});

test(`${titulo("BU25")} [EXP-171/enlazar-un-expediente-desde-la-busqueda]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // AM 8 tiene familia de 3: AM 8 + Basados 101 y 142.
  await filaId(page, "am", 8).click();
  const btnE2e = barra(page, "am").getByRole("button", { name: /E2E/ });
  await expect(btnE2e).toHaveText("Enlazar a E2E");
  await btnE2e.click();

  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes vinculados a E2E");
  // AM vuelve a filtrar -> selección se limpia
  await expect(page.locator(".bq-strip")).toContainText(
    "Seleccione un acuerdo marco, un lote o un basado",
  );
  await foto(page, "BU25", "am-enlazado-y-refrescado");

  await filaId(page, "am", 8).click();
  await expect(btnE2e).toHaveText("Desvincular de E2E");
  await btnE2e.click();
  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes desvinculados de E2E");
  await foto(page, "BU25", "am-desvinculado");
});

test(`${titulo("BU26")} [EXP-234/desvincular-un-expediente-desde-la-busqueda]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // Basado 65 pertenece a la familia de AM 10 {10, 65, 87} (3 expedientes).
  await filaId(page, "ba", 65).click();
  const btnE2e = barra(page, "ba").getByRole("button", { name: /E2E/ });
  await expect(btnE2e).toHaveText("Enlazar a E2E");
  await btnE2e.click();

  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes vinculados a E2E");
  // Basados NO vuelve a filtrar -> mantiene la selección y alterna el botón.
  await expect(filaId(page, "ba", 65)).toHaveAttribute("aria-selected", "true");
  await expect(btnE2e).toHaveText("Desvincular de E2E");
  await foto(page, "BU26", "basado-enlazado-sin-refiltrar");

  await btnE2e.click();
  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes desvinculados de E2E");
  await expect(filaId(page, "ba", 65)).toHaveAttribute("aria-selected", "true");
  await expect(btnE2e).toHaveText("Enlazar a E2E");
  await foto(page, "BU26", "basado-desvinculado-sin-refiltrar");
});

test(titulo("BU27"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 140).click();
  await barra(page, "am").getByRole("button", { name: "Eliminar" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toContainText("Eliminar");
  await expect(dialogo).toContainText("¿Desea realmente borrar el expediente seleccionado?");
  const btnNo = dialogo.getByRole("button", { name: "No", exact: true });
  await expect(btnNo).toBeFocused();
  await foto(page, "BU27", "confirmacion-eliminar-foco-no");

  await btnNo.click();
  await expect(dialogo).toHaveCount(0);
  await expect(filaId(page, "am", 140)).toBeVisible();
});

test(`${titulo("BU28")} [EXP-130/eliminar-expediente]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // AM 4 tiene Lotes 20, 21, 22; Lote 20 no tiene derivados.
  await filaId(page, "am", 4).click();
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(3);
  await filaId(page, "lo", 20).click();
  await barra(page, "lo").getByRole("button", { name: "Eliminar" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByRole("button", { name: "Sí", exact: true }).click();
  await expect(dialogo).toHaveCount(0);

  // Vuelve a filtrar y reselecciona el padre AM 4, mostrando solo sus 2 lotes restantes (21 y 22).
  await expect(filaId(page, "am", 4)).toHaveAttribute("aria-selected", "true");
  await expect(lista(page, "lo").locator("h2")).toHaveText(
    "Lotes del Acuerdo Marco: EXP-2025-0004",
  );
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(2);
  await expect(filaId(page, "lo", 20)).toHaveCount(0);
  await foto(page, "BU28", "lote-eliminado-y-padre-seleccionado");
});

test(titulo("BU29"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  const mensajeDerivados =
    "De este elemento derivan otros expedientes (Lotes o Basados). Elimínelos primero.";

  await filaId(page, "am", 4).click();
  await barra(page, "am").getByRole("button", { name: "Eliminar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sí", exact: true }).click();
  await expect(lista(page, "am").getByRole("alert")).toHaveText(mensajeDerivados);
  await expect(filaId(page, "am", 4)).toBeVisible();
  await foto(page, "BU29", "rechaza-eliminar-am-con-derivados");

  await abrirBusqueda(page);
  await filaId(page, "lo", 11).click();
  await barra(page, "lo").getByRole("button", { name: "Eliminar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sí", exact: true }).click();
  // El lote 11 lo usa además AGEDYS (uat/datos/preparacion-busqueda.sql, P4): el aviso dice los dos motivos.
  await expect(lista(page, "lo").getByRole("alert")).toHaveText(
    `${mensajeDerivados} Este expediente se usa en otras aplicaciones y no se puede eliminar: AGEDYS (1 fila). Este expediente está vinculado a los DPDs: DPD-UAT-0011-A`,
  );
  await expect(filaId(page, "lo", 11)).toBeVisible();
  await foto(page, "BU29", "rechaza-eliminar-lote-con-derivados");
});

test(titulo("BU30"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  // EXP-2026-0140 lo usan AGEDYS (dos DPD) y HPS (un usuario): uat/datos/preparacion-busqueda.sql, P3.
  await filaId(page, "am", 140).click();
  await barra(page, "am").getByRole("button", { name: "Eliminar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sí", exact: true }).click();
  const alerta = lista(page, "am").getByRole("alert");
  await expect(alerta).toContainText(
    "Este expediente se usa en otras aplicaciones y no se puede eliminar: AGEDYS (2 filas) y HPS (1 fila).",
  );
  await expect(alerta).toContainText("Este expediente está vinculado a los DPDs:");
  await expect(alerta).toContainText("DPD-UAT-0140-A");
  await expect(alerta).toContainText("DPD-UAT-0140-B");
  await expect(alerta).toContainText("Este expediente está en uso por usuarios de HPS:");
  await expect(alerta).toContainText("Usuaria Hps 01");
  await expect(filaId(page, "am", 140)).toBeVisible();
  await foto(page, "BU30", "rechaza-eliminar-expediente-en-uso");
});

test(`${titulo("U70")} [EXP-124/convertir-a-acuerdo-marco]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "am", 100).click();
  await barra(page, "am").getByRole("button", { name: "Cambiar Tipo" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByLabel("Tipo actual")).toHaveValue("Expediente individual");
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("acuerdo-marco");
  await expect(dialogo.getByLabel("ID padre")).toBeDisabled();
  await foto(page, "U70", "dialogo-convertir-a-am");

  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.locator(".ct-ok")).toHaveText("Tipo cambiado: ahora es un Acuerdo Marco.");
  await expect(filaId(page, "am", 100)).toBeVisible();
  await foto(page, "U70", "convertido-a-am");

  await abrirFicha(page, 100);
  await expect(valorCampo(page, "Tipo")).toHaveText("Acuerdo Marco");
  await foto(page, "U70", "ficha-acuerdo-marco");
});

test(`${titulo("U71")} [EXP-127/convertir-a-expediente-independiente]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await filaId(page, "lo", 16).click();
  await barra(page, "lo").getByRole("button", { name: "Cambiar Tipo" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByLabel("Tipo actual")).toHaveValue("Lote");
  await dialogo.getByLabel("Tipo", { exact: true }).selectOption("independiente");
  await expect(dialogo.getByLabel("ID padre")).toBeDisabled();
  await foto(page, "U71", "dialogo-convertir-a-independiente");

  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.locator(".ct-ok")).toHaveText(
    "Tipo cambiado: ahora es un Expediente individual.",
  );
  await expect(filaId(page, "am", 16)).toBeVisible();
  await foto(page, "U71", "convertido-a-independiente");

  await abrirFicha(page, 16);
  await expect(valorCampo(page, "Tipo")).toHaveText("Expediente individual");
  await foto(page, "U71", "ficha-expediente-individual");
});

test(titulo("BU41"), async ({ page }) => {
  aplicarPreparacion("preparacion-busqueda-propio-padre.sql");
  await iniciarSesion(page, "tramitadora");

  // La ficha del Acuerdo Marco no se guarda, y dice el camino que siguen los pasos de abajo.
  await page.goto("/expedientes/9451");
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Observaciones").fill("UAT BU41");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Un Acuerdo Marco no puede tener padre. Para quitárselo, en la búsqueda pulse «Cambiar Tipo» y elija «Convertir a Expediente Independiente»; después, repítalo con «Convertir a Acuerdo Marco».",
  );
  await foto(page, "BU41", "ficha-dice-como-quitar-el-padre");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();

  await abrirBusqueda(page);
  const kw = page.getByLabel("Palabra clave");
  await kw.fill("figura como su propio padre");
  await kw.press("Enter");
  await expect(lista(page, "am").locator("tbody tr")).toHaveCount(1);
  await expect(lista(page, "lo").locator("tbody tr")).toHaveCount(1);

  const convertir = async (
    idLista: "am" | "lo",
    id: number,
    opcion: string,
    padre: string | null,
    hecho: string,
  ) => {
    await filaId(page, idLista, id).click();
    await barra(page, idLista).getByRole("button", { name: "Cambiar Tipo" }).click();
    const dialogo = page.getByRole("dialog");
    await dialogo.getByLabel("Tipo", { exact: true }).selectOption({ label: opcion });
    if (padre !== null) await dialogo.getByLabel("ID padre").fill(padre);
    await foto(page, "BU41", `dialogo-${id}`);
    await dialogo.getByRole("button", { name: "Registrar" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.locator(".ct-ok")).toHaveText(`Tipo cambiado: ahora es un ${hecho}.`);
  };
  await convertir(
    "am",
    9451,
    "Convertir a Expediente Independiente",
    null,
    "Expediente individual",
  );
  await convertir("am", 9451, "Convertir a Acuerdo Marco", null, "Acuerdo Marco");
  await convertir("lo", 9452, "Convertir a Lote de Acuerdo Marco", "9451", "Lote");
  await foto(page, "BU41", "corregidos");

  const reg = new Registro("BU41");
  expect(
    psql(
      reg,
      "SELECT idexpediente, idexpedientepadre, esam, eslote, esbasado, esexpediente, tipo FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (9451, 9452) ORDER BY idexpediente",
    ).filas,
  ).toEqual([
    ["9451", "", "Sí", "No", "No", "No", "Acuerdo Marco"],
    ["9452", "9451", "No", "Sí", "No", "No", "Lote"],
  ]);
});
