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

/** Fecha alta of each petition of `seed-historial.ts`, newest first: it tells them apart. */
const RECHAZADA = "26/12/2026";
const SIN_VINCULAR = "22/12/2026";
const VINCULADA = "19/12/2026";
const TODAS = [RECHAZADA, SIN_VINCULAR, VINCULADA];
const NOMBRE = "Peticiones de sub-suministradores";
const AL_REVES = "La fecha desde del filtro no puede ser posterior a la fecha hasta.";
const NO_VALIDAS = "Las fechas del filtro deben ser fechas válidas o quedar vacías.";

const filtros = (p: Page) => p.getByRole("search", { name: "Filtros de peticiones" });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const campo = (p: Page, name: string) => filtros(p).getByLabel(name, { exact: true });
const boton = (p: Page, name: string) => filtros(p).getByRole("button", { name });
const pagina = (p: Page, name: "Anterior" | "Siguiente") =>
  resultados(p).getByRole("button", { name });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });

const ve = (p: Page, fechas: string[]) =>
  expect(resultados(p).locator('[data-l="Fecha alta"]')).toHaveText(fechas);
const consulta = (p: Page) => decodeURIComponent(new URL(p.url()).search);

test(`${titulo("PE01")} [CON-015/columnas-del-listado]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion)
      VALUES (900, 999, 998, '<b>x</b>', 'APROBADA', '2026-12-28 00:30:00', 'Persona Prueba09')`,
  );
  try {
    await p.goto(`${url}/condor/peticiones`);
    await expect(recuento(p)).toHaveText("4 peticiones");
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub = 900",
    );
  }
  await expect(resultados(p).getByRole("columnheader")).toHaveText([
    "Expediente",
    "Nemotécnico",
    "Sub-suministrador",
    "Tipo",
    "Resultado",
    "ID Solicitud",
    "Resp. Calidad",
    "Fecha alta",
  ]);
  const filas = [
    ["N/A", "N/A", "N/A", "<b>x</b>", "Aprobada", "Pendiente", "N/A", "28/12/2026"],
    ["412", "412", "SUB-C", "CDCASUB", "Rechazada", "Pendiente", "02", RECHAZADA],
    ["210", "210", "SUB-D", "CDCASUB", "Aprobada", "Pendiente", "04", SIN_VINCULAR],
    ["412", "412", "SUB-C", "PCSUB", "Aprobada", "1003", "02", VINCULADA],
  ].map(([exp, nemo, sub, tipo, resultado, solicitud, calidad, alta]) => [
    exp === "N/A" ? exp : `EXP-2026-0${exp}`,
    nemo === "N/A" ? nemo : `NEMO-PRUEBA-${nemo}`,
    ...[sub, tipo, resultado, solicitud],
    calidad === "N/A" ? calidad : `Persona Prueba${calidad}`,
    alta,
  ]);
  for (const [i, valores] of filas.entries()) {
    const fila = resultados(p)
      .getByRole("row")
      .nth(i + 1);
    await expect(fila.locator("th, td")).toHaveText(valores as string[]);
  }
  await expect(resultados(p).getByRole("link", { name: "N/A, petición 900" })).toHaveAttribute(
    "href",
    "/condor/peticiones/900",
  );
  await captura(p, "PE01");
});

test(titulo("PE02"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const elegir = (etiqueta: string, label: string) => () =>
    campo(p, etiqueta).selectOption({ label });
  const escribir = (etiqueta: string, fecha: string) => async () => {
    await campo(p, etiqueta).fill(fecha);
    await boton(p, "Buscar").click();
  };
  const casos: [string, () => Promise<unknown>, string, string[]][] = [
    [
      "subsuministrador",
      elegir("Sub-suministrador", "SUB-D"),
      "?subsuministrador=4",
      [SIN_VINCULAR],
    ],
    [
      "expediente",
      elegir("Expediente", "EXP-2026-0412 - NEMO-PRUEBA-412"),
      "?expediente=412",
      [RECHAZADA, VINCULADA],
    ],
    // The day of the limit is included in both.
    [
      "desde",
      escribir("Alta desde", "2026-12-22"),
      "?fechaDesde=2026-12-22",
      [RECHAZADA, SIN_VINCULAR],
    ],
    [
      "hasta",
      escribir("Alta hasta", "2026-12-22"),
      "?fechaHasta=2026-12-22",
      [SIN_VINCULAR, VINCULADA],
    ],
    ["aprobada", elegir("Resultado", "Aprobada"), "?resultado=APROBADA", [SIN_VINCULAR, VINCULADA]],
    ["rechazada", elegir("Resultado", "Rechazada"), "?resultado=RECHAZADA", [RECHAZADA]],
    [
      "vinculadas",
      elegir("Vinculación a Condor", "Vinculadas"),
      "?vinculacion=VINCULADA",
      [VINCULADA],
    ],
    [
      "pendientes",
      elegir("Vinculación a Condor", "Pendientes"),
      "?vinculacion=PENDIENTE",
      [RECHAZADA, SIN_VINCULAR],
    ],
    [
      "calidad",
      elegir("Responsable de calidad", "Persona Prueba04"),
      "?responsableCalidad=900004",
      [SIN_VINCULAR],
    ],
  ];
  for (const [nombre, filtrar, direccion, fechas] of casos) {
    await p.goto(`${url}/condor/peticiones`);
    await ve(p, TODAS);
    await filtrar();
    await ve(p, fechas);
    expect(consulta(p)).toBe(direccion);
    await captura(p, "PE02", `-${nombre}`);
  }
});

