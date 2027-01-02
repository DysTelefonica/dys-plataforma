import { expect, type Page } from "@playwright/test";
import {
  ADMIN,
  CALIDAD,
  captura,
  ejecutar,
  guardarSalida,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  test as testSinBase,
  titulo,
} from "./ayudas.js";

/** The ones with PECAL of `seed-datos.ts`, highest number first. 210 does not have it. */
const TODOS = [412, 398, 305];
const TITULO = "Expedientes con PECAL";
const CALIDAD_2 = "Responsable de calidad";
const TECNICO_3 = "Responsable técnico";
const PALABRA = "Palabra clave (código o nemotécnico)";

const filtros = (p: Page) => p.getByRole("search", { name: "Filtros de expedientes" });
const campo = (p: Page, name: string) => filtros(p).getByLabel(name, { exact: true });
const boton = (p: Page, name: string) => filtros(p).getByRole("button", { name });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const pagina = (p: Page, name: "Anterior" | "Siguiente") =>
  resultados(p).getByRole("button", { name });
const enlace = (p: Page, id: number) =>
  resultados(p).getByRole("link", { name: new RegExp(`, expediente ${id}$`) });
const encabezado = (p: Page) => p.getByRole("heading", { level: 1 });
const ficha = (p: Page) => p.getByRole("region", { name: "Datos del expediente" });
const volver = (p: Page) => p.getByRole("link", { name: "Volver a la búsqueda" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const direccion = (p: Page) => {
  const { pathname, search } = new URL(p.url());
  return `${pathname}${search}`;
};
const consulta = (p: Page) => new URL(p.url()).search;
const ve = (p: Page, ids: number[]) =>
  expect(resultados(p).getByRole("rowheader")).toHaveText(ids.map((id) => `EXP-2026-0${id}`));

const quitarNuevos = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    "DELETE FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpedienteresponsable >= 900",
    "DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente >= 900",
  );

test(`${titulo("EX01")} [CON-019/consulta-solo-administrador] [CON-018/abrir-expedientes]`, async ({
  page: p,
  abrir,
}) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/`);
  await menu(p)
    .getByRole("list", { name: "Administración" })
    .getByRole("link", { name: "Expedientes", exact: true })
    .click();
  await expect(encabezado(p)).toHaveText(TITULO);
  await expect(menu(p).locator("[aria-current]")).toHaveText(["Expedientes"]);
  await ve(p, TODOS);
  await p.goBack();
  await p
    .getByRole("main")
    .getByRole("link", { name: /^Expedientes/ })
    .click();
  await ve(p, TODOS);
  expect(direccion(p)).toBe("/condor/expedientes");
  await captura(p, "EX01", "-admin");

  for (const [sufijo, pase] of [
    ["-calidad", CALIDAD],
    ["-tecnico", TECNICO],
  ] as const) {
    const puerta = await abrir(pase);
    await p.goto(`${puerta.url}/condor/`);
    await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toBeVisible();
    await expect(p.getByRole("link", { name: /^Expedientes/ })).toHaveCount(0);
    await p.goto(`${puerta.url}/condor/expedientes?q=0412`);
    await expect(encabezado(p)).toHaveText(TITULO);
    await expect(p.getByRole("alert")).toHaveText(
      "La consulta de expedientes solo está disponible para el perfil Administrador.",
    );
    await expect(filtros(p)).toHaveCount(0);
    await expect(p.getByRole("table")).toHaveCount(0);
    await captura(p, "EX01", sufijo);
  }
});

test(`${titulo("EX02")} [CON-019/columnas-del-listado] [CON-019/solo-expedientes-con-pecal] [CON-019/mas-recientes-primero] [CON-019/rac-asignado]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal, nemotecnico)
      VALUES (900, 'SÍ', '<b>x</b>'), (901, 'No', 'SIN-PECAL')`,
  );
  try {
    await p.goto(`${url}/condor/expedientes`);
    await expect(recuento(p)).toHaveText("4 expedientes");
  } finally {
    await quitarNuevos(databaseUrl);
  }
  await expect(resultados(p).getByRole("columnheader")).toHaveText([
    "Cod. Exp",
    "Nemotécnico",
    "F. Inicio",
    "F. Fin",
    "Resp. Técnico",
    "RAC Asignado",
  ]);
  const filas = [
    ["N/A", "<b>x</b>", "N/A", "N/A", "N/A", "N/A"],
    // It has two RAC: the one with the lowest number.
    ["412", "412", "15/01/2026", "31/12/2027", "Persona Prueba03", "RAC-PRUEBA-A"],
    ["398", "398", "N/A", "N/A", "Persona Prueba03", "RAC-PRUEBA-B"],
    ["305", "305", "N/A", "N/A", "Persona Prueba04", "N/A"],
  ].map(([codigo = "", nemo = "", ...resto]) =>
    codigo === "N/A"
      ? [codigo, nemo, ...resto]
      : [`EXP-2026-0${codigo}`, `NEMO-PRUEBA-${nemo}`, ...resto],
  );
  for (const [i, valores] of filas.entries()) {
    const fila = resultados(p)
      .getByRole("row")
      .nth(i + 1);
    await expect(fila.locator("th, td")).toHaveText(valores);
  }
  await expect(enlace(p, 900)).toHaveAccessibleName("N/A, expediente 900");
  await captura(p, "EX02");
});

test(`${titulo("EX03")} [CON-019/texto-en-nemotecnico-o-codigo] [CON-019/filtro-responsable-calidad] [CON-019/filtro-jefe-de-proyecto]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(ADMIN);
  const ponerCalidad = (persona: number) =>
    ejecutar(
      databaseUrl,
      `UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = ${persona}
        WHERE idexpediente = 398`,
    );
  const elegir = (etiqueta: string, label: string) => () =>
    campo(p, etiqueta).selectOption({ label });
  const buscar = (texto: string) => async () => {
    await campo(p, PALABRA).fill(texto);
    await boton(p, "Buscar").click();
  };
  const casos: [string, () => Promise<unknown>, string, number[]][] = [
    ["codigo", buscar("exp-2026-0412"), "?q=exp-2026-0412", [412]],
    ["nemotecnico", buscar("prueba-305"), "?q=prueba-305", [305]],
    ["calidad", elegir(CALIDAD_2, "Persona Prueba04"), "?responsableCalidad=900004", [398]],
    ["tecnico", elegir(TECNICO_3, "Persona Prueba03"), "?jefeProyecto=900003", [412, 398]],
  ];
  await ponerCalidad(900004);
  // Another project manager of 412: it is found by them, and the list keeps showing the first one.
  await ejecutar(
    databaseUrl,
    `INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpedienteresponsable,
      idexpediente, idusuario, esjefeproyecto) VALUES (900, 412, 900004, 'Sí')`,
  );
  try {
    for (const [nombre, filtrar, destino, ids] of casos) {
      await p.goto(`${url}/condor/expedientes`);
      await ve(p, TODOS);
      await filtrar();
      await ve(p, ids);
      expect(consulta(p)).toBe(destino);
      await captura(p, "EX03", `-${nombre}`);
    }
    await campo(p, TECNICO_3).selectOption({ label: "Persona Prueba04" });
    await ve(p, [412, 305]);
    await expect(resultados(p).locator('[data-l="Resp. Técnico"]')).toHaveText([
      "Persona Prueba03",
      "Persona Prueba04",
    ]);

    // Typed without pressing «Buscar»: the next control takes it too.
    await p.goto(`${url}/condor/expedientes`);
    await campo(p, PALABRA).fill(" prueba 2026 ");
    await campo(p, CALIDAD_2).selectOption("900002");
    await ve(p, [412, 305]);
    await campo(p, TECNICO_3).selectOption("900003");
    await ve(p, [412]);
    expect(consulta(p)).toBe("?jefeProyecto=900003&q=prueba+2026&responsableCalidad=900002");
    await captura(p, "EX03", "-combinados");
  } finally {
    await ponerCalidad(900002);
    await quitarNuevos(databaseUrl);
  }
  await boton(p, "Quitar filtros").click();
  await ve(p, TODOS);
  expect(consulta(p)).toBe("");
  for (const nombre of [PALABRA, CALIDAD_2, TECNICO_3]) {
    await expect(campo(p, nombre)).toHaveValue("");
  }

  await buscar("conectores")();
  await expect(recuento(p)).toHaveText("No hay expedientes con estos filtros.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Páginas" })).toHaveCount(0);
  await captura(p, "EX03", "-vacio");
  // Emptying the text is enough.
  await campo(p, PALABRA).fill("");
  await ve(p, TODOS);
});

