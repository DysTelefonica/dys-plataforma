import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { captura, test, testDeFicha, titulo } from "./ayudas.js";

// Las NC son las de la semilla.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const TECNICO = {
  permisos: { EsUsuarioTecnico: true },
  cambios: { sub: "1", nombre: "Persona Prueba01" },
};

const codigo = (p: Page, texto: string) => p.getByRole("heading", { level: 1, name: texto });
const pestana = (p: Page, nombre: string) => p.getByRole("tab", { name: nombre });
const panel = (p: Page) => p.getByRole("tabpanel");
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

test(titulo("FI01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/4`);
  await expect(codigo(p, "NC0004")).toBeVisible();
  await expect(p.getByRole("tab")).toHaveText([
    "General",
    "Acciones y tareas (2)",
    "Control de eficacia",
    "Replanificaciones (2)",
    "Notas",
    "Documentos (2)",
  ]);
  for (const texto of [
    "PRUEBA UNO (EXP-PRUEBA-01)",
    "Jurídica Prueba A",
    "Tipo de prueba 2",
    "Telefónica",
    "Persona Prueba03",
    "Persona Prueba01",
    "Causa de prueba.",
    "R001 Riesgo de prueba R001, R002 Riesgo de prueba R002",
    "Sin cerrar",
  ]) {
    await expect(panel(p).getByText(texto, { exact: true })).toBeVisible();
  }
  await captura(p, "FI01", "-a-general");

  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  await expect(panel(p).getByRole("row", { name: /^1\.1 Tarea de prueba 1/ })).toContainText(
    "Finalizada",
  );
  await expect(panel(p).getByRole("row", { name: /^1\.2 Tarea de prueba 2/ })).toContainText(
    "PendienteActiva",
  );
  await captura(p, "FI01", "-b-acciones");
  await pestana(p, "Control de eficacia").click();
  await expect(p.getByLabel("Fecha del control")).toHaveValue("");
  await captura(p, "FI01", "-c-eficacia");
  await pestana(p, "Replanificaciones").click();
  await expect(panel(p).getByRole("row", { name: /^2\.1 Tarea de prueba 1/ })).toHaveCount(2);
  await captura(p, "FI01", "-d-replanificaciones");
  await pestana(p, "Notas").click();
  await expect(p.getByLabel("Nota", { exact: true })).toHaveValue("Nota de prueba de la NC 4.");
  await captura(p, "FI01", "-e-notas");
  await pestana(p, "Documentos").click();
  await expect(panel(p).locator("tbody tr")).toHaveText([
    /^Documento de prueba 1 No conformidadNC0004_01\.pdf/,
    /^Documento de prueba 2 Tarea 1\.1NC0004_AR0411_01\.pdf/,
  ]);
  await captura(p, "FI01", "-f-documentos");
});

test(titulo("FI02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/16`);
  await expect(codigo(p, "NC0016")).toBeVisible();
  const aviso = p.locator("main .note.amb");
  await expect(aviso).toContainText(
    "Vinculada a NC0007, cuyo estado es: En ejecución fuera de plazo",
  );
  await expect(p.locator("main .ph .badge").first()).toHaveText("En ejecución fuera de plazo");
  await captura(p, "FI02", "-a-vinculada");
  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p).getByRole("link", { name: "NC0007" })).toBeVisible();
  await pestana(p, "Notas").click();
  await expect(panel(p)).toContainText("Nota de prueba de la NC 7.");
  await aviso.getByRole("link", { name: "NC0007" }).click();
  await expect(codigo(p, "NC0007")).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await expect(pestana(p, "General")).toHaveAttribute("aria-selected", "true");
  await captura(p, "FI02", "-b-original");
});

test(titulo("FI03"), async ({ page: p, abrirConBase }) => {
  const botones = p.locator("main .ph button");
  const deCalidad = await abrirConBase(CALIDAD);
  await p.goto(`${deCalidad.url}/nc/proyecto/15`);
  await expect(p.getByText("Borrada. Motivo: Alta de prueba duplicada.")).toBeVisible();
  await expect(botones).toHaveText(["Historial", "Informe Word", "Enviar por correo", "Habilitar"]);
  await captura(p, "FI03", "-a-calidad");

  const deTecnico = await abrirConBase(TECNICO);
  const respuesta = p.waitForResponse((r) => r.url().endsWith("/api/nc-proyecto/15"));
  await p.goto(`${deTecnico.url}/nc/proyecto/15`);
  expect(await (await respuesta).text()).not.toContain("duplicada");
  await expect(codigo(p, "NC0015")).toBeVisible();
  await expect(p.getByText("Motivo:")).toHaveCount(0);
  await expect(botones).toHaveText(["Informe Word"]);
  await captura(p, "FI03", "-b-tecnico");
});

