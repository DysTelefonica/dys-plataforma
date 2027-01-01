import { expect, type Page } from "@playwright/test";
import pg from "pg";
import {
  captura,
  guardarSalida,
  testConBase as test,
  test as testSinBase,
  titulo,
} from "./ayudas.js";

const CALIDAD = { permisos: { EsUsuarioCalidad: true }, cambios: { sub: "900002" } };
const ADMIN = { permisos: { EsUsuarioAdministrador: true }, cambios: { sub: "900001" } };
const TECNICO = { permisos: { EsUsuarioTecnico: true }, cambios: { sub: "900003" } };

/** Codes of `seed-solicitudes.ts`, newest first. */
const TODAS = [
  "PCSUB-2026-0031",
  "CDCASUB-2026-0019",
  "PC-2026-0142",
  "CDCA-2026-0089",
  "CDCA-2026-0074",
  "PC-2026-0118",
];
const PENDIENTES = TODAS.slice(1, 5);

const filtros = (p: Page) => p.getByRole("search", { name: "Filtros de solicitudes" });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const casilla = (p: Page, name: string) => filtros(p).getByRole("checkbox", { name, exact: true });
const selector = (p: Page, name: string) => filtros(p).getByLabel(name, { exact: true });
const buscador = (p: Page) => filtros(p).getByRole("searchbox");
const pagina = (p: Page, name: "Anterior" | "Siguiente") =>
  resultados(p).getByRole("button", { name });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const actual = (p: Page) => menu(p).locator("[aria-current]");

const veCodigos = (p: Page, codigos: string[]) =>
  expect(resultados(p).getByRole("rowheader")).toHaveText(codigos);
const consulta = (p: Page) => decodeURIComponent(new URL(p.url()).search);
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

async function ejecutar(databaseUrl: string, ...ordenes: string[]): Promise<void> {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    for (const orden of ordenes) await cliente.query(orden);
  } finally {
    await cliente.end();
  }
}

test(`${titulo("SO01")} [CON-008/columnas-del-listado] [CON-008/nombre-del-tipo]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  const ponerNemotecnico = (valor: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = ${valor} WHERE idexpediente = 210`,
    );
  await ponerNemotecnico("NULL");
  try {
    await p.goto(`${url}/condor/solicitudes`);
    await expect(recuento(p)).toHaveText("6 solicitudes");
  } finally {
    await ponerNemotecnico("'NEMO-PRUEBA-210'");
  }
  await expect(resultados(p).getByRole("columnheader")).toHaveText([
    "Código",
    "Estado",
    "Tipo",
    "Nemotécnico",
    "Responsable técnico",
    "Responsable de calidad",
  ]);
  const sub = "de subcontratista";
  const filas: [string, string, string, string, string][] = [
    ["DESARROLLO TÉCNICO", `Propuesta de Cambio ${sub}`, "NEMO-PRUEBA-412", "03", "02"],
    ["MODIFICACIÓN", `Concesión/Desviación ${sub}`, "N/A", "01", "04"],
    ["REGISTRO", "Propuesta de Cambio", "NEMO-PRUEBA-412", "03", "02"],
    ["VALIDACIÓN", "Concesión/Desviación", "NEMO-PRUEBA-398", "03", "02"],
    ["Rechazado", "Concesión/Desviación", "NEMO-PRUEBA-398", "03", "02"],
    ["APROBADA", "Propuesta de Cambio", "NEMO-PRUEBA-305", "04", "02"],
  ];
  await veCodigos(p, TODAS);
  for (const [i, [estado, tipo, nemotecnico, tecnico, calidad]] of filas.entries()) {
    await expect(
      resultados(p)
        .getByRole("row")
        .nth(i + 1)
        .getByRole("cell"),
    ).toHaveText([
      estado,
      tipo,
      nemotecnico,
      `Persona Prueba${tecnico}`,
      `Persona Prueba${calidad}`,
    ]);
  }
  await expect(resultados(p).locator("a, button")).toHaveCount(0);
  await captura(p, "SO01");
});

