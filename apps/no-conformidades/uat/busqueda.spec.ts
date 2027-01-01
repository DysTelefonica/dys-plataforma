import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { TITULOS_ESTADO } from "../src/shared/estado.js";
import {
  captura,
  elegirSinRepintar,
  enDireccion,
  REGISTRO,
  RESULTADOS,
  test,
  titulo,
} from "./ayudas.js";

// Las personas y las NC son las de la semilla: NC 1 a 16; las 9, 13 y 16 son del segundo expediente.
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
const TODAS = Array.from({ length: 16 }, (_, i) => i + 1);
const ABIERTAS = [3, 4, 5, 6, 7, 16];
const PROPIAS = [3, 4, 5, 6, 7];

const cuenta = (p: Page) => p.locator("main").getByRole("status");
const PALABRA = "Descripción, causa, acciones o tareas";
const campo = (p: Page, etiqueta: string) =>
  p.getByRole("region", { name: "Filtros" }).getByLabel(etiqueta, { exact: true });
const filas = (p: Page) => p.locator("tbody tr");
const chips = (p: Page) =>
  p.getByRole("list", { name: "Filtros aplicados" }).getByRole("button", {
    name: /^Quitar el filtro/,
  });
const columna = (p: Page, i: number) => p.locator(`tbody tr td:nth-child(${i + 1})`);
const quitarTodos = (p: Page) => p.getByRole("button", { name: "Quitar todos", exact: true });

/** Los identificadores que hay en la lista, de menor a mayor. */
async function salen(p: Page, ids: number[]) {
  const texto = ids.length === 1 ? /^1 no conformidad(?!es)/ : `${ids.length} no conformidades`;
  await expect(cuenta(p)).toContainText(texto);
  await expect(filas(p)).toHaveCount(ids.length);
  const codigos = await columna(p, 0).allTextContents();
  expect(codigos.sort()).toEqual(ids.map((id) => `NC${String(id).padStart(4, "0")}`));
}
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

test(titulo("BU01"), async ({ page: p, abrirConBase }) => {
  for (const [papel, pase] of [
    ["administrador", ADMINISTRADOR],
    ["calidad", CALIDAD],
  ] as const) {
    const { url } = await abrirConBase(pase);
    await p.goto(`${url}/nc/`);
    await p.getByRole("navigation").getByRole("link", { name: "Buscar no conformidad" }).click();
    await salen(p, ABIERTAS);
    await expect(cuenta(p)).not.toContainText("jefe de proyecto");
    await expect(chips(p)).toHaveText(["Estado: Abiertas"]);
    await expect(columna(p, 0)).toHaveText([
      "NC0003",
      "NC0005",
      "NC0006",
      "NC0007",
      "NC0016",
      "NC0004",
    ]);
    await expect(p.locator("main .ph").getByRole("button")).toContainText(["Informe Word"]);
    await expect(p.locator("main .ph").getByRole("link", { name: "Nueva" })).toHaveAttribute(
      "href",
      "/nc/nueva",
    );
    await captura(p, "BU01", `-${papel}`);
  }
});

test(titulo("BU02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto`);
  await salen(p, PROPIAS);
  await expect(cuenta(p)).toHaveText(
    "5 no conformidades en las que usted es jefe de proyecto Ver las de todos Hay 8 más en otros estados. Buscar en todos",
  );
  await expect(chips(p)).toHaveText(["Estado: Abiertas", "Jefe de proyecto: Persona Prueba01"]);
  await expect(p.getByRole("button", { name: "Informe Word" })).toBeEnabled();
  await expect(p.locator("main .ph").getByRole("link", { name: "Nueva" })).toHaveCount(0);
  await captura(p, "BU02");
});

test(titulo("BU03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto`);
  await p.getByRole("link", { name: "Ver las de todos" }).click();
  await salen(p, ABIERTAS);
  await captura(p, "BU03", "-a-abiertas-de-todos");
  await p.getByRole("link", { name: "Buscar en todos" }).click();
  await salen(p, TODAS);
  await expect(cuenta(p)).toHaveText("16 no conformidades");
  await captura(p, "BU03", "-b-todas");
});