test(titulo("FI04"), async ({ page: p, abrirConBase }) => {
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/proyecto/8`);
  // A un técnico el Access no le cierra ninguna.
  await expect(pestana(p, "Control de eficacia")).toBeVisible();
  await p.goto(`${(await abrirConBase(CALIDAD)).url}/nc/proyecto/8`);
  await expect(panel(p).getByText("Motivo de prueba.", { exact: true })).toBeVisible();
  await expect(pestana(p, "Control de eficacia")).toHaveCount(0);
  await captura(p, "FI04");
});

test(titulo("FI05"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const id of ["999", "algo"]) {
    await p.goto(`${url}/nc/proyecto/${id}`);
    await expect(p.getByRole("alert")).toHaveText("Esa no conformidad no existe o ya no está.");
  }
  await captura(p, "FI05", "-a-no-existe");
  await p.route("**/api/nc-proyecto/4", (r) => r.abort());
  await p.goto(`${url}/nc/proyecto/4`);
  await expect(p.getByRole("alert")).toContainText("No se ha podido cargar la no conformidad.");
  await captura(p, "FI05", "-b-fallo");
  await p.unroute("**/api/nc-proyecto/4");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(codigo(p, "NC0004")).toBeVisible();
});

test(titulo("FI06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/4`);
  await pestana(p, "General").focus();
  await p.keyboard.press("ArrowLeft");
  await expect(pestana(p, "Documentos")).toBeFocused();
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  await expect(pestana(p, "Acciones y tareas")).toBeFocused();
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 800 });
    for (const nombre of ["General", "Acciones y tareas", "Replanificaciones", "Documentos"]) {
      await pestana(p, nombre).click();
      await sinDesplazamiento(p, ancho);
    }
    await pestana(p, "Acciones y tareas").click();
    await captura(p, "FI06", `-${ancho}`);
  }
});

test(titulo("FI07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto/4`);
  await pestana(p, "Acciones y tareas").click();
  const boton = (texto: string) => panel(p).getByRole("button", { name: texto, exact: true });
  const primera = boton("Notas, documentos e historial (1 documento)");
  const segunda = boton("Notas, documentos e historial (1 nota)");
  await primera.click();
  await segunda.click();
  await expect(primera).toHaveAttribute("aria-expanded", "true");
  await expect(panel(p).getByText("Documento de prueba 2 NC0004_AR0411_01.pdf")).toBeVisible();
  await expect(panel(p).getByText("Nota de prueba de la tarea 412.")).toBeVisible();
  await expect(panel(p).getByText("No hay cambios registrados.")).toHaveCount(2);
  await captura(p, "FI07", "-a-dos-tareas");
  await primera.click();
  await expect(panel(p).getByText("Documento de prueba 2 NC0004_AR0411_01.pdf")).toHaveCount(0);

  await p.goto(`${url}/nc/proyecto/7`);
  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p).getByRole("article").getByText("Pendiente de replanificar")).toHaveCount(2);
  await boton("Notas e historial (1 cambio)").press("Enter");
  await boton("Notas, documentos e historial (1 cambio)").press("Enter");
  await expect(panel(p).getByText("Alta de la acción de prueba")).toBeVisible();
  await expect(panel(p).getByText("Dato tres")).toBeVisible();
  await captura(p, "FI07", "-b-accion-y-tarea");
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await captura(p, "FI07", "-c-390");
});

test(titulo("FI08"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const historial = p.getByRole("region", { name: "Historial de la no conformidad" });
  await p.route("**/7/historial", (r) => r.abort());
  await p.goto(`${url}/nc/proyecto/7`);
  await p.getByRole("button", { name: "Historial", exact: true }).click();
  await expect(historial.getByRole("alert")).toContainText("No se ha podido cargar el historial.");
  await p.unroute("**/7/historial");
  await historial.getByRole("button", { name: "Reintentar" }).click();
  await expect(historial.locator("ol > li")).toHaveText([
    /^Alta de prueba\d{2}\/\d{2}\/\d{4} 09:30 · Persona Prueba03Dato unoDato dos$/,
    /^Cambio de prueba\d{2}\/\d{2}\/\d{4} 09:30 · Persona Prueba03$/,
  ]);
  await captura(p, "FI08");
  await p.goto(`${url}/nc/proyecto/1`);
  await p.getByRole("button", { name: "Historial", exact: true }).click();
  await expect(historial).toContainText("No hay cambios registrados.");
});

test(titulo("FI09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto/4`);
  await pestana(p, "Documentos").click();
  const boton = (n: number) =>
    panel(p).getByRole("button", { name: `Documento de prueba ${n}`, exact: true });
  const [descarga] = await Promise.all([p.waitForEvent("download"), boton(1).click()]);
  expect(descarga.suggestedFilename()).toBe("NC0004_01.pdf");
  expect(readFileSync(await descarga.path(), "utf8")).toBe("Fichero inventado");
  await expect(p.getByRole("alert")).toHaveCount(0);
  await boton(2).click();
  await expect(panel(p).getByRole("alert")).toHaveText(
    "El fichero de este documento no está en la carpeta de anexos.",
  );
  await captura(p, "FI09");
});