test(titulo("SO02"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const elegir = (etiqueta: string, opcion: string) => () =>
    selector(p, etiqueta).selectOption({ label: opcion });
  const casos: [string, () => Promise<unknown>, string, string[]][] = [
    [
      "texto",
      async () => {
        await buscador(p).fill("cdca-2026");
        await filtros(p).getByRole("button", { name: "Buscar" }).click();
      },
      "?q=cdca-2026",
      ["CDCA-2026-0089", "CDCA-2026-0074"],
    ],
    [
      "mias",
      () => casilla(p, "Solo mis solicitudes").check(),
      "?soloMias=true",
      TODAS.filter((c) => c !== "CDCASUB-2026-0019"),
    ],
    [
      "tipo",
      elegir("Tipo", "Propuesta de Cambio de subcontratista"),
      "?tipo=PC_SUB",
      ["PCSUB-2026-0031"],
    ],
    [
      "estados",
      async () => {
        await casilla(p, "APROBADA").check();
        await casilla(p, "DESARROLLO TÉCNICO").check();
      },
      "?estado=3,8",
      ["PCSUB-2026-0031", "PC-2026-0118"],
    ],
    [
      "suministrador",
      elegir("Suministrador", "SUM-B"),
      "?suministrador=2",
      ["CDCA-2026-0089", "CDCA-2026-0074"],
    ],
    [
      "tecnico",
      elegir("Responsable técnico", "Persona Prueba04"),
      "?responsableTecnico=900004",
      ["PC-2026-0118"],
    ],
    [
      "calidad",
      elegir("Responsable de calidad", "Persona Prueba04"),
      "?responsableCalidad=900004",
      ["CDCASUB-2026-0019"],
    ],
  ];
  for (const [nombre, filtrar, direccion, codigos] of casos) {
    await p.goto(`${url}/condor/solicitudes`);
    await veCodigos(p, TODAS);
    await filtrar();
    await veCodigos(p, codigos);
    expect(consulta(p)).toBe(direccion);
    if (nombre === "mias") {
      await expect(selector(p, "Responsable técnico")).toBeDisabled();
      await expect(selector(p, "Responsable de calidad")).toBeDisabled();
    }
    await captura(p, "SO02", `-${nombre}`);
  }
});

test(`${titulo("SO03")} [CON-008/quitar-filtros]`, async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/solicitudes`);
  await selector(p, "Tipo").selectOption("CD_CA");
  await casilla(p, "Rechazado").check();
  // Typed but not searched: the next filter takes it too.
  await buscador(p).fill("0074");
  await selector(p, "Suministrador").selectOption({ label: "SUM-B" });
  await veCodigos(p, ["CDCA-2026-0074"]);
  expect(consulta(p)).toBe("?estado=9&q=0074&suministrador=2&tipo=CD_CA");
  await captura(p, "SO03", "-a-combinados");

  await filtros(p).getByRole("button", { name: "Quitar filtros" }).click();
  await veCodigos(p, TODAS);
  expect(consulta(p)).toBe("");
  await expect(buscador(p)).toHaveValue("");
  await expect(selector(p, "Tipo")).toHaveValue("");
  await expect(selector(p, "Suministrador")).toHaveValue("");
  await expect(filtros(p).getByRole("checkbox", { checked: true })).toHaveCount(0);
  await captura(p, "SO03", "-b-sin-filtros");
});

test(titulo("SO04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes?estado=3,8`);
  await veCodigos(p, ["PCSUB-2026-0031", "PC-2026-0118"]);
  await casilla(p, "Solo tareas pendientes").check();
  await veCodigos(p, PENDIENTES);
  expect(consulta(p)).toBe("?soloPendientes=true");
  await expect(casilla(p, "APROBADA")).toBeDisabled();
  await expect(casilla(p, "APROBADA")).not.toBeChecked();
  await expect(filtros(p)).toContainText("No se puede elegir con «Solo tareas pendientes».");
  await captura(p, "SO04");
  await casilla(p, "Solo tareas pendientes").uncheck();
  await veCodigos(p, TODAS);
  await expect(casilla(p, "APROBADA")).toBeEnabled();
});