test(titulo("PE03"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/peticiones`);
  await ve(p, TODAS);
  await campo(p, "Expediente").selectOption("412");
  await ve(p, [RECHAZADA, VINCULADA]);
  // Typed without pressing «Buscar»: the next control takes it too.
  await campo(p, "Alta hasta").fill("2026-12-25");
  // `selectOption` does not move the focus, as a person would.
  await campo(p, "Resultado").focus();
  await campo(p, "Resultado").selectOption("APROBADA");
  await campo(p, "Vinculación a Condor").selectOption("VINCULADA");
  await ve(p, [VINCULADA]);
  expect(consulta(p)).toBe(
    "?expediente=412&fechaHasta=2026-12-25&resultado=APROBADA&vinculacion=VINCULADA",
  );
  await captura(p, "PE03", "-a-combinados");

  await boton(p, "Quitar filtros").click();
  await ve(p, TODAS);
  expect(consulta(p)).toBe("");
  await expect(campo(p, "Alta hasta")).toHaveValue("");
  for (const nombre of ["Expediente", "Resultado", "Vinculación a Condor"]) {
    await expect(campo(p, nombre)).toHaveValue("");
  }
  await captura(p, "PE03", "-b-sin-filtros");
});

test(titulo("PE04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const pedidas: string[] = [];
  p.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith("/api/peticiones")) pedidas.push(r.url());
  });
  await p.goto(`${url}/condor/peticiones`);
  await ve(p, TODAS);
  await campo(p, "Alta hasta").fill("2026-12-19");
  await campo(p, "Alta desde").fill("2026-12-26");
  await boton(p, "Buscar").click();
  const avisa = async (texto: string) => {
    await expect(filtros(p).getByRole("alert")).toHaveText(texto);
    for (const nombre of ["Alta desde", "Alta hasta"]) {
      await expect(campo(p, nombre)).toHaveAttribute("aria-invalid", "true");
      await expect(campo(p, nombre)).toHaveAccessibleDescription(texto);
    }
    await expect(recuento(p)).toHaveText("Corrija las fechas para ver las peticiones.");
    await expect(p.getByRole("table")).toHaveCount(0);
  };
  await avisa(AL_REVES);
  await captura(p, "PE04", "-a-al-reves");
  // Nothing typed is lost, not even on reloading, and the server is not asked.
  await p.reload();
  await avisa(AL_REVES);
  await expect(campo(p, "Alta desde")).toHaveValue("2026-12-26");
  await expect(campo(p, "Alta hasta")).toHaveValue("2026-12-19");
  expect(pedidas.filter((u) => u.includes("fechaDesde"))).toEqual([]);

  await campo(p, "Alta hasta").fill("2026-12-26");
  await campo(p, "Alta hasta").press("Enter");
  await expect(campo(p, "Alta hasta")).toBeFocused();
  await ve(p, [RECHAZADA]);
  await expect(filtros(p).getByRole("alert")).toHaveCount(0);

  await boton(p, "Quitar filtros").click();
  await ve(p, TODAS);
  // A day that does not exist: the browser has no date for it.
  await campo(p, "Alta desde").focus();
  await p.keyboard.type("31022026");
  await p.keyboard.press("Enter");
  await avisa(NO_VALIDAS);
  const loEscrito = () =>
    campo(p, "Alta desde").evaluate((i: HTMLInputElement) => i.validity.badInput);
  expect(await loEscrito()).toBe(true);
  await captura(p, "PE04", "-b-no-existe");
  await boton(p, "Quitar filtros").click();
  await ve(p, TODAS);
  await expect(filtros(p).getByRole("alert")).toHaveCount(0);
  expect(await loEscrito()).toBe(false);
});

test(titulo("PE05"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion)
      SELECT 900 + n, 412, 3, 'PCSUB', 'APROBADA', '2026-01-01', 'Persona Prueba09'
      FROM generate_series(1, 28) n`,
  );
  try {
    await p.goto(`${url}/condor/peticiones`);
    await expect(recuento(p)).toHaveText("31 peticiones · Página 1 de 2");
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(25);
    await expect(pagina(p, "Anterior")).toBeDisabled();
    await pagina(p, "Siguiente").press("Enter");
    await expect(recuento(p)).toHaveText("31 peticiones · Página 2 de 2");
    await expect(recuento(p)).toBeFocused();
    await expect(recuento(p)).toBeInViewport();
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);
    await expect(pagina(p, "Siguiente")).toBeDisabled();
    expect(consulta(p)).toBe("?pagina=2");
    await captura(p, "PE05");

    await campo(p, "Resultado").selectOption("APROBADA");
    await expect(recuento(p)).toHaveText("30 peticiones · Página 1 de 2");
    expect(consulta(p)).toBe("?resultado=APROBADA");

    await p.goto(`${url}/condor/peticiones?pagina=99`);
    await expect(recuento(p)).toHaveText("31 peticiones · Página 2 de 2");
    expect(consulta(p)).toBe("?pagina=2");
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub > 900",
    );
  }
});

