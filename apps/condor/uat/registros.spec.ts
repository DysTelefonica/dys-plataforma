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

/** Date of each line of `seed-historial.ts`, newest first: it tells them apart. */
const CAMBIOS = [
  "28/12/2026 12:00:00",
  "21/12/2026 10:00:00",
  "20/12/2026 09:00:00",
  "18/12/2026 09:00:00",
] as const;
const [C_RAC, C_ESTADO, C_COSTE, C_RECHAZO] = CAMBIOS;
const ERRORES = ["23/12/2026 09:00:00", "22/12/2026 09:00:00", "21/12/2026 11:00:00"] as const;
const [E_GUARDAR, E_FLUJO, E_ADJUNTO] = ERRORES;
const AVISO = "Escriba un número entero entre 1 y 2147483647, solo con cifras.";
const R_CAMBIOS = "Registro de cambios";
const R_ERRORES = "Registro de errores";

const filtros = (p: Page) => p.getByRole("search", { name: /^Filtros del registro de/ });
const campo = (p: Page, name: string) => filtros(p).getByLabel(name, { exact: true });
const boton = (p: Page, name: string) => filtros(p).getByRole("button", { name });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const pagina = (p: Page, name: "Anterior" | "Siguiente") =>
  resultados(p).getByRole("button", { name });
const linea = (p: Page, fecha: string) => resultados(p).getByRole("button", { name: fecha });
const detalle = (p: Page) => p.getByRole("dialog");
const cuadro = (p: Page, name: string) => detalle(p).getByLabel(name, { exact: true });
const datos = (p: Page) =>
  detalle(p)
    .locator("dl")
    .evaluate((dl) =>
      [...dl.querySelectorAll("dt")].map((dt) => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
      ]),
    );
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const ve = (p: Page, fechas: readonly string[]) =>
  expect(resultados(p).getByRole("rowheader")).toHaveText(
    fechas.map((f) => `${f}, ver el detalle`),
  );
const consulta = (p: Page) => new URL(p.url()).search;

const insertarCambio = (databaseUrl: string, id: number, valores: string) =>
  ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tblogcambios (idlogcambio, fechahora, usuario, tabla, registro,
      tipooperacion, valoranterior, valornuevo) VALUES (${id}, ${valores})`,
  );
const quitarCambios = (databaseUrl: string) =>
  ejecutar(databaseUrl, "DELETE FROM condor_legacy.tblogcambios WHERE idlogcambio >= 900");

test(`${titulo("RG01")} [CON-018/abrir-registro-de-cambios] [CON-018/abrir-registro-de-errores]`, async ({
  page: p,
  abrir,
}) => {
  const registros = [
    [R_CAMBIOS, "cambios", CAMBIOS],
    [R_ERRORES, "errores", ERRORES],
  ] as const;
  const { url } = await abrir(ADMIN);
  for (const [nombre, ruta, todas] of registros) {
    await p.goto(`${url}/condor/`);
    await menu(p)
      .getByRole("list", { name: "Administración" })
      .getByRole("link", { name: nombre })
      .click();
    await expect(p.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
    await expect(menu(p).locator("[aria-current]")).toHaveText([nombre]);
    await ve(p, todas);
    await p.goBack();
    await p
      .getByRole("main")
      .getByRole("link", { name: new RegExp(`^${nombre}`) })
      .click();
    await ve(p, todas);
    expect(new URL(p.url()).pathname).toBe(`/condor/registros/${ruta}`);
  }
  // From one log to the other, nothing of the first one stays.
  await boton(p, "Buscar").waitFor();
  await campo(p, "Procedimiento").fill("sin aplicar");
  await menu(p).getByRole("link", { name: R_CAMBIOS }).click();
  await ve(p, CAMBIOS);
  await expect(campo(p, "ID Registro")).toHaveValue("");

  for (const [sufijo, pase] of [
    ["-calidad", CALIDAD],
    ["-tecnico", TECNICO],
  ] as const) {
    const puerta = await abrir(pase);
    await p.goto(`${puerta.url}/condor/`);
    await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toBeVisible();
    await expect(p.getByText(/Administración|Registro de/)).toHaveCount(0);
    for (const [nombre, ruta] of registros) {
      await p.goto(`${puerta.url}/condor/registros/${ruta}?usuario=Persona+Prueba02`);
      await expect(p.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
      await expect(p.getByRole("alert")).toHaveText(
        `El registro de ${ruta} solo está disponible para el perfil Administrador.`,
      );
      await expect(filtros(p)).toHaveCount(0);
      await expect(p.getByRole("table")).toHaveCount(0);
      await captura(p, "RG01", `${sufijo}-${ruta}`);
    }
  }
});

test(`${titulo("RG02")} [CON-020/consulta-en-lectura] [CON-020/ver-detalle]`, async ({
  page: p,
  abrir,
}) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/registros/cambios`);
  await expect(recuento(p)).toHaveText("4 cambios");
  await expect(resultados(p).getByRole("columnheader")).toHaveText([
    "Fecha y hora",
    "Usuario",
    "Tabla",
    "ID Registro",
    "Campo",
    "Valor anterior",
    "Valor nuevo",
    "Operación",
  ]);
  await ve(p, CAMBIOS);
  await expect(resultados(p).getByRole("row").nth(1).getByRole("cell")).toHaveText([
    "Persona Prueba09",
    "tbDatosCDCA",
    "1002",
    "observacionesRAC",
    /^<b>Falta<\/b> el ensayo\. Observación larga inventada\. .*…$/,
    "N/A",
    "DESHACER RECHAZO",
  ]);
  await captura(p, "RG02", "-a-lista");

  await linea(p, C_RECHAZO).click();
  await expect(detalle(p).getByRole("heading")).toHaveText("Detalle del cambio");
  expect(await datos(p)).toEqual([
    ["N.º de línea", "2"],
    ["Fecha y hora", C_RECHAZO],
    ["Usuario", "Persona Prueba02"],
    ["Suplantado por", "Persona Prueba01"],
    ["Tabla", "tbSolicitudes"],
    ["ID Registro", "1004"],
    ["Campo", "idEstadoInterno"],
    ["Operación", "RECHAZO CALIDAD: Falta actualizar el plano de la placa"],
  ]);
  await expect(cuadro(p, "Valor anterior")).toHaveValue("4 (MODIFICACIÓN)");
  await expect(cuadro(p, "Valor nuevo")).toHaveValue("3 (DESARROLLO TÉCNICO)");
  await captura(p, "RG02", "-b-suplantado");
});