test(titulo("SO05"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbsolicitudes
      (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
      SELECT 3000 + n, 412, 'PC', 'PC-PRUEBA-' || n, 1, '2026-01-01', 'Persona Prueba02'
      FROM generate_series(1, 25) n`,
  );
  try {
    await p.goto(`${url}/condor/solicitudes`);
    await expect(recuento(p)).toHaveText("31 solicitudes · Página 1 de 2");
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(25);
    await expect(pagina(p, "Anterior")).toBeDisabled();
    await pagina(p, "Siguiente").click();
    await expect(recuento(p)).toHaveText("31 solicitudes · Página 2 de 2");
    await expect(recuento(p)).toBeFocused();
    await expect(recuento(p)).toBeInViewport();
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);
    await expect(pagina(p, "Siguiente")).toBeDisabled();
    expect(consulta(p)).toBe("?pagina=2");
    await captura(p, "SO05");

    await selector(p, "Tipo").selectOption("PC");
    await expect(recuento(p)).toHaveText("27 solicitudes · Página 1 de 2");
    expect(consulta(p)).toBe("?tipo=PC");

    await p.goto(`${url}/condor/solicitudes?pagina=99`);
    await expect(recuento(p)).toHaveText("31 solicitudes · Página 2 de 2");
    expect(consulta(p)).toBe("?pagina=2");
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud BETWEEN 3001 AND 3025",
    );
  }
});

test(titulo("SO06"), async ({ page: p, abrir, context }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes`);
  await buscador(p).fill("2026-0");
  await buscador(p).press("Enter");
  await expect.poll(() => consulta(p)).toBe("?q=2026-0");
  await selector(p, "Responsable técnico").selectOption({ label: "Persona Prueba04" });
  await veCodigos(p, ["PC-2026-0118"]);
  const compartida = p.url();

  await p.goBack();
  await veCodigos(p, TODAS);
  await expect(selector(p, "Responsable técnico")).toHaveValue("");
  await expect(buscador(p)).toHaveValue("2026-0");
  await p.goBack();
  await expect(buscador(p)).toHaveValue("");
  await p.goForward();
  await p.goForward();
  await veCodigos(p, ["PC-2026-0118"]);

  await p.reload();
  await veCodigos(p, ["PC-2026-0118"]);
  await expect(selector(p, "Responsable técnico")).toHaveValue("900004");
  await expect(buscador(p)).toHaveValue("2026-0");
  await captura(p, "SO06", "-recargada");

  const otra = await context.newPage();
  await otra.goto(compartida);
  await veCodigos(otra, ["PC-2026-0118"]);
  await otra.close();
});

test(`${titulo("SO07")} [CON-002/abrir-buscador] [CON-002/abrir-tareas-pendientes]`, async ({
  page: p,
  abrir,
}) => {
  for (const [sufijo, pase] of [
    ["-a-admin", ADMIN],
    ["-b-calidad", CALIDAD],
  ] as const) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/`);
    await menu(p).getByRole("link", { name: "Solicitudes", exact: true }).click();
    await expect(p.getByRole("heading", { name: "Solicitudes", level: 1 })).toBeVisible();
    await veCodigos(p, TODAS);
    await expect(casilla(p, "Solo tareas pendientes")).not.toBeChecked();
    await expect(actual(p)).toHaveText(["Solicitudes"]);

    await menu(p).getByRole("link", { name: "Tareas pendientes" }).click();
    await veCodigos(p, PENDIENTES);
    await expect(casilla(p, "Solo tareas pendientes")).toBeChecked();
    await expect(actual(p)).toHaveText(["Tareas pendientes"]);
    await captura(p, "SO07", sufijo);

    await p.goto(`${url}/condor/`);
    await p
      .getByRole("main")
      .getByRole("link", { name: /^Tareas pendientes/ })
      .click();
    await veCodigos(p, PENDIENTES);
    await p.goBack();
    await p
      .getByRole("main")
      .getByRole("link", { name: /^Solicitudes/ })
      .click();
    await veCodigos(p, TODAS);
  }
});

test(`${titulo("SO08")} [CON-006/abrir-mis-solicitudes] [CON-006/abrir-tareas-pendientes]`, async ({
  page: p,
  abrir,
}) => {
  const { url } = await abrir(TECNICO);
  const suyas = TODAS.filter((c) => !["CDCASUB-2026-0019", "PC-2026-0118"].includes(c));
  await p.goto(`${url}/condor/`);
  await menu(p).getByRole("link", { name: "Mis solicitudes", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Mis solicitudes", level: 1 })).toBeVisible();
  await veCodigos(p, suyas);
  await expect(actual(p)).toHaveText(["Mis solicitudes"]);
  await expect(filtros(p).getByRole("checkbox")).toHaveCount(1);
  await expect(filtros(p).getByRole("combobox")).toHaveCount(0);
  await expect(filtros(p).getByText("Más filtros")).toHaveCount(0);
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p, "SO08", "-a-mis-solicitudes");

  await menu(p).getByRole("link", { name: "Tareas pendientes" }).click();
  await veCodigos(p, ["PCSUB-2026-0031"]);
  await captura(p, "SO08", "-b-pendientes");

  // A link shared by Calidad: the filters they cannot see do not apply.
  await p.goto(`${url}/condor/solicitudes?tipo=CD_CA&estado=9&suministrador=2`);
  await veCodigos(p, suyas);
});

test(titulo("SO09"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes?q=sin-resultados`);
  await expect(recuento(p)).toHaveText("No hay solicitudes con estos filtros.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Páginas" })).toHaveCount(0);
  await captura(p, "SO09");
});