test(titulo("PE06"), async ({ page: p, abrir, context }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones`);
  await ve(p, TODAS);
  await campo(p, "Alta desde").fill("2026-12-22");
  await boton(p, "Buscar").click();
  await ve(p, [RECHAZADA, SIN_VINCULAR]);
  await campo(p, "Sub-suministrador").selectOption({ label: "SUB-D" });
  await ve(p, [SIN_VINCULAR]);
  const compartida = p.url();

  await p.goBack();
  await ve(p, [RECHAZADA, SIN_VINCULAR]);
  await expect(campo(p, "Sub-suministrador")).toHaveValue("");
  await expect(campo(p, "Alta desde")).toHaveValue("2026-12-22");
  await p.goBack();
  await ve(p, TODAS);
  await expect(campo(p, "Alta desde")).toHaveValue("");
  await p.goForward();
  await p.goForward();
  await ve(p, [SIN_VINCULAR]);

  await p.reload();
  await ve(p, [SIN_VINCULAR]);
  await expect(campo(p, "Alta desde")).toHaveValue("2026-12-22");
  await expect(campo(p, "Sub-suministrador")).toHaveValue("4");
  await captura(p, "PE06", "-recargada");

  const otra = await context.newPage();
  await otra.goto(compartida);
  await ve(otra, [SIN_VINCULAR]);
  // Values that are not valid are dropped and the rest still filters.
  await otra.goto(`${url}/condor/peticiones?resultado=OTRO&fechaDesde=ayer&expediente=210`);
  await ve(otra, [SIN_VINCULAR]);
  await otra.close();
});

/** Opens the list from the menu and from the home card, and sees every petition. */
async function abreDesdeMenuEInicio(p: Page, url: string): Promise<void> {
  await p.goto(`${url}/condor/`);
  await menu(p).getByRole("link", { name: NOMBRE, exact: true }).click();
  await expect(p.getByRole("heading", { name: NOMBRE, level: 1 })).toBeVisible();
  await expect(menu(p).locator("[aria-current]")).toHaveText([NOMBRE]);
  await ve(p, TODAS);
  await p.goBack();
  await p
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${NOMBRE}`) })
    .click();
  await ve(p, TODAS);
}

test(`${titulo("PE07")} [CON-002/abrir-peticiones]`, async ({ page: p, abrir }) => {
  for (const [sufijo, pase] of [
    ["-a-admin", ADMIN],
    ["-b-calidad", CALIDAD],
  ] as const) {
    await abreDesdeMenuEInicio(p, (await abrir(pase)).url);
    await captura(p, "PE07", sufijo);
  }
});

test(`${titulo("PE08")} [CON-006/abrir-peticiones-en-consulta]`, async ({ page: p, abrir }) => {
  await abreDesdeMenuEInicio(p, (await abrir(TECNICO)).url);
  // Expediente 210 is not theirs, and they have every filter.
  await campo(p, "Expediente").selectOption("210");
  await ve(p, [SIN_VINCULAR]);
  await expect(filtros(p).getByRole("combobox")).toHaveCount(5);
  await expect(p.getByRole("main").getByText(/nueva petición/i)).toHaveCount(0);
  await captura(p, "PE08");
});