test(titulo("FI10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/7`);
  await expect(p.getByRole("tab")).toHaveText([
    "General",
    "Acciones y tareas (1) Por completar",
    /^Replanificaciones/,
    "Notas",
    /^Documentos/,
  ]);
  await pestana(p, "Acciones y tareas").click();
  await captura(p, "FI10", "-a-por-completar");
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/proyecto/7`);
  await expect(codigo(p, "NC0007")).toBeVisible();
  await expect(p.getByText("Por completar")).toHaveCount(0);

  await p.goto(`${url}/nc/proyecto/4`);
  await expect(p.getByText("Por completar")).toHaveCount(0);
  await pestana(p, "Acciones y tareas").click();
  const tareas = () => panel(p).getByRole("article").nth(1).locator("tbody b").allTextContents();
  await expect(panel(p).getByLabel("Ordenar acciones por")).toHaveValue("numero");
  expect(await tareas()).toEqual(["2.1", "2.2"]);
  // La 2.2 no tiene fechas, y el Access pone esas delante.
  await panel(p).getByLabel("Ordenar tareas por").selectOption("Fecha de inicio");
  expect(await tareas()).toEqual(["2.2", "2.1"]);
  await captura(p, "FI10", "-b-orden");
  await p.setViewportSize({ width: 390, height: 800 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(p, "FI10", "-c-390");
});

testDeFicha(titulo("FI11"), async ({ page: p, abrirConBase, enLaBase }) => {
  await enLaBase(`INSERT INTO gestion_riesgos_legacy.tbriesgos
    (idriesgo, idedicion, codigoriesgo, codigounico, descripcion, fecharetirado) VALUES
    (41, 2, 'R003', 'P41', 'Riesgo 41', now()), (42, 2, '', 'P42', 'Riesgo 42', NULL);
    INSERT INTO gestion_riesgos_legacy.tbriesgosnc (id, idnc, idriesgo)
    VALUES (41, 6, 1), (42, 6, 2), (43, 6, 41)`);
  const { url } = await abrirConBase(CALIDAD);
  const boton = p.getByRole("button", { name: "Ver los riesgos del expediente" });
  const ventana = p.getByRole("dialog", { name: "Riesgos del expediente" });
  const suyos = panel(p).getByText("R001 Riesgo de prueba R001");
  await p.goto(`${url}/nc/proyecto/6`);
  const deAntes = "No es de la última edición del expediente";
  await expect(suyos).toHaveText(
    `R001 Riesgo de prueba R001 ${deAntes}, R001 Riesgo de prueba R001, R003 Riesgo 41 Retirado`,
  );
  await boton.press("Enter");
  await expect(ventana.getByRole("listitem")).toHaveText([
    "Sin código Riesgo 42",
    "R001 Riesgo de prueba R001 Asociado",
    "R002 Riesgo de prueba R002",
    `R001 Riesgo de prueba R001 Asociado ${deAntes}`,
    "R003 Riesgo 41 Asociado Retirado",
  ]);
  await expect(ventana.locator("button, input")).toHaveText(["Cerrar"]);
  await expect(ventana.getByRole("button")).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(p.locator("main :focus:not(dialog *)")).toHaveCount(0);
  await captura(p, "FI11", "-a-riesgos");
  await p.setViewportSize({ width: 390, height: 800 });
  expect(await ventana.locator(".db").evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "FI11", "-b-390-oscuro");
  await p.keyboard.press("Escape");
  await expect(boton).toBeFocused();
  await sinDesplazamiento(p, 390);
  await captura(p, "FI11", "-c-ficha-390-oscuro");

  const dice = async (id: number, texto: string) => {
    await p.goto(`${url}/nc/proyecto/${id}`);
    await boton.click();
    await expect(ventana.locator(".note")).toHaveText(texto);
  };
  await dice(16, "El expediente no tiene proyectos con ediciones en Gestión de Riesgos.");
  await enLaBase("UPDATE gestion_riesgos_legacy.tbriesgos SET fecharetirado = now()");
  await dice(6, "La última edición del expediente no tiene riesgos sin retirar.");
  await enLaBase(`UPDATE noconformidades_legacy.tbnoconformidades SET idexpediente = NULL
    WHERE idnoconformidad = 6`);
  await dice(6, "La no conformidad no tiene expediente.");
  await captura(p, "FI11", "-d-sin-expediente");

  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/proyecto/6`);
  await expect(suyos).toHaveText(
    "R001 Riesgo de prueba R001, R001 Riesgo de prueba R001, R003 Riesgo 41",
  );
  await expect(boton).toHaveCount(0);
  await captura(p, "FI11", "-e-tecnico");
});