test(`${titulo("RG03")} [CON-021/consulta-en-lectura] [CON-021/ver-detalle]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tblogerrores (idlogerror, fechahora, modulo, numeroerror,
      descripcionerror) VALUES (900, '2026-12-30 21:05:09', 'Entorno', -2147220991, 'Error inventado')`,
  );
  try {
    await p.goto(`${url}/condor/registros/errores`);
    await expect(recuento(p)).toHaveText("4 errores");
  } finally {
    await ejecutar(databaseUrl, "DELETE FROM condor_legacy.tblogerrores WHERE idlogerror = 900");
  }
  await expect(resultados(p).getByRole("columnheader")).toHaveText([
    "Fecha y hora",
    "Usuario",
    "Módulo",
    "N.º de error",
    "Descripción",
  ]);
  await ve(p, ["30/12/2026 21:05:09", ...ERRORES]);
  await expect(resultados(p).getByRole("row").nth(1).getByRole("cell")).toHaveText([
    "N/A",
    "Entorno",
    "-2147220991",
    "Error inventado",
  ]);
  await captura(p, "RG03", "-a-lista");

  await linea(p, "30/12/2026 21:05:09").click();
  expect(await datos(p)).toEqual([
    ["N.º de línea", "900"],
    ["Fecha y hora", "30/12/2026 21:05:09"],
    ["Usuario", "N/A"],
    ["Suplantado por", "N/A"],
    ["Módulo", "Entorno"],
    ["Procedimiento", "N/A"],
    ["N.º de error", "-2147220991"],
    ["Contexto", "N/A"],
  ]);
  await captura(p, "RG03", "-b-nulos");
  await detalle(p).getByRole("button", { name: "Cerrar" }).click();

  await linea(p, E_ADJUNTO).click();
  await expect(detalle(p).getByRole("heading")).toHaveText("Detalle del error");
  await expect(cuadro(p, "Descripción")).toHaveValue(
    "El archivo de origen no existe: C:\\Pruebas\\plano-inventado.pdf",
  );
  await expect(cuadro(p, "Contexto")).toHaveValue(
    "\n   en AdjuntosServicio.GuardarAdjuntoDesdeArchivo",
  );
  await captura(p, "RG03", "-c-contexto");
  await p.keyboard.press("Escape");
  await linea(p, E_FLUJO).click();
  expect(await datos(p)).toContainEqual(["Suplantado por", "Persona Prueba01"]);
});