test(titulo("PE09"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones?fechaDesde=2026-12-27`);
  await expect(recuento(p)).toHaveText("No hay peticiones con estos filtros.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Páginas" })).toHaveCount(0);
  await captura(p, "PE09");
});

test(titulo("PE10"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  puerta.rutaCaida = "/api/peticiones/opciones";
  await p.goto(`${puerta.url}/condor/peticiones`);
  await ve(p, TODAS);
  await expect(p.getByRole("alert")).toContainText(
    "No se han podido cargar las opciones de los filtros.",
  );
  puerta.rutaCaida = undefined;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(p.getByRole("alert")).toHaveCount(0);

  puerta.apiCaida = true;
  await campo(p, "Resultado").selectOption("RECHAZADA");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar las peticiones.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await captura(p, "PE10", "-a-fallo");
  puerta.apiCaida = false;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await ve(p, [RECHAZADA]);
  await expect(p.getByRole("alert")).toHaveCount(0);

  let seguir = () => {};
  puerta.espera = new Promise((r) => {
    seguir = r;
  });
  await campo(p, "Resultado").selectOption("APROBADA");
  await expect(recuento(p)).toHaveText("Buscando peticiones…");
  puerta.espera = undefined;
  seguir();
  await ve(p, [SIN_VINCULAR, VINCULADA]);

  puerta.sesionCerrada = true;
  await campo(p, "Expediente").selectOption("412");
  await expect(p.getByRole("alert")).toHaveText("Su sesión ha caducado. Volver a entrar");
  await captura(p, "PE10", "-b-sesion");
});

test(titulo("PE11"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones`);
  await ve(p, TODAS);
  await campo(p, "Expediente").focus();
  await p.keyboard.press("Tab");
  await p.keyboard.type("22122026");
  // Half written it does not search yet: it does on leaving the field.
  expect(consulta(p)).toBe("");
  await p.keyboard.press("Enter");
  await ve(p, [RECHAZADA, SIN_VINCULAR]);
  await expect(campo(p, "Alta desde")).toBeFocused();
  while (!(await campo(p, "Alta hasta").evaluate((i) => i === document.activeElement))) {
    await p.keyboard.press("Tab");
  }
  await p.keyboard.type("22122026");
  while (!(await boton(p, "Buscar").evaluate((i) => i === document.activeElement))) {
    await p.keyboard.press("Tab");
  }
  await ve(p, [SIN_VINCULAR]);
  expect(consulta(p)).toBe("?fechaDesde=2026-12-22&fechaHasta=2026-12-22");
  // «Más filtros» and then «Resultado».
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  await expect(campo(p, "Resultado")).toBeFocused();
  await p.keyboard.type("Rech");
  await expect(recuento(p)).toHaveText("No hay peticiones con estos filtros.");
  await captura(p, "PE11");
  await boton(p, "Quitar filtros").press("Enter");
  await ve(p, TODAS);
  await expect(boton(p, "Quitar filtros")).toBeFocused();
});

test(titulo("PE12"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const ponerNemotecnico = (valor: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = '${valor}' WHERE idexpediente = 210`,
    );
  // The narrowest table, with a text without spaces.
  await ponerNemotecnico("NEMOTECNICO_DE_PRUEBA_LARGO_Y_SIN_ESPACIOS");
  try {
    await p.setViewportSize({ width: 1197, height: 768 });
    await p.goto(`${url}/condor/peticiones`);
    await ve(p, TODAS);
    await expect(resultados(p).getByRole("columnheader").first()).toBeInViewport();
    await sinDesplazamiento(p, 1197);
    await captura(p, "PE12", "-claro-1197-texto-largo");
  } finally {
    await ponerNemotecnico("NEMO-PRUEBA-210");
  }
  const cdp = await p.context().newCDPSession(p);
  for (const tema of ["Claro", "Oscuro"]) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
    await p.getByRole("menuitemradio", { name: tema }).click();
    for (const width of [1366, 1197, 1000, 390, 360]) {
      await p.setViewportSize({ width, height: 768 });
      await p.reload();
      await ve(p, TODAS);
      await sinDesplazamiento(p, width);
      await captura(p, "PE12", `-${tema.toLowerCase()}-${width}`);
      await captura(resultados(p), "PE12", `-${tema.toLowerCase()}-${width}-lista`);
    }
  }
  // As the browser exposes it: the cards of the narrow width are still a table.
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const roles = nodes.filter((n) => !n.ignored).map((n) => String(n.role?.value));
  const cuantos = Object.fromEntries(
    ["table", "columnheader", "rowheader", "cell"].map((r) => [
      r,
      roles.filter((rol) => rol === r).length,
    ]),
  );
  guardarSalida("PE12", `Árbol de accesibilidad a 360: ${JSON.stringify(cuantos)}\n`);
  expect(cuantos).toEqual({ table: 1, columnheader: 8, rowheader: 3, cell: 21 });
  await p.goto(`${url}/condor/peticiones?fechaDesde=2026-12-26&fechaHasta=2026-12-19`);
  await expect(filtros(p).getByRole("alert")).toHaveText(AL_REVES);
  await p.getByText("Más filtros").click();
  await sinDesplazamiento(p, 360);
  await captura(filtros(p), "PE12", "-oscuro-360-filtros");
});

testSinBase(titulo("PE13"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones`);
  await expect(p.getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar las peticiones porque no hay base de datos. Reintentar",
  );
  await captura(p, "PE13");
});