test(titulo("EX04"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal, codexp, idresponsablecalidad)
      SELECT 900 + n, 'Sí', 'EXP-PRUEBA-' || n, 900004 FROM generate_series(1, 28) n`,
  );
  try {
    await p.goto(`${url}/condor/expedientes`);
    await expect(recuento(p)).toHaveText("31 expedientes · Página 1 de 2");
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(25);
    await expect(pagina(p, "Anterior")).toBeDisabled();
    await pagina(p, "Siguiente").press("Enter");
    await expect(recuento(p)).toHaveText("31 expedientes · Página 2 de 2");
    await expect(recuento(p)).toBeFocused();
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);
    await expect(pagina(p, "Siguiente")).toBeDisabled();
    expect(consulta(p)).toBe("?pagina=2");
    await captura(p, "EX04");

    // The record goes back to the same page.
    await enlace(p, 398).click();
    await expect(ficha(p)).toBeVisible();
    await volver(p).click();
    await expect(recuento(p)).toHaveText("31 expedientes · Página 2 de 2");
    await expect(enlace(p, 398)).toBeFocused();

    await campo(p, CALIDAD_2).selectOption("900004");
    await expect(recuento(p)).toHaveText("28 expedientes · Página 1 de 2");
    expect(consulta(p)).toBe("?responsableCalidad=900004");
    await p.goto(`${url}/condor/expedientes?pagina=99`);
    await expect(recuento(p)).toHaveText("31 expedientes · Página 2 de 2");
    expect(consulta(p)).toBe("?pagina=2");
  } finally {
    await quitarNuevos(databaseUrl);
  }
});

test(titulo("EX05"), async ({ page: p, abrir, context }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/expedientes`);
  await ve(p, TODOS);
  await campo(p, TECNICO_3).selectOption("900003");
  await ve(p, [412, 398]);
  await campo(p, PALABRA).fill("0398");
  await boton(p, "Buscar").click();
  await ve(p, [398]);
  await p.reload();
  await ve(p, [398]);
  await expect(campo(p, PALABRA)).toHaveValue("0398");
  await expect(campo(p, TECNICO_3)).toHaveValue("900003");
  await captura(p, "EX05");

  const otra = await context.newPage();
  await otra.goto(p.url());
  await ve(otra, [398]);
  // Values that are not valid are dropped and the rest still filters; a person who is not in the list is seen.
  await otra.goto(`${url}/condor/expedientes?responsableCalidad=x&pagina=0&q=0412`);
  await ve(otra, [412]);
  await otra.goto(`${url}/condor/expedientes?jefeProyecto=7`);
  await expect(recuento(otra)).toHaveText("No hay expedientes con estos filtros.");
  await expect(campo(otra, TECNICO_3).locator("option:checked")).toHaveText("N.º 7");
  await otra.close();

  await p.goBack();
  await ve(p, [412, 398]);
  await expect(campo(p, PALABRA)).toHaveValue("");
  await p.goBack();
  await ve(p, TODOS);
  await expect(campo(p, TECNICO_3)).toHaveValue("");
  await p.goForward();
  await ve(p, [412, 398]);
});