test(titulo("BU04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto`);
  await p.getByRole("button", { name: "Quitar el filtro Estado: Abiertas" }).click();
  await salen(
    p,
    TODAS.filter((id) => ![9, 13, 16].includes(id)),
  );
  await p.getByRole("button", { name: "Quitar el filtro Jefe de proyecto" }).click();
  await salen(p, TODAS);
  await expect(chips(p)).toHaveCount(0);
  await p.reload();
  await salen(p, TODAS);
  await expect(chips(p)).toHaveCount(0);
  await captura(p, "BU04", "-a-uno-a-uno-y-recargar");

  // El menú vuelve a empezar.
  await p.getByRole("navigation").getByRole("link", { name: "Buscar no conformidad" }).click();
  await salen(p, PROPIAS);
  await quitarTodos(p).click();
  await salen(p, TODAS);
  await p.reload();
  await salen(p, TODAS);
  await captura(p, "BU04", "-b-todos-y-recargar");
});

const EXPEDIENTE2 = "PRUEBA DOS (EXP-PRUEBA-02) · Expediente de prueba 2";
/** Etiqueta, valor y las que tienen que salir. */
const FILTROS: [string, string, number[]][] = [
  [PALABRA, "tarea de prueba 2", [3, 4]],
  ["Estado", "Abiertas", ABIERTAS],
  ["Expediente", EXPEDIENTE2, [9, 13, 16]],
  ["Responsable de Calidad", "Persona Prueba04", [9, 13, 16]],
  ["Código", "NC0004", [4]],
  ["Descripción", "de la nc 1", [1, 10, 11, 12, 13, 14, 15, 16]],
  ["Jefe de proyecto", "Persona Prueba02", [9, 13, 16]],
  ["Tipo", "Tipo de prueba 1", [1, 3, 5, 7, 9, 11, 13, 15, 16]],
  ["Jurídica", "Jurídica Prueba A|Jurídica Prueba B", [9, 13, 16]],
  ["Con control de eficacia", "Sí", [4, 9, 10, 11, 12, 13, 14]],
  ["Con control de eficacia", "No", [1, 2, 3, 5, 6, 7, 8, 15, 16]],
  ["Control de eficacia relleno", "Sí", [9, 10, 11, 13, 14]],
  ["Control de eficacia relleno", "No", [1, 2, 3, 4, 5, 6, 7, 8, 12, 15, 16]],
  ["Reg. cerrados", "Sí", [8, 9, 10, 11, 12, 13, 14]],
  ["Reg. cerrados", "No", [1, 2, 3, 4, 5, 6, 7, 15, 16]],
  ["Texto de las notas", "nota de prueba", [4, 7, 16]],
];
const ESTADOS: [keyof typeof TITULOS_ESTADO, number[]][] = [
  ["BORRADA", [15]],
  ["REGISTRADA", [1]],
  ["PLANIFICADA", [3]],
  ["ENEJECUCION", [4, 5, 6]],
  ["ENEJECUCIONFUERADEPLAZO", [7, 16]],
  ["ACSSINTAREAS", [2]],
  ["Cerrada", [8, 9]],
  ["CERRADAPTECE", [10, 11, 12]],
  ["CERRADAPTECECADUCADA", [13]],
  ["CERRADACENOCONFORME", [14]],
];