test(titulo("SO10"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  await p.goto(`${puerta.url}/condor/solicitudes`);
  await veCodigos(p, TODAS);
  puerta.apiCaida = true;
  await selector(p, "Tipo").selectOption("CD_CA");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar las solicitudes.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await captura(p, "SO10", "-a-fallo");
  puerta.apiCaida = false;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await veCodigos(p, ["CDCA-2026-0089", "CDCA-2026-0074"]);
  await expect(p.getByRole("alert")).toHaveCount(0);

  puerta.sesionCerrada = true;
  await casilla(p, "Rechazado").check();
  await expect(p.getByRole("alert")).toHaveText("Su sesión ha caducado. Volver a entrar");
  await captura(p, "SO10", "-b-sesion");
});

test(titulo("SO11"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes`);
  await veCodigos(p, TODAS);
  await buscador(p).focus();
  await p.keyboard.type("2026-0");
  await p.keyboard.press("Enter");
  await expect.poll(() => consulta(p)).toBe("?q=2026-0");
  await expect(buscador(p)).toBeFocused();
  // «Buscar», two checkboxes, «Más filtros» and «Tipo» come before the states.
  for (let i = 0; i < 8; i++) await p.keyboard.press("Tab");
  await expect(casilla(p, "DESARROLLO TÉCNICO")).toBeFocused();
  await p.keyboard.press("Space");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Space");
  await expect(casilla(p, "MODIFICACIÓN")).toBeFocused();
  await veCodigos(p, ["PCSUB-2026-0031", "CDCASUB-2026-0019"]);
  expect(consulta(p)).toBe("?estado=3,4&q=2026-0");
  await captura(p, "SO11");

  await buscador(p).focus();
  await p.keyboard.press("Control+A");
  await p.keyboard.press("Delete");
  await expect.poll(() => consulta(p)).toBe("?estado=3,4");
});

test(titulo("SO12"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes`);
  const cdp = await p.context().newCDPSession(p);
  for (const tema of ["Claro", "Oscuro"]) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
    await p.getByRole("menuitemradio", { name: tema }).click();
    for (const width of [1366, 1000, 390, 360]) {
      await p.setViewportSize({ width, height: 768 });
      await p.reload();
      await veCodigos(p, TODAS);
      await sinDesplazamiento(p, width);
      await captura(p, "SO12", `-${tema.toLowerCase()}-${width}`);
      await captura(resultados(p), "SO12", `-${tema.toLowerCase()}-${width}-lista`);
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
  guardarSalida("SO12", `Árbol de accesibilidad a 360: ${JSON.stringify(cuantos)}\n`);
  expect(cuantos).toEqual({ table: 1, columnheader: 6, rowheader: 6, cell: 30 });
  await p.getByText("Más filtros").click();
  await sinDesplazamiento(p, 360);
  await captura(filtros(p), "SO12", "-oscuro-360-filtros");
});

testSinBase(titulo("SO13"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes`);
  await expect(p.getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar las solicitudes porque no hay base de datos. Reintentar",
  );
  await captura(p, "SO13");
});
