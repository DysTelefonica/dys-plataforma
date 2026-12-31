import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { captura, elegirSinRepintar, test, titulo } from "./ayudas.js";

// La semilla: la auditoría 1, interna, con las NC 1 a 3, y la 2, externa, con las NC 4 y 5.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const ADMINISTRADOR = {
  permisos: { EsUsuarioAdministrador: true },
  cambios: { sub: "5", nombre: "Persona Prueba05" },
};
const TECNICO = {
  permisos: { EsUsuarioTecnico: true },
  cambios: { sub: "1", nombre: "Persona Prueba01" },
};

const filas = (p: Page) => p.locator("tbody tr");
const cuenta = (p: Page) => p.locator("main").getByRole("status");
const campo = (p: Page, etiqueta: string) =>
  p.getByRole("region", { name: "Filtros" }).getByLabel(etiqueta, { exact: true });
const chips = (p: Page) =>
  p.getByRole("list", { name: "Filtros aplicados" }).getByRole("button", {
    name: /^Quitar el filtro/,
  });
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
/** Las que salen, por el número de su descripción. */
const salen = (p: Page, ids: number[]) =>
  expect
    .poll(async () =>
      (await filas(p).allTextContents())
        .map((t) => Number(/auditoría (\d+)\./.exec(t)?.[1]))
        .sort(),
    )
    .toEqual(ids);