test(titulo("BU05"), async ({ page: p, abrirConBase }) => {
  test.setTimeout(120_000);
  const { url } = await abrirConBase(CALIDAD);
  const estados = ESTADOS.map(([e, ids]): [string, string, number[]] => [
    "Estado",
    TITULOS_ESTADO[e],
    ids,
  ]);
  for (const [i, [etiqueta, valor, ids]] of [...FILTROS, ...estados].entries()) {
    await p.goto(`${url}/nc/proyecto?estado=todos`);
    await p.getByRole("button", { name: "Más filtros" }).click();
    const control = campo(p, etiqueta);
    if ((await control.evaluate((e) => e.tagName)) === "SELECT") await control.selectOption(valor);
    else await control.fill(valor);
    await expect(chips(p)).toHaveText([`${etiqueta}: ${valor}`]);
    await salen(p, ids);
    if (i < FILTROS.length) await captura(p, "BU05", `-${String(i + 1).padStart(2, "0")}`);
    await p.reload();
    await expect(chips(p)).toHaveText([`${etiqueta}: ${valor}`]);
    await salen(p, ids);
    // Las personas van por su identificador, y «Detectado por» no se enseña.
    expect(p.url()).not.toContain("Persona");
    await expect(p.locator("main")).not.toContainText(/detectad/i);
  }
  // Todos a la vez, y las opciones de sí o no.
  await p.goto(`${url}/nc/proyecto?expediente=2&jefe=2&calidad=4&tipo=1&notas=nota`);
  await salen(p, [16]);
  await expect(chips(p)).toHaveCount(5);
  await p.getByRole("button", { name: "Más filtros" }).click();
  await expect(campo(p, "Con control de eficacia").getByRole("option")).toHaveText([
    "Cualquiera",
    "Sí",
    "No",
  ]);
  await captura(p, "BU05", "-combinados");
});

test(titulo("BU06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await salen(p, TODAS);
  const pedidas: string[] = [];
  let soltar = () => {};
  const retenida = new Promise<void>((r) => {
    soltar = r;
  });
  await p.route("**/nc/api/nc-proyecto?*", async (ruta) => {
    const q = new URL(ruta.request().url()).searchParams.get("q") ?? "";
    pedidas.push(q);
    if (q === "de la NC 1") await retenida;
    // La búsqueda anterior puede estar ya cancelada.
    await ruta.continue().catch(() => {});
  });
  const palabra = campo(p, PALABRA);
  await palabra.pressSequentially("de la NC 1", { delay: 40 });
  await expect(cuenta(p)).toHaveText("Buscando…");
  await expect.poll(() => pedidas).toEqual(["de la NC 1"]);
  await palabra.press("End");
  await palabra.press("Backspace");
  await palabra.pressSequentially("7.", { delay: 40 });
  await salen(p, [7]);
  soltar();
  await p.waitForTimeout(500);
  await salen(p, [7]);
  expect(pedidas).toEqual(["de la NC 1", "de la NC 7."]);
  await expect(palabra).toHaveValue("de la NC 7.");
  await captura(p, "BU06");
  // Con su espacio final a medio escribir, lo escrito no cambia solo.
  await palabra.fill("de la ");
  await salen(p, TODAS);
  await expect(palabra).toHaveValue("de la ");
  const registro = readFileSync(REGISTRO, "utf8");
  expect(registro).toContain("/api/nc-proyecto");
  expect(registro).not.toMatch(/de(\+|%20| )la(\+|%20| )NC/i);
});

test(titulo("BU07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  const cabecera = (nombre: string) => p.getByRole("columnheader", { name: nombre });
  await expect(cabecera("Apertura")).toHaveAttribute("aria-sort", "descending");
  const alfabeto = new Intl.Collator("es");
  const aIso = (t: string) => t.split("/").reverse().join("-");
  for (const [i, nombre] of [
    "Código",
    "Descripción",
    "Expediente",
    "Estado",
    "Apertura",
    "Cierre",
  ].entries()) {
    for (const [sentido, signo] of [
      ["ascending", 1],
      ["descending", -1],
    ] as const) {
      await cabecera(nombre).getByRole("button").click();
      await expect(cabecera(nombre)).toHaveAttribute("aria-sort", sentido);
      await expect(p.locator('th:not([aria-sort="none"])')).toHaveCount(1);
      await salen(p, TODAS);
      const vistos = (await columna(p, i).allTextContents()).map((t) =>
        i > 3 ? aIso(t) : t.replace(/Vinculada con.*/, ""),
      );
      // Sin fecha de cierre, siempre al final.
      const orden = [...vistos].sort((a, b) =>
        a && b ? signo * alfabeto.compare(a, b) : Number(!a) - Number(!b),
      );
      expect(vistos).toEqual(orden);
    }
    await captura(p, "BU07", `-${i + 1}`);
  }
});