test(`${titulo("RG04")} [CON-020/filtrar-el-registro] [CON-020/quitar-filtros] [CON-021/filtrar-el-registro] [CON-021/quitar-filtros]`, async ({
  page: p,
  abrir,
}) => {
  const { url } = await abrir(ADMIN);
  const elegir = (etiqueta: string, label: string) => () =>
    campo(p, etiqueta).selectOption({ label });
  const escribir = (etiqueta: string, valor: string) => async () => {
    await campo(p, etiqueta).fill(valor);
    await boton(p, "Buscar").click();
  };
  const casos: [string, string, () => Promise<unknown>, string, string[]][] = [
    [
      "cambios",
      "usuario",
      elegir("Usuario", "Persona Prueba02"),
      "?usuario=Persona+Prueba02",
      [C_ESTADO, C_RECHAZO],
    ],
    ["cambios", "tabla", elegir("Tabla", "tbDatosCDCA"), "?tabla=tbDatosCDCA", [C_RAC]],
    [
      "cambios",
      "registro",
      escribir("ID Registro", "1004"),
      "?registro=1004",
      [C_COSTE, C_RECHAZO],
    ],
    [
      "errores",
      "usuario",
      elegir("Usuario", "Persona Prueba03"),
      "?usuario=Persona+Prueba03",
      [E_ADJUNTO],
    ],
    [
      "errores",
      "modulo",
      elegir("Módulo", "WorkflowServicio"),
      "?modulo=WorkflowServicio",
      [E_FLUJO],
    ],
    // Part of the name, in any case.
    [
      "errores",
      "procedimiento",
      escribir("Procedimiento", "GUARDAR"),
      "?procedimiento=GUARDAR",
      [E_GUARDAR, E_ADJUNTO],
    ],
  ];
  for (const [ruta, nombre, filtrar, direccion, fechas] of casos) {
    await p.goto(`${url}/condor/registros/${ruta}`);
    await ve(p, ruta === "cambios" ? CAMBIOS : ERRORES);
    await filtrar();
    await ve(p, fechas);
    expect(consulta(p)).toBe(direccion);
    await captura(p, "RG04", `-${ruta}-${nombre}`);
  }

  // Typed without pressing «Buscar»: the next control takes it too.
  await p.goto(`${url}/condor/registros/cambios`);
  await campo(p, "ID Registro").fill("1004");
  await campo(p, "Usuario").selectOption("Persona Prueba02");
  await campo(p, "Tabla").selectOption("tbSolicitudes");
  await ve(p, [C_RECHAZO]);
  expect(consulta(p)).toBe("?registro=1004&tabla=tbSolicitudes&usuario=Persona+Prueba02");
  await captura(p, "RG04", "-cambios-combinados");
  await boton(p, "Quitar filtros").click();
  await ve(p, CAMBIOS);
  expect(consulta(p)).toBe("");
  for (const nombre of ["Usuario", "Tabla", "ID Registro"]) {
    await expect(campo(p, nombre)).toHaveValue("");
  }

  await p.goto(`${url}/condor/registros/errores?modulo=WorkflowServicio`);
  await campo(p, "Procedimiento").fill("nada");
  await campo(p, "Procedimiento").press("Enter");
  await expect(recuento(p)).toHaveText("No hay errores con estos filtros.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Páginas" })).toHaveCount(0);
  await captura(p, "RG04", "-errores-vacio");
  await boton(p, "Quitar filtros").click();
  await ve(p, ERRORES);
});