test(titulo("AU01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/`);
  await p.getByRole("navigation").getByRole("link", { name: "Buscar auditorías" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await expect(filas(p).nth(0)).toContainText(
    /^\d{4}_Externa.*Ver \(2\)Añadir.*NingunoAñadirEditarEliminar$/,
  );
  await expect(filas(p).nth(1)).toContainText(
    /^\d{4}_Interna.*Ver \(3\)Añadir.*Ver \(1\)EditarEliminar$/,
  );
  await captura(p, "AU01", "-a-todas");
  await p.getByRole("link", { name: /^Ver \(1\) documentos de/ }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText(/^\d{4}_Interna$/);
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Documento de prueba 1", exact: true }).click(),
  ]);
  expect(descarga.suggestedFilename()).toBe("AU_01.pdf");
  expect(readFileSync(await descarga.path(), "utf8")).toBe("De la auditoría");
  await captura(p, "AU01", "-c-documentos");
  await p.getByRole("link", { name: "Volver a las auditorías" }).click();
  await campo(p, "Tipo").selectOption("Interna");
  await expect(cuenta(p)).toHaveText("1 auditoría");
  await p.reload();
  await expect(campo(p, "Tipo")).toHaveValue("Interna");
  await expect(cuenta(p)).toHaveText("1 auditoría");
  await p.goto(`${url}/nc/auditorias?anio=1999`);
  await expect(p.getByRole("heading", { name: "Ninguna auditoría cumple" })).toBeVisible();
  await p.getByRole("button", { name: "Quitar los filtros" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await p.getByRole("link", { name: /^Ver \(3\) no conformidades de/ }).click();
  await salen(p, [1, 2, 3]);
  await expect(chips(p)).toHaveText([/^Auditoría: \d{4}_Interna$/]);
  await captura(p, "AU01", "-b-sus-no-conformidades");
});

test(titulo("AU02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.goto(`${url}/nc/`);
  await p.getByRole("navigation").getByRole("link", { name: "Buscar NC auditorías" }).click();
  await p.getByRole("button", { name: /^Quitar el filtro Responsable/ }).click();
  await salen(p, [1, 5]);
  await expect(chips(p)).toHaveText(["Estado: Abiertas"]);
  await expect(cuenta(p)).toHaveText(
    "2 no conformidades Hay 3 más en otros estados. Buscar en todos",
  );
  await expect(p.getByRole("columnheader")).toHaveText([
    "Auditoría y número",
    "Descripción",
    "Tipo↑",
    "Responsable",
    "Estado",
    "Apertura",
    "Cierre",
  ]);
  await captura(p, "AU02", "-a-abiertas");
  await p.getByRole("link", { name: "Buscar en todos" }).click();
  await salen(p, [1, 2, 3, 4, 5]);
  await p.getByRole("columnheader", { name: "Tipo" }).getByRole("button").click();
  await expect(filas(p).nth(0)).toContainText("No conformidad");
  await captura(p, "AU02", "-b-todas-por-tipo");
  // «Actualizar» vuelve a pedir la lista tal como está (D-03).
  await Promise.all([
    p.waitForResponse((r) => /\/api\/nc-auditoria(\?|$)/.test(r.url())),
    p.getByRole("button", { name: "Actualizar" }).click(),
  ]);
  await salen(p, [1, 2, 3, 4, 5]);
});

test(titulo("AU03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const casos: [string, string, number[]][] = [
    ["Descripción, causa, acciones o tareas", "Tarea de prueba 2", [1]],
    ["Estado", "Cerrada", [2, 4]],
    ["Responsable de implantación", "Persona Prueba03", [2]],
    ["Descripción", "descripción de prueba de la nc de auditoría 4.", [4]],
    ["Tipo", "Observación", [2, 5]],
    ["Con control de eficacia", "Sí", [4]],
    ["Control de eficacia relleno", "No", [1, 2, 3, 5]],
  ];
  for (const [etiqueta, valor, ids] of casos) {
    await p.goto(`${url}/nc/nc-auditoria?estado=todos`);
    await p.getByRole("button", { name: "Más filtros" }).click();
    const control = campo(p, etiqueta);
    if ((await control.evaluate((e) => e.tagName)) === "SELECT") await control.selectOption(valor);
    else await control.fill(valor);
    await salen(p, ids);
    await p.reload();
    await expect(chips(p)).toHaveText([`${etiqueta}: ${valor}`]);
    await salen(p, ids);
    // Las personas van por su identificador.
    expect(p.url()).not.toContain("Persona");
  }
  await captura(p, "AU03");
  // Cambiar la auditoría vacía el estado, como en el Access.
  await p.goto(`${url}/nc/nc-auditoria?estado=Abiertas`);
  await salen(p, [1, 5]);
  await campo(p, "Auditoría").selectOption({ index: 1 });
  await expect(campo(p, "Estado")).toHaveValue("");
  await expect(chips(p)).toHaveCount(1);
});

test(titulo("AU04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  for (const ruta of ["auditorias", "nc-auditoria"]) {
    await p.goto(`${url}/nc/${ruta}`);
    await expect(p.getByRole("alert")).toHaveText(
      "Las auditorías solo las ven Calidad y los administradores.",
    );
    expect((await p.request.get(`${url}/nc/api/${ruta}`)).status()).toBe(403);
  }
  await expect(p.getByRole("link", { name: /auditorías/ })).toHaveCount(0);
  await captura(p, "AU04");
});

test(titulo("AU05"), async ({ page: p, abrir, abrirConBase }) => {
  const sinBase = await abrir(CALIDAD);
  for (const ruta of ["auditorias", "nc-auditoria"]) {
    await p.goto(`${sinBase.url}/nc/${ruta}`);
    await expect(p.getByRole("alert")).toContainText("Las auditorías no están disponibles");
  }
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/auditorias?tipo=Otra`);
  await expect(p.getByRole("alert")).toContainText("La dirección no es válida.");
  await p.getByRole("link", { name: "Ver todas las auditorías" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await p.route("**/api/auditorias?tipo=Externa", (r) => r.abort());
  await campo(p, "Tipo").selectOption("Externa");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar las auditorías.");
  await p.unroute("**/api/auditorias?tipo=Externa");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(cuenta(p)).toHaveText("1 auditoría");
});

test(titulo("AU06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.setViewportSize({ width: 390, height: 800 });
  for (const [ruta, filtro] of [
    ["auditorias", ""],
    ["nc-auditoria", "?estado=Abiertas"],
  ]) {
    await p.goto(`${url}/nc/${ruta}${filtro}`);
    await expect(filas(p)).toHaveCount(2);
    await sinDesplazamiento(p, 390);
    await captura(p, "AU06", `-${ruta}`);
  }
});

const pestana = (p: Page, nombre: string) => p.getByRole("tab", { name: nombre });
const panel = (p: Page) => p.getByRole("tabpanel");

test(titulo("AU07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const lista = `${url}/nc/nc-auditoria?tipo=NC&sort=auditoria`;
  await p.goto(lista);
  await salen(p, [1, 4]);
  await p.getByRole("link", { name: /_Interna · 1$/ }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText(/^\d{4}_Interna · 1$/);
  expect(p.url()).toBe(`${url}/nc/nc-auditoria/1`);
  await expect(p.getByRole("tab")).toHaveText([
    "General",
    "Acciones y tareas (1)",
    "Control de eficacia",
    "Replanificaciones (1)",
    "Notas",
    "Documentos (2)",
  ]);
  for (const texto of ["No conformidad", "Punto de prueba 1", "Persona Prueba02", "Sin cerrar"]) {
    await expect(panel(p).getByText(texto, { exact: true })).toBeVisible();
  }
  await captura(p, "AU07", "-a-general");
  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p).getByRole("row", { name: /^1\.2 Tarea de prueba 2/ })).toContainText(
    "Persona Prueba02",
  );
  await panel(p)
    .getByRole("button", { name: "Notas, documentos e historial (1 documento)" })
    .click();
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    panel(p)
      .getByRole("button", { name: /^Documento de prueba 3 / })
      .click(),
  ]);
  expect(descarga.suggestedFilename()).toBe("AR01_01.pdf");
  expect(readFileSync(await descarga.path(), "utf8")).toBe("Fichero inventado de auditoría");
  await captura(p, "AU07", "-b-acciones");
  await pestana(p, "Replanificaciones").click();
  await expect(panel(p)).toContainText("Replanificación de prueba.");
  await pestana(p, "Notas").click();
  await expect(panel(p).getByRole("textbox", { name: "Nota" })).toHaveValue(
    "Nota de prueba de la NC de auditoría 1.",
  );
  await pestana(p, "Documentos").click();
  await expect(panel(p).locator("tbody tr")).toHaveCount(2);
  await p.getByRole("button", { name: "Historial", exact: true }).click();
  await expect(p.getByRole("region", { name: "Historial de la no conformidad" })).toContainText(
    "No hay cambios registrados.",
  );
  await p.getByRole("link", { name: "Volver a los resultados" }).click();
  await salen(p, [1, 4]);
  expect(p.url()).toBe(lista);
});

test(titulo("AU08"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/nc-auditoria/2`);
  await expect(panel(p).getByText("Motivo de que no requiera acción correctiva")).toBeVisible();
  await captura(p, "AU08", "-a-sin-accion");
  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p)).toContainText("no se pueden añadir ni cambiar.");
  await expect(panel(p)).toContainText("No tiene acciones correctivas.");
  await pestana(p, "Control de eficacia").click();
  await expect(panel(p)).toHaveText(
    "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General».",
  );
  await p.goto(`${url}/nc/nc-auditoria/999`);
  await expect(p.getByRole("alert")).toHaveText("Esa no conformidad no existe o ya no está.");
  await p.setViewportSize({ width: 390, height: 800 });
  await p.goto(`${url}/nc/nc-auditoria/1`);
  await pestana(p, "Acciones y tareas").click();
  await sinDesplazamiento(p, 390);
  await captura(p, "AU08", "-b-390");
  const tecnico = await abrirConBase(TECNICO);
  await p.goto(`${tecnico.url}/nc/nc-auditoria/1`);
  await expect(p.getByRole("alert")).toHaveText(
    "Las auditorías solo las ven Calidad y los administradores.",
  );
});