test(titulo("BU08"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos&sort=codigo&dir=asc&size=5`);
  const rango = p.getByRole("navigation", { name: "Páginas" });
  const anterior = rango.getByRole("button", { name: "Anterior" });
  const siguiente = rango.getByRole("button", { name: "Siguiente" });
  const vistas: string[] = [];
  for (const texto of ["1 a 5 de 16", "6 a 10 de 16", "11 a 15 de 16", "16 a 16 de 16"]) {
    await expect(rango).toContainText(texto);
    await expect(p.locator(".anteriores")).toHaveCount(0);
    vistas.push(...(await columna(p, 0).allTextContents()));
    if (texto.startsWith("1 ")) await expect(anterior).toBeDisabled();
    if (texto.startsWith("16")) await expect(siguiente).toBeDisabled();
    else await siguiente.click();
  }
  expect(vistas).toEqual(TODAS.map((id) => `NC${String(id).padStart(4, "0")}`));
  await anterior.click();
  await expect(rango).toContainText("11 a 15 de 16");
  await expect(cuenta(p)).toBeFocused();
  await p.reload();
  await expect(rango).toContainText("11 a 15 de 16");
  await captura(p, "BU08", "-a-tercera");
  // Otro filtro u otro orden empiezan por la primera.
  await p.getByRole("columnheader", { name: "Código" }).getByRole("button").click();
  await expect(rango).toContainText("1 a 5 de 16");
  await p.goto(`${url}/nc/proyecto?estado=todos&size=5&page=40`);
  await expect(rango).toContainText("16 a 16 de 16");
  await captura(p, "BU08", "-b-ya-no-existe");
});

test(titulo("BU09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto`);
  await campo(p, PALABRA).fill("de la NC 1");
  await expect(cuenta(p)).toHaveText(
    "1 no conformidad Hay 7 más en otros estados. Buscar en todos",
  );
  await captura(p, "BU09", "-a-abiertas");
  await p.getByRole("link", { name: "Buscar en todos" }).click();
  await salen(p, [1, 10, 11, 12, 13, 14, 15, 16]);
  await expect(cuenta(p)).toHaveText("8 no conformidades");
  await expect(cuenta(p)).toBeFocused();
  await captura(p, "BU09", "-b-todos");
});

test(titulo("BU10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto`);
  await campo(p, PALABRA).fill("no existe");
  await expect(
    p.getByRole("heading", { name: "Ninguna no conformidad cumple esos filtros" }),
  ).toBeVisible();
  await expect(cuenta(p)).toContainText("0 no conformidades");
  await captura(p, "BU10", "-a-nada");
  await p.getByRole("button", { name: "Quitar todos los filtros" }).click();
  await salen(p, TODAS);
  await expect(campo(p, PALABRA)).toHaveValue("");
  await captura(p, "BU10", "-b-sin-filtros");
});

test(titulo("BU11"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  const lista = `${url}/nc/proyecto?estado=CERRADAPTECE&sort=codigo&dir=asc&page=2&size=2`;
  await p.goto(lista);
  await expect(columna(p, 0)).toHaveText(["NC0012"]);
  const abrirla = () => p.getByRole("link", { name: "NC0012" }).click();
  await abrirla();
  await expect(p.getByRole("heading", { name: "NC0012" })).toBeVisible();
  expect(p.url()).toBe(`${url}/nc/proyecto/12`);
  await captura(p, "BU11", "-a-ficha");
  await p.goBack();
  await expect(columna(p, 0)).toHaveText(["NC0012"]);
  expect(p.url()).toBe(lista);
  await abrirla();
  await p.reload();
  await p.getByRole("link", { name: "Volver a los resultados" }).click();
  await expect(columna(p, 0)).toHaveText(["NC0012"]);
  expect(p.url()).toBe(lista);
  await captura(p, "BU11", "-b-de-vuelta");

  // También desde la lista inicial, que no lleva nada en la dirección.
  await p.goto(`${url}/nc/proyecto`);
  await p.getByRole("link", { name: "NC0003" }).click();
  await p.goBack();
  await salen(p, PROPIAS);
});