test(`${titulo("EX06")} [CON-019/ficha-del-expediente]`, async ({ page: p, abrir, context }) => {
  const { url } = await abrir(ADMIN);
  const lista = "/condor/expedientes?jefeProyecto=900003&q=prueba";
  await p.goto(`${url}${lista}`);
  await ve(p, [412, 398]);
  // Anywhere in the row: the link of its code covers the other cells.
  const celda = await resultados(p).getByRole("cell", { name: "RAC-PRUEBA-B" }).boundingBox();
  await p.mouse.click((celda?.x ?? 0) + 20, (celda?.y ?? 0) + 10);
  await expect(encabezado(p)).toHaveText("Expediente EXP-2026-0398");
  await expect(encabezado(p)).toBeFocused();
  await expect(ficha(p)).toBeVisible();
  expect(direccion(p)).toBe("/condor/expedientes/398");
  await expect(menu(p).locator("[aria-current]")).toHaveText(["Expedientes"]);
  await captura(p, "EX06", "-a-ficha");
  // Reloading keeps where it came from.
  await p.reload();
  await volver(p).click();
  await ve(p, [412, 398]);
  expect(direccion(p)).toBe(lista);
  await expect(campo(p, PALABRA)).toHaveValue("prueba");
  await expect(enlace(p, 398)).toBeFocused();
  await captura(p, "EX06", "-b-vuelta");

  await enlace(p, 412).click();
  await expect(ficha(p)).toBeVisible();
  await p.goBack();
  await ve(p, [412, 398]);
  expect(direccion(p)).toBe(lista);

  const [otra] = await Promise.all([
    context.waitForEvent("page"),
    enlace(p, 412).click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(encabezado(otra)).toHaveText("Expediente EXP-2026-0412");
  await expect(otra.getByRole("link", { name: "Ir a las peticiones" })).toBeVisible();
  await otra.close();

  // From a petition it still goes back to the petition.
  await p.goto(`${url}/condor/peticiones/1?expediente=412`);
  await p.getByRole("link", { name: "Ver expediente" }).click();
  await expect(volver(p)).toHaveCount(0);
  await p.getByRole("link", { name: "Volver a la petición" }).click();
  await expect(p.getByRole("heading", { name: "Petición 1", level: 2 })).toBeFocused();
  expect(direccion(p)).toBe("/condor/peticiones/1?expediente=412");
});

test(titulo("EX07"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/expedientes`);
  await ve(p, TODOS);
  await campo(p, CALIDAD_2).focus();
  await p.keyboard.press("Tab");
  await expect(campo(p, PALABRA)).toBeFocused();
  await p.keyboard.type("prueba-3");
  // Half written it does not search yet.
  expect(consulta(p)).toBe("");
  await p.keyboard.press("Enter");
  await ve(p, [398, 305]);
  await expect(campo(p, PALABRA)).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(boton(p, "Buscar")).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(campo(p, TECNICO_3)).toBeFocused();
  await p.keyboard.type("Persona Prueba04");
  await ve(p, [305]);
  await p.keyboard.press("Tab");
  await expect(boton(p, "Quitar filtros")).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(enlace(p, 305)).toBeFocused();
  await captura(p, "EX07");
  await p.keyboard.press("Enter");
  await expect(encabezado(p)).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(volver(p)).toBeFocused();
  await p.keyboard.press("Enter");
  await ve(p, [305]);
  await expect(enlace(p, 305)).toBeFocused();
  await boton(p, "Quitar filtros").press("Enter");
  await ve(p, TODOS);
  await expect(boton(p, "Quitar filtros")).toBeFocused();
});

test(titulo("EX08"), async ({ page: p, abrir }) => {
  const puerta = await abrir(ADMIN);
  const aviso = p.getByRole("alert");
  puerta.rutaCaida = "/api/solicitudes/opciones";
  await p.goto(`${puerta.url}/condor/expedientes`);
  await ve(p, TODOS);
  await expect(aviso).toContainText("No se han podido cargar las opciones de los filtros.");
  puerta.rutaCaida = undefined;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(aviso).toHaveCount(0);

  puerta.apiCaida = true;
  await campo(p, TECNICO_3).selectOption("900003");
  await expect(aviso).toContainText("No se han podido cargar los expedientes.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await captura(p, "EX08", "-a-fallo");
  puerta.apiCaida = false;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await ve(p, [412, 398]);
  await expect(aviso).toHaveCount(0);

  let seguir = () => {};
  puerta.espera = new Promise((r) => {
    seguir = r;
  });
  await campo(p, TECNICO_3).selectOption("900004");
  await expect(recuento(p)).toHaveText("Buscando expedientes…");
  puerta.espera = undefined;
  seguir();
  await ve(p, [305]);

  puerta.sesionCerrada = true;
  await campo(p, CALIDAD_2).selectOption("900002");
  await expect(aviso).toHaveText("Su sesión ha caducado. Volver a entrar");
  await captura(p, "EX08", "-b-sesion");
});

test(titulo("EX09"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  // Long values without spaces in every text column.
  await ejecutar(
    databaseUrl,
    `INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal, codexp, nemotecnico,
      fechainiciocontrato, fechafincontrato) VALUES (900, 'Sí', '${"CODIGO_DE_PRUEBA".repeat(5)}',
      '${"NEMOTECNICO_DE_PRUEBA".repeat(12)}', '2026-01-15', '2027-12-31')`,
    `INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
      VALUES (900900, 'prueba900@example.invalid', '${"PersonaPrueba".repeat(6)}')`,
    `INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpedienteresponsable,
      idexpediente, idusuario, esjefeproyecto) VALUES (900, 900, 900900, 'Sí')`,
    `INSERT INTO expedientes_legacy.tbracs (idrac, rac) VALUES (900, '${"RAC_DE_PRUEBA".repeat(8)}')`,
    `INSERT INTO expedientes_legacy.tbexpedientesracs (idracexpediente, idexpediente, idrac)
      VALUES (900, 900, 900)`,
  );
  const cdp = await p.context().newCDPSession(p);
  try {
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.goto(`${url}/condor/expedientes`);
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1366, 1280, 940, 390, 360]) {
        await p.setViewportSize({ width, height: 768 });
        await p.reload();
        await expect(recuento(p)).toHaveText("4 expedientes");
        await sinDesplazamiento(p, width);
        const sobra = await resultados(p).evaluate((r) => r.scrollWidth - r.clientWidth);
        expect(sobra).toBeLessThanOrEqual(0);
        await captura(p, "EX09", `-${tema.toLowerCase()}-${width}`);
        await captura(resultados(p), "EX09", `-${tema.toLowerCase()}-${width}-lista`);
      }
    }
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM expedientes_legacy.tbexpedientesracs WHERE idracexpediente = 900",
      "DELETE FROM expedientes_legacy.tbracs WHERE idrac = 900",
    );
    await quitarNuevos(databaseUrl);
    await ejecutar(
      databaseUrl,
      "DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = 900900",
    );
  }
  // As the browser exposes it: the cards of the narrow width are still a table.
  await p.reload();
  await ve(p, TODOS);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const roles = nodes.filter((n) => !n.ignored).map((n) => String(n.role?.value));
  const cuantos = Object.fromEntries(
    ["table", "columnheader", "rowheader", "cell"].map((r) => [
      r,
      roles.filter((rol) => rol === r).length,
    ]),
  );
  guardarSalida("EX09", `Árbol de accesibilidad a 360: ${JSON.stringify(cuantos)}\n`);
  expect(cuantos).toEqual({ table: 1, columnheader: 6, rowheader: 3, cell: 15 });
});

testSinBase(titulo("EX10"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/expedientes`);
  await expect(p.getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar los expedientes porque no hay base de datos. Reintentar",
  );
  await captura(p, "EX10");
});