test(titulo("AU09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/auditorias`);
  await expect(campo(p, "Año")).toBeVisible();
  const [anio, tipo] = await elegirSinRepintar(p, ["anio", "tipo"]);
  await expect(campo(p, "Tipo")).toHaveValue(String(tipo));
  await expect(campo(p, "Año")).toHaveValue(String(anio));
  await captura(p, "AU09");
});

test(titulo("AU10"), async ({ page: p, abrirConBase }) => {
  // La 2 es responsable de alguna, pero no es de Calidad: no está en la lista.
  const { url } = await abrirConBase({
    ...ADMINISTRADOR,
    cambios: { sub: "2", nombre: "Persona Prueba02" },
  });
  await p.goto(`${url}/nc/`);
  await p.getByRole("navigation").getByRole("link", { name: "Buscar NC auditorías" }).click();
  await expect(chips(p)).toHaveText([
    "Estado: Abiertas",
    "Responsable de implantación: Persona Prueba02",
  ]);
  await expect(campo(p, "Responsable de implantación")).toHaveValue("2");
  await salen(p, [1, 5]);
  await captura(p, "AU10", "-a-claro");
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "AU10", "-b-oscuro");
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await captura(p, "AU10", "-c-390");
  await p.getByRole("button", { name: "Quitar todos", exact: true }).click();
  await salen(p, [1, 2, 3, 4, 5]);
  await p.reload();
  await salen(p, [1, 2, 3, 4, 5]);
  await p.goto(`${url}/nc/nc-auditoria?responsable=3`);
  await salen(p, [2]);
  await expect(chips(p)).toHaveText(["Responsable de implantación: Persona Prueba03"]);
});
