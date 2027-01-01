import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { captura, elegirSinRepintar, enDireccion, test, titulo } from "./ayudas.js";

// La semilla: tareas pendientes, las de las NC 5 (vence hoy), 7 y 16; por revisar, las NC 1, 2, 10, 11, 13 y 14.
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
  cambios: { sub: "2", nombre: "Persona Prueba02" },
};

const pestana = (p: Page, nombre: string) => p.getByRole("tab", { name: nombre });
const campo = (p: Page, etiqueta: string) =>
  p.getByRole("region", { name: "Filtros" }).getByLabel(etiqueta, { exact: true });
const chips = (p: Page) => p.getByRole("list", { name: "Filtros aplicados" }).getByRole("button");
const salen = (p: Page, codigos: (string | RegExp)[]) =>
  expect(p.locator("tbody tr td:first-child a")).toHaveText(codigos);

test(titulo("SE01"), async ({ page: p, abrirConBase }) => {
  const calidad = await abrirConBase(CALIDAD);
  await p.goto(`${calidad.url}/nc/`);
  await p
    .getByRole("list", { name: "Proyectos" })
    .getByRole("link", { name: /^Seguimiento/ })
    .click();
  await expect(p.getByText("Empieza por lo suyo.")).toBeVisible();
  await expect(chips(p)).toHaveText(["Responsable de Calidad: Persona Prueba03"]);
  await salen(p, ["NC0007", "NC0005"]);
  await captura(p, "SE01", "-a-calidad");
  await chips(p).click();
  await salen(p, ["NC0007", "NC0016", "NC0005"]);
  await p.reload();
  await salen(p, ["NC0007", "NC0016", "NC0005"]);
  await expect(chips(p)).toHaveCount(0);

  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/seguimiento`);
  await expect(chips(p)).toHaveText(["Responsable: Persona Prueba02"]);
  await expect(p.getByRole("heading", { name: "No hay tareas con esos filtros" })).toBeVisible();
  await pestana(p, "Revisión de estados").click();
  await salen(p, ["NC0013"]);
  await captura(p, "SE01", "-b-tecnico");

  await p.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/seguimiento`);
  await expect(p.getByText("Lo pendiente de todo el equipo.")).toBeVisible();
  await salen(p, ["NC0007", "NC0016", "NC0005"]);
});

test(titulo("SE02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.goto(`${url}/nc/seguimiento`);
  await expect(p.getByRole("tab")).toHaveText(["Tareas (3)", "Revisión de estados (6)"]);
  await expect(p.getByRole("row", { name: /NC0007/ })).toContainText("Hace 1 día");
  await expect(p.getByRole("row", { name: /NC0005/ })).toContainText(
    /Pendiente de replanificar.*Hoy/,
  );
  // El estado de la NC y el de la tarea, cada uno en su columna.
  await expect(p.getByRole("row", { name: /NC0007/ }).getByRole("cell")).toContainText([
    "NC0007",
    "1.1",
    "Persona Prueba01",
    "Persona Prueba03",
    "En ejecución fuera de plazo",
    "Pendiente de replanificar",
    "Hace 1 día",
  ]);
  await campo(p, "Estado").selectOption("Todas");
  await expect(campo(p, "Estado")).toHaveValue("todas");
  await expect(p.getByText("Lo de todo el equipo.")).toBeVisible();
  // La tarea de una NC borrada, que no está entre las pendientes, lo dice en «Estado de la NC».
  await expect(
    p
      .getByRole("row", { name: /NC0015/ })
      .getByRole("cell")
      .nth(4),
  ).toHaveText("Borrada");
  await expect(pestana(p, "Tareas")).not.toHaveText("Tareas (3)");
  await campo(p, "Expediente").selectOption({ label: "PRUEBA DOS (EXP-PRUEBA-02)" });
  await campo(p, "Estado").selectOption("Pendientes");
  await salen(p, ["NC0016"]);
  await pestana(p, "Revisión de estados").click();
  await salen(p, ["NC0013"]);
  await campo(p, "Expediente").selectOption("Todos");
  await campo(p, "Estado").selectOption("Cerrada Pendiente de control de eficacia caducada");
  await salen(p, ["NC0010", "NC0013"]);
  await captura(p, "SE02", "-revision");
  const antes = p.url();
  await p.getByRole("link", { name: "NC0010" }).click();
  await expect(p.getByRole("heading", { level: 1 })).toContainText("NC0010");
  await p.getByRole("link", { name: "Volver a Seguimiento" }).click();
  await salen(p, ["NC0010", "NC0013"]);
  expect(p.url()).toBe(antes);
});