test(titulo("RG05"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  const pedidas: string[] = [];
  p.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith("/api/registros/cambios")) pedidas.push(r.url());
  });
  await p.goto(`${url}/condor/registros/cambios`);
  await ve(p, CAMBIOS);
  const avisa = async (valor: string) => {
    await expect(filtros(p).getByRole("alert")).toHaveText(AVISO);
    await expect(campo(p, "ID Registro")).toHaveValue(valor);
    await expect(campo(p, "ID Registro")).toHaveAttribute("aria-invalid", "true");
    await expect(campo(p, "ID Registro")).toHaveAccessibleDescription(AVISO);
    await expect(recuento(p)).toHaveText("Corrija el filtro «ID Registro» para ver los cambios.");
    await expect(p.getByRole("table")).toHaveCount(0);
  };
  for (const valor of ["12a", "1.004", "0", "2147483648"]) {
    await campo(p, "ID Registro").fill(valor);
    await campo(p, "ID Registro").press("Enter");
    await avisa(valor);
  }
  await captura(p, "RG05");
  await p.reload();
  await avisa("2147483648");
  expect(pedidas.filter((u) => u.includes("registro="))).toEqual([]);

  await campo(p, "ID Registro").fill(" 1002 ");
  await campo(p, "ID Registro").press("Enter");
  await ve(p, [C_RAC]);
  await expect(filtros(p).getByRole("alert")).toHaveCount(0);
  await expect(campo(p, "ID Registro")).toHaveValue("1002");
  await campo(p, "ID Registro").fill("x");
  await boton(p, "Buscar").click();
  await avisa("x");
  await boton(p, "Quitar filtros").click();
  await ve(p, CAMBIOS);
});

test(titulo("RG06"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tblogcambios (idlogcambio, fechahora, usuario, tabla, registro,
      tipooperacion) SELECT 900 + n, '2026-01-01', 'Persona Prueba09', 'tbDatosPC', n, 'ALTA'
      FROM generate_series(1, 27) n`,
  );
  try {
    await p.goto(`${url}/condor/registros/cambios`);
    await expect(recuento(p)).toHaveText("31 cambios · Página 1 de 2");
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(25);
    await expect(pagina(p, "Anterior")).toBeDisabled();
    await pagina(p, "Siguiente").press("Enter");
    await expect(recuento(p)).toHaveText("31 cambios · Página 2 de 2");
    await expect(recuento(p)).toBeFocused();
    await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);
    await expect(pagina(p, "Siguiente")).toBeDisabled();
    expect(consulta(p)).toBe("?pagina=2");
    await captura(p, "RG06");

    await campo(p, "Usuario").selectOption("Persona Prueba09");
    await expect(recuento(p)).toHaveText("28 cambios · Página 1 de 2");
    expect(consulta(p)).toBe("?usuario=Persona+Prueba09");
    await p.goto(`${url}/condor/registros/cambios?pagina=99`);
    await expect(recuento(p)).toHaveText("31 cambios · Página 2 de 2");
    expect(consulta(p)).toBe("?pagina=2");
  } finally {
    await quitarCambios(databaseUrl);
  }
});

test(titulo("RG07"), async ({ page: p, abrir, context }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/registros/cambios`);
  await ve(p, CAMBIOS);
  await campo(p, "ID Registro").fill("1004");
  await boton(p, "Buscar").click();
  await ve(p, [C_COSTE, C_RECHAZO]);
  await campo(p, "Usuario").selectOption("Persona Prueba03");
  await ve(p, [C_COSTE]);
  await p.reload();
  await ve(p, [C_COSTE]);
  await expect(campo(p, "ID Registro")).toHaveValue("1004");
  await expect(campo(p, "Usuario")).toHaveValue("Persona Prueba03");

  const otra = await context.newPage();
  await otra.goto(p.url());
  await ve(otra, [C_COSTE]);
  // A user without lines is still seen in its filter.
  await otra.goto(`${url}/condor/registros/cambios?usuario=Persona+Prueba99`);
  await expect(recuento(otra)).toHaveText("No hay cambios con estos filtros.");
  await expect(campo(otra, "Usuario").locator("option:checked")).toHaveText("Persona Prueba99");
  await otra.close();

  // Going back with a detail open closes it: its line belongs to another list.
  await linea(p, C_COSTE).click();
  await expect(detalle(p)).toBeVisible();
  await p.goBack();
  await expect(detalle(p)).toHaveCount(0);
  await ve(p, [C_COSTE, C_RECHAZO]);
  await expect(campo(p, "Usuario")).toHaveValue("");
  await p.goBack();
  await ve(p, CAMBIOS);
  await expect(campo(p, "ID Registro")).toHaveValue("");
  await p.goForward();
  await ve(p, [C_COSTE, C_RECHAZO]);
  await captura(p, "RG07");
});

