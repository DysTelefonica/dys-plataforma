import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { captura, RESULTADOS, test, titulo } from "./ayudas.js";
import {
  boton,
  CALIDAD,
  campo,
  como,
  dia,
  escrita,
  sinDesplazamiento,
  TECNICO,
} from "./edicion.js";

const NOMBRES = {
  ABIERTAS: "Abiertas en el periodo",
  REPLAN: "Replanificadas",
  DURANTE: "Abiertas durante el periodo",
  RIESGO: "Con riesgo asociado",
} as const;
type Clave = keyof typeof NOMBRES;
const CLAVES = Object.keys(NOMBRES) as Clave[];

const tarjeta = (p: Page, clave: Clave) =>
  p.getByRole("region", { name: NOMBRES[clave], exact: true });
const cifra = (p: Page, clave: Clave) => tarjeta(p, clave).locator(".total");
const excel = (p: Page, clave: Clave) =>
  tarjeta(p, clave).getByRole("button", { name: /^(Descargar Excel|Descargando…)/ });

/** El semestre en el que cae ese día, AAAA-MM-DD. */
function semestreDe(fecha: string) {
  const anio = fecha.slice(0, 4);
  return fecha.slice(5, 7) <= "06"
    ? { anio, semestre: "1", desde: `${anio}-01-01`, hasta: `${anio}-06-30` }
    : { anio, semestre: "2", desde: `${anio}-07-01`, hasta: `${anio}-12-31` };
}
type Semestre = ReturnType<typeof semestreDe>;
const periodo = (p: Page, { desde, hasta }: Semestre) =>
  p.getByRole("heading", { name: `Periodo del ${escrita(desde)} al ${escrita(hasta)}` });
async function calcular(p: Page, s: Semestre) {
  await campo(p, "Año").fill(s.anio);
  await campo(p, "Semestre").selectOption(s.semestre);
  await boton(p, "Calcular").click();
  await expect(periodo(p, s)).toBeVisible();
}

/** Los días de la semilla: la apertura de cada una sin borrar, la replanificación que retrasa y las decisiones de riesgo. */
const APERTURAS = [
  ...[-3, -10, -12, -120, -40, -40, -40, -100, -200, -90, -90, -90, -90, -150, -40],
];
const caen = (dias: number[], { desde, hasta }: Semestre) =>
  String(dias.filter((n) => dia(n) >= desde && dia(n) <= hasta).length);
const cuentaBien = async (p: Page, s: Semestre) => {
  await expect(cifra(p, "ABIERTAS")).toHaveText(caen(APERTURAS, s));
  await expect(cifra(p, "REPLAN")).toHaveText(caen([-10], s));
  await expect(cifra(p, "RIESGO")).toHaveText(caen([-118, -98], s));
};

test(titulo("ID01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const hoy = semestreDe(dia());
  await p.goto(`${url}/nc/`);
  const menu = p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
  await menu.getByRole("link", { name: "Informe indicador", exact: true }).click();
  await expect(p).toHaveURL(`${url}/nc/indicadores`);
  await expect(periodo(p, hoy)).toBeVisible();
  await expect(campo(p, "Año")).toHaveValue(hoy.anio);
  await expect(campo(p, "Semestre")).toHaveValue(hoy.semestre);
  await cuentaBien(p, hoy);
  await captura(p, "ID01", "-a-1366");

  // El anterior: al cambiarlo se avisa de que las cifras son todavía las de antes.
  const anterior = semestreDe(
    hoy.semestre === "1" ? `${Number(hoy.anio) - 1}-12-31` : `${hoy.anio}-01-01`,
  );
  await campo(p, "Año").fill(anterior.anio);
  await campo(p, "Semestre").selectOption(anterior.semestre);
  const aviso = p.getByText(/^Ha cambiado el periodo/);
  await expect(aviso).toHaveText(
    `Ha cambiado el periodo. Pulse «Calcular»: las cifras y los Excel son todavía los del ${escrita(hoy.desde)} al ${escrita(hoy.hasta)}.`,
  );
  await cuentaBien(p, hoy);
  await captura(p, "ID01", "-b-sin-calcular");
  await boton(p, "Calcular").click();
  await expect(periodo(p, anterior)).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await cuentaBien(p, anterior);
  await captura(p, "ID01", "-c-anterior");

  await calcular(p, semestreDe("2001-01-01"));
  for (const clave of CLAVES) {
    await expect(cifra(p, clave)).toHaveText("0");
    await expect(excel(p, clave)).toBeDisabled();
    await expect(tarjeta(p, clave)).toContainText("No hay ninguna en este periodo.");
  }
  await captura(p, "ID01", "-d-ninguna");
});

test(titulo("ID02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/indicadores`);
  await expect(cifra(p, "ABIERTAS")).toBeVisible();
  const pedidas: string[] = [];
  p.on("request", (r) => r.url().includes("/api/indicadores") && pedidas.push(r.url()));
  for (const [anio, mensaje] of [
    ["", "Escriba el año"],
    ["26", "Escriba un año con cuatro cifras"],
    ["1899", "Escriba un año a partir de 1900"],
  ] as const) {
    await campo(p, "Año").fill(anio);
    await campo(p, "Año").press("Enter");
    await expect(campo(p, "Año")).toHaveAccessibleDescription(mensaje);
    await expect(campo(p, "Año")).toBeFocused();
    await expect(campo(p, "Año")).toHaveValue(anio);
    await captura(p, "ID02", `-${anio || "vacio"}`);
  }
  expect(pedidas).toEqual([]);
});