test(titulo("SE03"), async ({ page: p, abrirConBase }) => {
  const cuenta = p
    .getByRole("list", { name: "Proyectos" })
    .getByRole("img", { name: /pendientes suyos/ });
  await p.goto(`${(await abrirConBase(CALIDAD)).url}/nc/seguimiento`);
  // 2 tareas y 5 NC suyas; 3 y 6 en total.
  await expect(cuenta).toHaveText("7 / 9");
  await expect(cuenta).toHaveAccessibleName("7 pendientes suyos de 9");
  await expect(p.getByRole("tab")).toHaveText(["Tareas (2)", "Revisión de estados (5)"]);
  await p.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/seguimiento`);
  await expect(cuenta).toHaveText("9 / 9");
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/seguimiento`);
  await expect(p.getByRole("tab").first()).toHaveText("Tareas (0)");
  await expect(cuenta).toHaveCount(0);
});

test(titulo("SE04"), async ({ page: p, abrir, abrirConBase }) => {
  await p.goto(`${(await abrir(CALIDAD)).url}/nc/seguimiento`);
  await expect(p.getByRole("alert")).toContainText("no tiene base de datos");
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.route("**/proyecto/tareas?*", (r) => r.abort());
  await p.goto(`${url}/nc/seguimiento`);
  await expect(p.getByRole("alert")).toContainText("No se ha podido cargar el seguimiento.");
  await p.unroute("**/proyecto/tareas?*");
  await p.getByRole("button", { name: "Reintentar" }).click();
  await salen(p, ["NC0007", "NC0016", "NC0005"]);
  await p.setViewportSize({ width: 390, height: 800 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(p, "SE04", "-390");
});

test(titulo("SE05"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  const aviso = p.getByText(/pendientes? de revisar\./);
  const enlace = p.getByRole("link", { name: /en Seguimiento$/ });
  // Dirección, texto y las que salen al llegar.
  const casos: [string, string, string[]][] = [
    [
      "",
      "Hay 6 pendientes de revisar. Verlas en Seguimiento",
      ["NC0001", "NC0002", "NC0010", "NC0011", "NC0013", "NC0014"],
    ],
    ["&calidad=4", "Hay 1 pendiente de revisar. Verla en Seguimiento", ["NC0013"]],
    ["&jefe=2&expediente=2", "Hay 1 pendiente de revisar. Verla en Seguimiento", ["NC0013"]],
  ];
  for (const [filtros, texto, codigos] of casos) {
    await p.goto(`${url}/nc/proyecto?estado=Abiertas${filtros}`);
    await expect(aviso).toHaveText(texto);
    if (!filtros) await captura(p, "SE05");
    await enlace.click();
    await expect(p.getByRole("heading", { name: "Seguimiento de proyecto" })).toBeVisible();
    await expect(pestana(p, "Revisión de estados")).toHaveText(
      `Revisión de estados (${codigos.length})`,
    );
    await salen(p, codigos);
  }
  // Ninguna, un filtro que Seguimiento no tiene y otro estado.
  for (const filtros of ["estado=Abiertas&jefe=3", "estado=Abiertas&q=prueba", "estado=Cerrada"]) {
    await p.goto(`${url}/nc/proyecto?${filtros}`);
    await expect(p.getByRole("status")).toContainText(/no conformidad/);
    await p.waitForLoadState("networkidle");
    await expect(aviso).toHaveCount(0);
  }
});

test(titulo("SE06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.goto(`${url}/nc/seguimiento-auditorias`);
  await expect(p.getByText("Lo pendiente de todo el equipo.")).toBeVisible();
  // La semilla: una tarea vencida, la de la NC 5, y una NC registrada, la 3.
  await expect(p.getByRole("tab")).toHaveText(["Tareas (1)", "Revisión de estados (1)"]);
  await expect(
    p.getByRole("list", { name: "Auditorías" }).getByRole("img", { name: /pendientes suyos/ }),
  ).toHaveText("2 / 2");
  await expect(p.getByRole("columnheader")).toHaveText([
    "No conformidad",
    "Tarea",
    "Responsable",
    "Estado de la NC",
    "Estado de la tarea",
    "Cierre previsto",
  ]);
  await expect(p.locator("tbody tr")).toContainText(["Observación"]);
  await expect(p.getByRole("button", { name: /Exportar a Excel/ })).toHaveCount(0);
  await captura(p, "SE06", "-a-tareas");
  await campo(p, "Estado").selectOption("Todas");
  await campo(p, "Auditoría").selectOption({ index: 2 });
  await expect(pestana(p, "Tareas")).toHaveText("Tareas (2)");
  await pestana(p, "Revisión de estados").click();
  await salen(p, [/_Interna · 1$/]);
  await captura(p, "SE06", "-b-revision");
  const antes = p.url();
  await p.locator("tbody a").click();
  expect(p.url()).toBe(`${url}/nc/nc-auditoria/3`);
  await p.getByRole("link", { name: "Volver a Seguimiento" }).click();
  await salen(p, [/_Interna · 1$/]);
  expect(p.url()).toBe(antes);

  await p.goto(`${(await abrirConBase(CALIDAD)).url}/nc/seguimiento-auditorias`);
  await expect(chips(p)).toHaveText(["Responsable: Persona Prueba03"]);
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/seguimiento-auditorias`);
  await expect(p.getByRole("alert")).toContainText("Las auditorías solo las ven Calidad");
});

test(titulo("SE07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/seguimiento`);
  await salen(p, ["NC0007", "NC0005"]);
  const boton = p.getByRole("button", { name: "Exportar a Excel" });
  const [descarga] = await Promise.all([p.waitForEvent("download"), boton.click()]);
  expect(descarga.suggestedFilename()).toMatch(/^Tareas_Filtradas_\d{4}_\d{2}_\d{2}\.xlsx$/);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.readFile(await descarga.path());
  expect(libro.worksheets[0]?.getColumn(2).values.slice(2)).toEqual(["NC0007", "NC0005"]);
  await captura(p, "SE07");
  await p.route("**/exportar.xlsx?*", (r) => r.abort());
  await boton.click();
  await expect(p.getByRole("alert")).toHaveText("No se ha podido exportar. Vuelva a intentarlo.");
  // Sin tareas no hay nada que exportar, y la revisión de estados no se exporta.
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/seguimiento`);
  await expect(boton).toBeDisabled();
  await pestana(p, "Revisión de estados").click();
  await expect(boton).toHaveCount(0);
});

test(titulo("SE08"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  await p.goto(`${url}/nc/seguimiento`);
  await expect(campo(p, "Expediente")).toBeVisible();
  const [expediente] = await elegirSinRepintar(p, ["expediente"], "Revisión de estados");
  await expect(pestana(p, "Revisión de estados")).toHaveAttribute("aria-selected", "true");
  await expect(campo(p, "Expediente")).toHaveValue(String(expediente));
  await captura(p, "SE08");

  await p.goBack();
  await expect(campo(p, "Expediente")).toHaveValue("");
  await campo(p, "Responsable").selectOption({ index: 1 });
  await expect.poll(() => enDireccion(p, "responsable")).not.toBeNull();
  expect(enDireccion(p, "vista")).toBe("revision");
  expect(enDireccion(p, "expediente")).toBeNull();
});

test(titulo("SE09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(ADMINISTRADOR);
  const abrir = p.getByRole("button", { name: "Buscar expediente" });
  const panel = p.getByRole("region", { name: "Expediente", exact: true });
  for (const [vista, antes, codigos] of [
    ["tareas", 3, ["NC0016"]],
    ["revision", 6, ["NC0013"]],
  ] as const) {
    await p.goto(`${url}/nc/seguimiento?vista=${vista}`);
    await expect(p.locator("tbody tr")).toHaveCount(antes);
    await abrir.click();
    await p.keyboard.type("prueba");
    await p.keyboard.press("Enter");
    const elegir = panel.getByRole("button", { name: "Elegir PRUEBA DOS (EXP-PRUEBA-02)" });
    await expect(elegir).toBeVisible();
    await captura(p, "SE09", `-${vista}-a-claro`);
    await p.emulateMedia({ colorScheme: "dark" });
    await captura(p, "SE09", `-${vista}-b-oscuro`);
    await p.setViewportSize({ width: 390, height: 1400 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "SE09", `-${vista}-c-390`);
    await p.setViewportSize({ width: 1280, height: 720 });
    await p.emulateMedia({ colorScheme: "light" });
    await elegir.click();
    await salen(p, [...codigos]);
    await expect(chips(p)).toHaveText(["Expediente: PRUEBA DOS (EXP-PRUEBA-02)"]);
    await expect(abrir).toBeFocused();
  }
  await p.goto(`${url}/nc/seguimiento-auditorias`);
  await expect(campo(p, "Auditoría")).toBeVisible();
  await expect(abrir).toHaveCount(0);
});