test(titulo("BU12"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?q=prueba&estado=Cerrada&sort=cierre&dir=asc`);
  for (const _vez of ["al abrir", "al recargar"]) {
    await salen(p, [8, 9]);
    await expect(campo(p, PALABRA)).toHaveValue("prueba");
    await expect(campo(p, "Estado")).toHaveValue("Cerrada");
    await expect(columna(p, 0)).toHaveText(["NC0009", "NC0008"]);
    await p.reload();
  }
  await captura(p, "BU12", "-a-busqueda");
  await p.goto(`${url}/nc/proyecto/7`);
  await p.reload();
  await expect(p.getByRole("heading", { name: "NC0007" })).toBeVisible();
  await p.getByRole("link", { name: "Volver a los resultados" }).click();
  await salen(p, ABIERTAS);
  await p.goto(`${url}/nc/proyecto?estado=OTRO`);
  await expect(p.getByRole("alert")).toHaveText(
    "La dirección no es válida: se muestran los filtros con los que se empieza.",
  );
  await salen(p, ABIERTAS);
  await captura(p, "BU12", "-b-no-valida");
});

test(titulo("BU13"), async ({ page: p, abrirConBase }) => {
  await p.setViewportSize({ width: 360, height: 740 });
  for (const [papel, pase] of [
    ["calidad", CALIDAD],
    ["tecnico", TECNICO],
  ] as const) {
    const { url } = await abrirConBase(pase);
    await p.goto(`${url}/nc/proyecto`);
    await salen(p, papel === "calidad" ? ABIERTAS : PROPIAS);
    await sinDesplazamiento(p, 360);
    await captura(p.locator("main"), "BU13", `-${papel}`);
  }
  await p.getByRole("button", { name: "Más filtros" }).click();
  await sinDesplazamiento(p, 360);
  await captura(p.locator("main"), "BU13", "-mas-filtros");
  for (const e of await p
    .locator("main")
    .locator("button:visible, a:visible, select:visible, input:visible")
    .all()) {
    expect((await e.boundingBox())?.height, String(await e.textContent())).toBeGreaterThanOrEqual(
      44,
    );
  }
  await p.getByRole("button", { name: "Código" }).click();
  await expect(columna(p, 0).first()).toHaveText("NC0003");

  // Lo más largo que puede llegar, sin espacios por donde partirlo.
  await p.route("**/nc/api/nc-proyecto?*", async (ruta) => {
    const respuesta = await ruta.fetch();
    const datos = await respuesta.json();
    datos.items[0].descripcion = "Descripción".repeat(30);
    datos.items[0].expediente = "EXPEDIENTE-PRUEBA-".repeat(6);
    datos.items[0].estado = "CERRADAPTECECADUCADA";
    datos.items[0].cierre = "2026-01-31";
    await ruta.fulfill({ response: respuesta, json: datos });
  });
  await p.reload();
  await expect(p.getByText("DescripciónDescripción")).toBeVisible();
  await sinDesplazamiento(p, 360);
  await captura(p.locator("main"), "BU13", "-textos-largos");
  for (const ancho of [800, 1024, 1366]) {
    await p.setViewportSize({ width: ancho, height: 768 });
    await sinDesplazamiento(p, ancho);
    await captura(p, "BU13", `-ancho-${ancho}`);
  }
});

test(titulo("BU14"), async ({ page: p, abrirConBase }) => {
  const suplantacion = {
    actor_id_lanzadera: "5",
    actor_nombre: "Persona Prueba05",
    modo: "ver",
  };
  const { url } = await abrirConBase({
    ...TECNICO,
    cambios: { ...TECNICO.cambios, suplantacion },
  });
  await p.goto(`${url}/nc/proyecto`);
  await salen(p, PROPIAS);
  const aviso = p.locator(".vtop");
  await expect(aviso).toContainText("Persona Prueba01");
  await expect(aviso).toContainText("Quien mira es Persona Prueba05");
  await captura(p, "BU14", "-a-inicial");
  await p.getByRole("link", { name: "Ver las de todos" }).click();
  await salen(p, ABIERTAS);
  await expect(aviso).toBeInViewport();
  await captura(p, "BU14", "-b-todas");
});

test(titulo("BU15"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/nc/proyecto`);
  await expect(p.getByRole("alert")).toContainText(
    "La búsqueda no está disponible: esta instalación no tiene base de datos.",
  );
  await expect(p.getByRole("table")).toHaveCount(0);
  await captura(p, "BU15");
  await p.getByRole("link", { name: "Inicio", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
});

test(titulo("BU16"), async ({ page: p, abrirConBase }) => {
  const puerta = await abrirConBase(CALIDAD);
  await p.goto(`${puerta.url}/nc/proyecto`);
  await salen(p, ABIERTAS);
  puerta.apiCaida = true;
  await campo(p, "Estado").selectOption("Cerrada");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar las no conformidades.");
  await expect(filas(p)).toHaveCount(ABIERTAS.length);
  await captura(p, "BU16", "-a-sin-servidor");
  puerta.apiCaida = false;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await salen(p, [8, 9]);
  await expect(p.getByRole("alert")).toHaveCount(0);
  puerta.sesionCerrada = true;
  await campo(p, "Estado").selectOption("Borrada");
  await expect(p.getByRole("alert")).toHaveText("Su sesión ha caducado. Volver a entrar");
  await expect(filas(p)).toHaveCount(2);
  await expect(campo(p, "Estado")).toHaveValue("BORRADA");
  await captura(p, "BU16", "-b-sesion-caducada");
});

test(titulo("BU17"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto`);
  await salen(p, PROPIAS);
  const foco = p.locator(":focus");
  await p.getByRole("button", { name: "Informe Word" }).focus();
  const recorrido = [
    campo(p, PALABRA),
    campo(p, "Estado"),
    campo(p, "Expediente"),
    campo(p, "Responsable de Calidad"),
    p.getByRole("button", { name: "Más filtros" }),
    p.getByRole("button", { name: "Buscar expediente" }),
    p.getByRole("button", { name: "Quitar el filtro Estado: Abiertas" }),
    p.getByRole("button", { name: "Quitar el filtro Jefe de proyecto: Persona Prueba01" }),
    quitarTodos(p),
    p.getByRole("link", { name: "Ver las de todos" }),
    p.getByRole("link", { name: "Buscar en todos" }),
    p.getByRole("link", { name: "Verlas en Seguimiento" }),
    ...["Código", "Descripción", "Expediente", "Estado", "Apertura", "Cierre"].map((name) =>
      p.getByRole("columnheader", { name }).getByRole("button"),
    ),
    p.getByRole("link", { name: "NC0003" }),
  ];
  for (const [i, destino] of recorrido.entries()) {
    await p.keyboard.press("Tab");
    await expect(destino).toBeFocused();
    await expect(foco).toHaveCSS("outline-style", "solid");
    await expect(foco).toHaveCSS("outline-width", "3px");
    if (i === 12) {
      await p.keyboard.press("Enter");
      await expect(p.getByRole("columnheader", { name: "Código" })).toHaveAttribute(
        "aria-sort",
        "ascending",
      );
      await salen(p, PROPIAS);
      await expect(destino).toBeFocused();
      await captura(p, "BU17", "-a-ordenar");
    }
  }
  await p.getByRole("button", { name: "Quitar el filtro Estado: Abiertas" }).focus();
  await p.keyboard.press("Enter");
  await expect(cuenta(p)).toBeFocused();
  await expect(cuenta(p)).toContainText("13 no conformidades");
  await captura(p, "BU17", "-b-filtro-quitado");
});

test(titulo("BU18"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await campo(p, PALABRA).fill("DESCRIPCIÓN de prueba de la nc 7.");
  await salen(p, [7]);
  await campo(p, PALABRA).fill("descripcion de prueba de la nc 7.");
  await salen(p, []);
  await captura(p, "BU18");
});

test(titulo("BU19"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  const boton = p.getByRole("button", { name: "Exportar a Excel" });
  await p.goto(`${url}/nc/proyecto?q=prueba&sort=codigo&dir=asc&size=5&page=2`);
  await expect(columna(p, 0)).toHaveText(["NC0006", "NC0007", "NC0008", "NC0009", "NC0010"]);
  const [descarga] = await Promise.all([p.waitForEvent("download"), boton.click()]);
  expect(descarga.suggestedFilename()).toMatch(/^Informe_GENERAL_\d{4}_\d{2}_\d{2}_\d{6}\.xlsx$/);
  const ruta = join(RESULTADOS, "evidencias", "BU19.xlsx");
  await descarga.saveAs(ruta);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(ruta);
  const codigos = libro.worksheets[0]?.getColumn(1).values.slice(2);
  expect(codigos).toEqual(TODAS.map((id) => `NC${String(id).padStart(4, "0")}`));
  await captura(p, "BU19", "-a-exportar");

  await p.route("**/exportar.xlsx?*", (r) => r.abort());
  await boton.click();
  await expect(p.getByRole("alert")).toHaveText("No se ha podido exportar. Vuelva a intentarlo.");
  await captura(p, "BU19", "-b-fallo");

  await p.goto(`${url}/nc/proyecto?codigo=NADA`);
  await salen(p, []);
  await expect(boton).toBeDisabled();

  // «Actualizar» vuelve a pedir la lista con los mismos filtros (D-03).
  await Promise.all([
    p.waitForResponse((r) => r.url().includes("/api/nc-proyecto?") && r.url().includes("NADA")),
    p.getByRole("button", { name: "Actualizar" }).click(),
  ]);
  await salen(p, []);
});

test(titulo("BU20"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto`);
  await expect(campo(p, "Expediente")).toBeVisible();
  const [estado, expediente] = await elegirSinRepintar(p, ["estado", "expediente"]);
  await expect(campo(p, "Expediente")).toHaveValue(String(expediente));
  await expect(campo(p, "Estado")).toHaveValue(String(estado));
  await captura(p, "BU20");

  await p.goBack();
  await expect(campo(p, "Expediente")).toHaveValue("");
  await campo(p, PALABRA).fill("prueba");
  await expect.poll(() => enDireccion(p, "q")).toBe("prueba");
  expect(enDireccion(p, "estado")).toBe(estado);
  expect(enDireccion(p, "expediente")).toBeNull();

  // Los enlaces del recuento también cambian un filtro.
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/proyecto`);
  await expect(p.getByRole("link", { name: "Ver las de todos" })).toBeVisible();
  const [otro] = await elegirSinRepintar(p, ["expediente"], undefined, "Ver las de todos");
  await expect.poll(() => enDireccion(p, "expediente")).toBe(otro);
  expect(enDireccion(p, "jefe")).toBeNull();
});

test(titulo("BU21"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  const abrir = p.getByRole("button", { name: "Buscar expediente" });
  const panel = p.getByRole("region", { name: "Expediente", exact: true });
  const buscar = async (texto: string) => {
    if ((await abrir.getAttribute("aria-expanded")) === "false") await abrir.press("Enter");
    await expect(panel.getByLabel("Buscar expediente")).toBeFocused();
    await p.keyboard.type(texto);
    await p.keyboard.press("Enter");
  };
  // Con un solo resultado, filtra: por parte del título y del nemotécnico.
  for (const [texto, ids] of [
    ["a uno", TODAS.filter((id) => ![9, 13, 16].includes(id))],
    ["prueba 2", [9, 13, 16]],
  ] as const) {
    await p.goto(`${url}/nc/proyecto?estado=todos`);
    await buscar(texto);
    await expect(panel).toHaveCount(0);
    await salen(p, [...ids]);
    await expect(chips(p)).toHaveCount(1);
    await expect(abrir).toBeFocused();
  }
  await expect(chips(p)).toHaveText([`Expediente: ${EXPEDIENTE2}`]);

  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await buscar("prueba");
  await expect(panel.locator("tbody tr")).toHaveText([
    /PRUEBA DOS.*Expediente de prueba 2/,
    /EXP-PRUEBA-01.*PRUEBA UNO.*Expediente de prueba 1/,
  ]);
  await captura(p, "BU21", "-a-claro");
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "BU21", "-b-oscuro");
  await p.setViewportSize({ width: 390, height: 1400 });
  await sinDesplazamiento(p, 390);
  await captura(p, "BU21", "-c-390");
  await panel.getByLabel("Responsable de Calidad del expediente").selectOption("Persona Prueba03");
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  // Ya solo queda uno: filtra.
  await expect(panel).toHaveCount(0);
  await expect(chips(p)).toHaveText([/^Expediente: PRUEBA UNO/]);
});
