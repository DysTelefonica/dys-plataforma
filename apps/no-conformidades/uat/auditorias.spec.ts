import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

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
  await p.getByRole("link", { name: "Buscar auditorías" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await expect(filas(p).nth(0)).toContainText(/^\d{4}_ExternaExterna.*Ver las 20$/);
  await expect(filas(p).nth(1)).toContainText(/^\d{4}_InternaInterna.*Ver las 31$/);
  await captura(p, "AU01", "-a-todas");
  await campo(p, "Tipo").selectOption("Interna");
  await expect(cuenta(p)).toHaveText("1 auditoría");
  await p.reload();
  await expect(campo(p, "Tipo")).toHaveValue("Interna");
  await expect(cuenta(p)).toHaveText("1 auditoría");
  await p.goto(`${url}/nc/auditorias?anio=1999`);
  await expect(p.getByRole("heading", { name: "Ninguna auditoría cumple" })).toBeVisible();
  await p.getByRole("button", { name: "Quitar los filtros" }).click();
  await expect(cuenta(p)).toHaveText("2 auditorías");
  await p.getByRole("link", { name: /^Ver las 3 de/ }).click();
  await salen(p, [1, 2, 3]);
  await expect(chips(p)).toHaveText([/^Auditoría: \d{4}_Interna$/]);
  await captura(p, "AU01", "-b-sus-no-conformidades");
});

test(titulo("AU02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.goto(`${url}/nc/`);
  await p.getByRole("link", { name: "Buscar NC auditorías" }).click();
  await salen(p, [1, 5]);
  await expect(chips(p)).toHaveText(["Estado: Abiertas"]);
  await expect(cuenta(p)).toHaveText(
    "2 no conformidades Hay 3 más en otros estados. Buscar en todos",
  );
  await expect(p.getByRole("columnheader")).toHaveText([
    "Auditoría y número",
    "Descripción",
    "Tipo",
    "Responsable",
    "Estado",
    "Apertura↓",
    "Cierre",
  ]);
  await captura(p, "AU02", "-a-abiertas");
  await p.getByRole("link", { name: "Buscar en todos" }).click();
  await salen(p, [1, 2, 3, 4, 5]);
  await p.getByRole("columnheader", { name: "Tipo" }).getByRole("button").click();
  await expect(filas(p).nth(0)).toContainText("No conformidad");
  await captura(p, "AU02", "-b-todas-por-tipo");
});

test(titulo("AU03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const casos: [string, string, number[]][] = [
    ["Descripción, causa, acciones o tareas", "Tarea de prueba 2", [1]],
    ["Estado", "Cerrada", [2, 4]],
    ["Responsable de implantación", "Persona Prueba02", [1, 2, 3, 4, 5]],
    ["Descripción", "descripcion de prueba de la nc de auditoria 4.", [4]],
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
  for (const ruta of ["auditorias", "nc-auditoria"]) {
    await p.goto(`${url}/nc/${ruta}`);
    await expect(filas(p)).toHaveCount(2);
    await sinDesplazamiento(p, 390);
    await captura(p, "AU06", `-${ruta}`);
  }
});