test(titulo("ID03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/indicadores`);
  // El semestre en el que la semilla tiene alguna de cada.
  for (const [clave, dias] of [
    ["ABIERTAS", -10],
    ["REPLAN", -10],
    ["DURANTE", -10],
    ["RIESGO", -98],
  ] as const) {
    await calcular(p, semestreDe(dia(dias)));
    const [descarga] = await Promise.all([p.waitForEvent("download"), excel(p, clave).click()]);
    const nombre = descarga.suggestedFilename();
    expect(nombre).toMatch(new RegExp(`^Informe_${clave}_\\d{4}_\\d{2}_\\d{2}_\\d{6}\\.xlsx$`));
    await expect(tarjeta(p, clave).getByRole("status")).toHaveText(`Excel descargado: ${nombre}`);
    await expect(excel(p, clave)).toBeFocused();
    const ruta = join(RESULTADOS, "evidencias", `ID03-${clave}.xlsx`);
    await descarga.saveAs(ruta);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(ruta);
    expect(libro.worksheets).toHaveLength(clave === "REPLAN" ? 2 : 1);
    // Tres filas de cabecera y una por no conformidad.
    const filas = (libro.worksheets[0]?.getColumn(1).values ?? []).slice(4);
    await expect(cifra(p, clave)).toHaveText(String(filas.length));
  }
  await captura(p, "ID03", "-a-descargado");

  await p.route("**/excel?*", (r) => r.abort());
  await excel(p, "RIESGO").click();
  await expect(tarjeta(p, "RIESGO").getByRole("status")).toHaveText(
    "No se ha podido descargar. Vuelva a intentarlo.",
  );
  await expect(excel(p, "RIESGO")).toBeFocused();
  await captura(p, "ID03", "-b-fallo");
});

test(titulo("ID04"), async ({ page: p, abrirConBase }) => {
  const tecnico = await abrirConBase(TECNICO);
  const pedidas: string[] = [];
  p.on("request", (r) => r.url().includes("/api/indicadores") && pedidas.push(r.url()));
  await p.goto(`${tecnico.url}/nc/indicadores`);
  await expect(p.getByRole("alert")).toHaveText(
    "Los indicadores solo los ven Calidad y los administradores.",
  );
  await expect(boton(p, "Calcular")).toHaveCount(0);
  expect(pedidas).toEqual([]);
  expect(await p.evaluate(async () => (await fetch("/nc/api/indicadores")).status)).toBe(403);
  await captura(p, "ID04", "-a-tecnico");

  await p.goto(`${(await abrirConBase(como("ver"))).url}/nc/indicadores`);
  await expect(cifra(p, "DURANTE")).toBeVisible();
  await Promise.all([p.waitForEvent("download"), excel(p, "DURANTE").click()]);
  await captura(p, "ID04", "-b-viendo");
});

test(titulo("ID05"), async ({ page: p, abrirConBase }) => {
  const puerta = await abrirConBase(CALIDAD);
  const ruta = "**/api/indicadores?*";
  // La respuesta se retiene hasta haber visto que está cargando.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => {
    soltar = r;
  });
  await p.route(ruta, async (r) => {
    await retenida;
    await r.continue();
  });
  await p.goto(`${puerta.url}/nc/indicadores`);
  await expect(p.getByText("Cargando…")).toBeVisible();
  await captura(p, "ID05", "-a-cargando");
  soltar();
  await expect(cifra(p, "ABIERTAS")).toBeVisible();
  await p.unroute(ruta);

  await p.route(ruta, (r) => r.abort());
  await campo(p, "Año").fill("2020");
  await boton(p, "Calcular").click();
  await expect(p.getByRole("alert")).toContainText("No se han podido calcular los indicadores.");
  await expect(p.locator(".total")).toHaveCount(0);
  await expect(campo(p, "Año")).toHaveValue("2020");
  await captura(p, "ID05", "-b-error");
  await p.unroute(ruta);
  await boton(p, "Reintentar").click();
  await expect(p.getByRole("heading", { name: /^Periodo del .*2020/ })).toBeVisible();

  puerta.sesionCerrada = true;
  await boton(p, "Calcular").click();
  await expect(p.getByRole("alert")).toContainText("Su sesión ha caducado.");
  await captura(p, "ID05", "-c-caducada");
});

test(titulo("ID06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 844 });
    await p.goto(`${url}/nc/indicadores`);
    await expect(cifra(p, "RIESGO")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "ID06", `-${ancho}`);
    // Con el teclado: el año, el semestre, «Calcular» y el primer Excel.
    await calcular(p, semestreDe(dia(-10)));
    await campo(p, "Año").focus();
    for (const siguiente of [
      campo(p, "Semestre"),
      boton(p, "Calcular"),
      excel(p, "ABIERTAS"),
      excel(p, "REPLAN"),
    ]) {
      await p.keyboard.press("Tab");
      await expect(siguiente).toBeFocused();
      await expect(siguiente).toHaveCSS("outline-style", "solid");
      await expect(siguiente).toBeInViewport();
    }
    await captura(p, "ID06", `-${ancho}-teclado`);
  }
});