test(titulo("RG08"), async ({ page: p, abrir, context, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const consola: string[] = [];
  p.on("console", (m) => consola.push(m.text()));
  const largo = `<img src=x onerror="document.title='mal'"> Centinela\n\n  Segunda línea\n${"Texto largo inventado. ".repeat(2000)}\nFin`;
  await insertarCambio(
    databaseUrl,
    900,
    `'2026-12-30 21:05:09', 'Persona Prueba09 ', 'tbDatosPC', 7, '${"OPERACION_LARGA_DE_PRUEBA_".repeat(9)}',
      '${largo.replaceAll("'", "''")}', '${"SinEspacios".repeat(60)}'`,
  );
  try {
    await p.goto(`${url}/condor/registros/cambios`);
    await expect(recuento(p)).toHaveText("5 cambios");
    await expect(resultados(p).getByRole("row").nth(1).getByRole("cell").nth(4)).toHaveText(
      /^<img src=x .{1,100}…$/,
    );
    await sinDesplazamiento(p, 1366);
    await captura(p, "RG08", "-a-lista");
    // Its final space is kept: without it, the server would not find the line.
    await campo(p, "Usuario").selectOption({ value: "Persona Prueba09 " });
    await ve(p, ["30/12/2026 21:05:09"]);
    expect(consulta(p)).toBe("?usuario=Persona+Prueba09+");

    await linea(p, "30/12/2026 21:05:09").click();
    await expect(cuadro(p, "Valor anterior")).toHaveValue(largo);
    await expect(detalle(p).locator("img")).toHaveCount(0);
    await captura(p, "RG08", "-b-detalle");
    await cuadro(p, "Valor anterior").focus();
    await p.keyboard.press("ControlOrMeta+A");
    await p.keyboard.press("ControlOrMeta+C");
    const copiado = await p.evaluate(() => navigator.clipboard.readText());
    expect(copiado.replaceAll("\r\n", "\n")).toBe(largo);
    // Read only: typing changes nothing.
    await p.keyboard.type("x");
    await expect(cuadro(p, "Valor anterior")).toHaveValue(largo);

    // Coming back to the tab loads the list again, and the detail stays.
    await quitarCambios(databaseUrl);
    await p.clock.install();
    await p.clock.fastForward(20_000);
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await expect(recuento(p)).toHaveText("No hay cambios con estos filtros.");
    await expect(cuadro(p, "Valor anterior")).toHaveValue(largo);

    const guardado = await p.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    for (const sitio of [guardado, p.url(), consola.join("\n")]) {
      expect(sitio).not.toMatch(/Centinela|SinEspacios/);
    }
    expect(await p.title()).not.toBe("mal");
  } finally {
    await quitarCambios(databaseUrl);
  }
});

test(titulo("RG09"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/registros/errores`);
  await ve(p, ERRORES);
  await campo(p, "Usuario").focus();
  await p.keyboard.press("Tab");
  await expect(campo(p, "Módulo")).toBeFocused();
  await p.keyboard.press("Tab");
  await p.keyboard.type("guardar");
  // Half written it does not search yet.
  expect(consulta(p)).toBe("");
  await p.keyboard.press("Enter");
  await ve(p, [E_GUARDAR, E_ADJUNTO]);
  await expect(campo(p, "Procedimiento")).toBeFocused();
  for (const control of [boton(p, "Buscar"), boton(p, "Quitar filtros"), linea(p, E_GUARDAR)]) {
    await p.keyboard.press("Tab");
    await expect(control).toBeFocused();
  }
  await captura(p, "RG09", "-a-foco");
  await p.keyboard.press("Enter");
  await expect(detalle(p)).toHaveAccessibleName("Detalle del error");
  await expect(detalle(p).getByRole("button", { name: "Cerrar" })).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(cuadro(p, "Descripción")).toBeFocused();
  await captura(p, "RG09", "-b-detalle");
  await p.keyboard.press("Escape");
  // Out of the page, not only hidden: the browser tells of the closing a moment after giving the focus back.
  await expect(p.locator(".reg-detalle")).toHaveCount(0);
  await expect(linea(p, E_GUARDAR)).toBeFocused();
  await p.keyboard.press("Space");
  await expect(detalle(p).getByRole("button", { name: "Cerrar" })).toBeFocused();
  await p.keyboard.press("Enter");
  await expect(detalle(p)).toHaveCount(0);
  await expect(linea(p, E_GUARDAR)).toBeFocused();
});

test(titulo("RG10"), async ({ page: p, abrir }) => {
  const puerta = await abrir(ADMIN);
  puerta.rutaCaida = "/api/registros/cambios/opciones";
  await p.goto(`${puerta.url}/condor/registros/cambios`);
  await ve(p, CAMBIOS);
  await expect(p.getByRole("alert")).toContainText(
    "No se han podido cargar las opciones de los filtros.",
  );
  puerta.rutaCaida = undefined;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await expect(p.getByRole("alert")).toHaveCount(0);

  puerta.apiCaida = true;
  await campo(p, "Tabla").selectOption("tbSolicitudes");
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar los cambios.");
  await expect(p.getByRole("table")).toHaveCount(0);
  await captura(p, "RG10", "-a-fallo");
  puerta.apiCaida = false;
  await p.getByRole("button", { name: "Reintentar" }).click();
  await ve(p, [C_ESTADO, C_RECHAZO]);
  await expect(p.getByRole("alert")).toHaveCount(0);

  let seguir = () => {};
  puerta.espera = new Promise((r) => {
    seguir = r;
  });
  await campo(p, "Tabla").selectOption("tbDatosCDCA");
  await expect(recuento(p)).toHaveText("Buscando cambios…");
  puerta.espera = undefined;
  seguir();
  await ve(p, [C_RAC]);

  puerta.sesionCerrada = true;
  await campo(p, "Usuario").selectOption("Persona Prueba09");
  await expect(p.getByRole("alert")).toHaveText("Su sesión ha caducado. Volver a entrar");
  await captura(p, "RG10", "-b-sesion");
});

test(titulo("RG11"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  // The longest values that the columns admit, without spaces.
  await insertarCambio(
    databaseUrl,
    900,
    `'2026-12-30 21:05:09', '${"PersonaPrueba".repeat(7)}', '${"tbDatosDePrueba".repeat(3)}', 2147483647,
      '${"OPERACION_DE_PRUEBA".repeat(13)}', '${"ValorSinEspacios".repeat(40)}', NULL`,
  );
  const cdp = await p.context().newCDPSession(p);
  try {
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.goto(`${url}/condor/registros/cambios`);
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1366, 1000, 940, 390, 360]) {
        await p.setViewportSize({ width, height: 768 });
        for (const [ruta, todas] of [
          ["cambios", ["30/12/2026 21:05:09", ...CAMBIOS]],
          ["errores", ERRORES],
        ] as const) {
          await p.goto(`${url}/condor/registros/${ruta}`);
          await ve(p, todas);
          await sinDesplazamiento(p, width);
          const nombre = `-${tema.toLowerCase()}-${width}-${ruta}`;
          await captura(p, "RG11", nombre);
          await captura(resultados(p), "RG11", `${nombre}-lista`);
          await linea(p, todas[0]).click();
          const caja = await detalle(p).boundingBox();
          expect(caja?.x).toBeGreaterThanOrEqual(0);
          expect((caja?.x ?? 0) + (caja?.width ?? 0)).toBeLessThanOrEqual(width);
          expect(
            await detalle(p)
              .locator(".db")
              .evaluate((d) => d.scrollWidth - d.clientWidth),
          ).toBeLessThanOrEqual(0);
          await sinDesplazamiento(p, width);
          await captura(p, "RG11", `${nombre}-detalle`);
        }
      }
    }
  } finally {
    await quitarCambios(databaseUrl);
  }
  // As the browser exposes it: the cards of the narrow width are still a table.
  await p.goto(`${url}/condor/registros/errores`);
  await ve(p, ERRORES);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const roles = nodes.filter((n) => !n.ignored).map((n) => String(n.role?.value));
  const cuantos = Object.fromEntries(
    ["table", "columnheader", "rowheader", "cell"].map((r) => [
      r,
      roles.filter((rol) => rol === r).length,
    ]),
  );
  guardarSalida("RG11", `Árbol de accesibilidad a 360: ${JSON.stringify(cuantos)}\n`);
  expect(cuantos).toEqual({ table: 1, columnheader: 5, rowheader: 3, cell: 12 });
});

testSinBase(titulo("RG12"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  for (const ruta of ["cambios", "errores"]) {
    await p.goto(`${url}/condor/registros/${ruta}`);
    await expect(p.getByRole("alert")).toHaveText(
      `Ahora no se puede consultar el registro de ${ruta} porque no hay base de datos. Reintentar`,
    );
    await captura(p, "RG12", `-${ruta}`);
  }
});
