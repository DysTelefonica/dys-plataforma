import { expect, type Locator, type Page } from "@playwright/test";
import {
  ADMIN,
  CALIDAD,
  captura,
  ejecutar,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  test as testSinBase,
  titulo,
} from "./ayudas.js";

const PERFILES = [
  ["admin", ADMIN],
  ["calidad", CALIDAD],
  ["tecnico", TECNICO],
] as const;

const ficha = (p: Page) => p.getByRole("region", { name: /^Petición( |$)/ });
const cabecera = (p: Page) => ficha(p).getByRole("heading", { level: 2 });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const enlace = (p: Page, id: number) =>
  resultados(p).getByRole("link", { name: new RegExp(`petición ${id}$`) });
const cerrar = (p: Page) => ficha(p).getByRole("link", { name: "Cerrar la ficha" });
const verExpediente = (p: Page) => ficha(p).getByRole("link", { name: "Ver expediente" });
const expediente = (p: Page) => p.getByRole("region", { name: "Datos del expediente" });
const tituloExpediente = (p: Page) => p.getByRole("heading", { level: 1 });
const direccion = (p: Page) => {
  const { pathname, search } = new URL(p.url());
  return `${pathname}${decodeURIComponent(search)}`;
};
const abierta = (p: Page, id: number) => expect(cabecera(p)).toHaveText(`Petición ${id}`);

const campos = (parte: Locator): Promise<Record<string, string>> =>
  parte
    .locator("dl")
    .evaluate((dl) =>
      Object.fromEntries(
        [...dl.querySelectorAll("dt")].map((dt) => [
          dt.textContent,
          dt.nextElementSibling?.textContent ?? "",
        ]),
      ),
    );

/** One whose expediente is missing, and one without supplier, document or any data in its expediente. */
const SIN_EXPEDIENTE = 900;
const SIN_DATOS = 901;
const ponerRaras = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    "INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, pecal) VALUES (9001, 'No')",
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion) VALUES
      (${SIN_EXPEDIENTE}, 999, 3, 'PCSUB', 'APROBADA', '2026-01-02', 'Persona Prueba09'),
      (${SIN_DATOS}, 9001, 998, '<b>x</b>', 'RECHAZADA', '2026-01-01', 'Persona Prueba09')`,
  );
const quitarRaras = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub >= 900",
    "DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9001",
  );

/** Companies of the group in the expediente 412: one chain, or three with an intermediary. */
const ponerCadenas = (databaseUrl: string, varias: boolean) =>
  ejecutar(
    databaseUrl,
    `UPDATE expedientes_legacy.tbsuministradores SET consorciopropio = 'Sí'
      WHERE idsuministrador IN (${varias ? "2, 4" : "1"})`,
    ...(varias
      ? [
          `INSERT INTO expedientes_legacy.tbexpedientessuministradores
            (idexpedientesuministrador, idexpediente, idsuministrador, idpadre) VALUES
            (901, 412, 2, 1), (902, 412, 3, 1), (903, 412, 4, 902), (904, 412, 4, NULL)`,
        ]
      : []),
  );
const quitarCadenas = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    `DELETE FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpedientesuministrador > 900`,
    "UPDATE expedientes_legacy.tbsuministradores SET consorciopropio = NULL",
  );

test(`${titulo("FP01")} [CON-015/ficha-en-consulta]`, async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones?expediente=412`);
  // Anywhere in the row: the link of its expediente covers the other cells.
  const celda = await resultados(p).getByRole("cell", { name: "19/12/2026" }).boundingBox();
  await p.mouse.click((celda?.x ?? 0) + 20, (celda?.y ?? 0) + 10);
  await abierta(p, 1);
  expect(direccion(p)).toBe("/condor/peticiones/1?expediente=412");
  await expect(cabecera(p)).toBeFocused();
  await expect(enlace(p, 1)).toHaveAttribute("aria-current", "true");
  await expect(enlace(p, 3)).not.toHaveAttribute("aria-current");
  await expect(p.getByLabel("Resultado", { exact: true })).toBeHidden();
  const [lista, panel] = [await resultados(p).boundingBox(), await ficha(p).boundingBox()];
  expect(panel?.x).toBeGreaterThan((lista?.x ?? 0) + (lista?.width ?? 0));
  await expect(
    p.getByRole("navigation", { name: "Menú principal de Condor" }).locator("[aria-current]"),
  ).toHaveText(["Peticiones de sub-suministradores"]);
  await captura(p, "FP01");

  await cerrar(p).click();
  await expect(ficha(p)).toHaveCount(0);
  expect(direccion(p)).toBe("/condor/peticiones?expediente=412");
  await expect(enlace(p, 1)).toBeFocused();
  await expect(p.getByLabel("Resultado", { exact: true })).toBeVisible();

  await enlace(p, 3).click();
  await abierta(p, 3);
  await p.goBack();
  await expect(ficha(p)).toHaveCount(0);
  await expect(enlace(p, 3)).toBeFocused();
  await p.goForward();
  await abierta(p, 3);
});

test(titulo("FP02"), async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/peticiones`);
  await expect(enlace(p, 3)).toBeVisible();
  await p.getByRole("button", { name: "Quitar filtros" }).focus();
  await p.keyboard.press("Tab");
  await expect(p.getByRole("button", { name: "Exportar a Excel" })).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(enlace(p, 3)).toBeFocused();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await abierta(p, 2);
  await expect(cabecera(p)).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(cerrar(p)).toBeFocused();
  await captura(p, "FP02");
  await p.keyboard.press("Enter");
  await expect(enlace(p, 2)).toBeFocused();
});

test(`${titulo("FP03")} [CON-015/ficha-en-consulta]`, async ({ page: p, abrir, context }) => {
  for (const [perfil, pase] of PERFILES) {
    const { url } = await abrir(pase);
    // Its expediente is not of the Técnico, and the filters leave it out of the list.
    await p.goto(`${url}/condor/peticiones/2?expediente=412`);
    await abierta(p, 2);
    await expect(cabecera(p)).toBeFocused();
    expect((await campos(ficha(p))).Expediente).toBe("EXP-2026-0210");
    await expect(recuento(p)).toHaveText("2 peticiones");
    await expect(enlace(p, 2)).toHaveCount(0);
    await captura(p, "FP03", `-${perfil}`);
    await cerrar(p).click();
    await expect(recuento(p)).toBeFocused();
  }
  const [otra] = await Promise.all([
    context.waitForEvent("page"),
    enlace(p, 1).click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await abierta(otra, 1);
  expect(direccion(otra)).toBe("/condor/peticiones/1?expediente=412");
  await otra.close();
  await expect(ficha(p)).toHaveCount(0);
});

test(`${titulo("FP04")} [CON-015/ficha-en-consulta]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  const abrirFicha = async (id: number) => {
    await p.goto(`${url}/condor/peticiones/${id}`);
    await abierta(p, id);
    return campos(ficha(p));
  };
  const ponerDocumento = (nombre: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE condor_legacy.tbpeticionessubadjuntos SET nombrearchivo = '${nombre}'`,
    );
  const completa = {
    Expediente: "EXP-2026-0412",
    Nemotécnico: "NEMO-PRUEBA-412",
    "ID Expediente": "412",
    "Cadena de contratación": "SUM-A",
    "Sub-suministrador": "SUB-C",
    "Tipo de petición": "PC-SUB",
    "Resultado de la evaluación interna": "Aprobada",
    "Documento original": "Descargar peticion-1-original.pdf",
    "ID Solicitud": "1003",
  };
  await ponerRaras(databaseUrl);
  try {
    await ponerCadenas(databaseUrl, false);
    expect(await abrirFicha(1)).toEqual(completa);
    await expect(ficha(p).getByRole("link")).toHaveText([
      "Cerrar la ficha",
      "1003",
      "Ver expediente",
    ]);
    await expect(ficha(p).locator(".note")).toHaveCount(0);
    await captura(p, "FP04", "-a-completa");

    await quitarCadenas(databaseUrl);
    await ponerCadenas(databaseUrl, true);
    await ponerDocumento("");
    expect((await abrirFicha(1))["Documento original"]).toBe("N/A");
    await expect(ficha(p).getByRole("button")).toHaveCount(0);
    // Numbered: a long one can break into two lines.
    await expect(ficha(p).getByRole("list")).toHaveCSS("list-style-type", "decimal");
    await expect(ficha(p).getByRole("listitem")).toHaveText([
      "SUM-A → SUM-B",
      "SUM-A → SUB-C → SUB-D",
      "SUB-D",
    ]);
    await captura(p, "FP04", "-b-varias-cadenas");

    expect(await abrirFicha(SIN_DATOS)).toEqual({
      Expediente: "N/A",
      Nemotécnico: "N/A",
      "ID Expediente": "9001",
      "Cadena de contratación": "N/A",
      "Sub-suministrador": "Sub-suministrador 998",
      "Tipo de petición": "<b>x</b>",
      "Resultado de la evaluación interna": "Rechazada",
      "Documento original": "N/A",
      "ID Solicitud": "Pendiente",
    });
    await expect(ficha(p).locator(".note")).toHaveText(
      "Rechazada por Telefónica. Avise al sub-suministrador fuera de Condor.",
    );
    await captura(p, "FP04", "-c-sin-datos");

    expect((await abrirFicha(2))["Tipo de petición"]).toBe("CD/CA-SUB");
    await expect(ficha(p).locator(".note")).toHaveText(
      "Aprobada y todavía sin solicitud de Condor.",
    );
  } finally {
    await ponerDocumento("peticion-1-original.pdf");
    await quitarCadenas(databaseUrl);
    await quitarRaras(databaseUrl);
  }
});

test(`${titulo("FP05")} [CON-015/abrir-solicitud-vinculada]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const vincular = (idSolicitud: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE condor_legacy.tbpeticionessub SET idsolicitud = ${idSolicitud}
        WHERE idpeticionsub = 2`,
    );
  const solicitud = p.getByRole("region", { name: "Solicitud CDCASUB-2026-0019" });
  // The expediente of this solicitud is not of the Técnico.
  await vincular("1004");
  try {
    for (const [perfil, pase] of PERFILES) {
      const { url } = await abrir(pase);
      await p.goto(`${url}/condor/peticiones?expediente=210`);
      await enlace(p, 2).click();
      await abierta(p, 2);
      await ficha(p).getByRole("link", { name: "Abrir la solicitud 1004" }).press("Enter");
      await expect(solicitud).toBeVisible();
      expect(direccion(p)).toBe("/condor/solicitudes/1004");
      await captura(p, "FP05", `-${perfil}`);
      await p.goBack();
      await abierta(p, 2);
      expect(direccion(p)).toBe("/condor/peticiones/2?expediente=210");
      await expect(cabecera(p)).toBeFocused();
    }
  } finally {
    await vincular("NULL");
  }
  await p.reload();
  await abierta(p, 2);
  expect((await campos(ficha(p)))["ID Solicitud"]).toBe("Pendiente");
  await expect(ficha(p).getByRole("link")).toHaveText(["Cerrar la ficha", "Ver expediente"]);
  await captura(p, "FP05", "-sin-vincular");
});

test(`${titulo("FP06")} [CON-015/ver-expediente] [CON-019/ficha-del-expediente]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  await ponerRaras(databaseUrl);
  await ejecutar(
    databaseUrl,
    `UPDATE expedientes_legacy.tbexpedientes SET titulo = E'<b>Conectores</b>\\nSegunda línea',
      codexplargo = 'EXP-LARGO-0412', codigoactividad = 'ACT-PRUEBA-1',
      fechafingarantia = '2029-12-31 23:30:00' WHERE idexpediente = 412`,
    `INSERT INTO expedientes_legacy.tbexpedientessuministradores (idexpedientesuministrador,
      idexpediente, idsuministrador, contratistaprincipal) VALUES (905, 412, 2, 'Sí')`,
  );
  try {
    for (const [perfil, pase] of PERFILES) {
      const { url } = await abrir(pase);
      await p.goto(`${url}/condor/peticiones/1?expediente=412`);
      await verExpediente(p).press("Enter");
      await expect(tituloExpediente(p)).toHaveText("Expediente EXP-2026-0412");
      await expect(tituloExpediente(p)).toBeFocused();
      expect(direccion(p)).toBe("/condor/expedientes/412");
      expect(await campos(expediente(p))).toEqual({
        Título: "<b>Conectores</b>\nSegunda línea",
        "Nemotec.": "NEMO-PRUEBA-412",
        CodExp: "EXP-2026-0412",
        "Cod. Exp Largo": "EXP-LARGO-0412",
        "Cod. Actividad": "ACT-PRUEBA-1",
        Contratistas: "SUM-A | SUM-B",
        Subcontratistas: "SUB-C",
        "R. Técnico": "Persona Prueba03",
        "R. Calidad": "Persona Prueba02",
        RAC: "RAC-PRUEBA-A",
        "F. inicio contrato": "15/01/2026",
        "F. fin contrato": "31/12/2027",
        "F. fin garantía": "31/12/2029",
      });
      await expect(expediente(p).locator("dl")).toHaveCSS("white-space", "pre-wrap");
      await captura(p, "FP06", `-${perfil}`);
      await p.getByRole("link", { name: "Volver a la petición" }).click();
      await abierta(p, 1);
      expect(direccion(p)).toBe("/condor/peticiones/1?expediente=412");
      await verExpediente(p).click();
      await expect(expediente(p)).toBeVisible();
      await p.goBack();
      await abierta(p, 1);
    }
    const { url } = await abrir(TECNICO);
    await p.goto(`${url}/condor/peticiones/${SIN_DATOS}`);
    await verExpediente(p).click();
    await expect(tituloExpediente(p)).toHaveText("Expediente 9001");
    expect(Object.values(await campos(expediente(p)))).toEqual(Array(13).fill("N/A"));
    await captura(p, "FP06", "-sin-datos");
  } finally {
    await quitarRaras(databaseUrl);
    await ejecutar(
      databaseUrl,
      `UPDATE expedientes_legacy.tbexpedientes SET codexplargo = NULL, codigoactividad = NULL,
        fechafingarantia = NULL,
        titulo = 'Suministro de conectores de alimentación (datos inventados)'
        WHERE idexpediente = 412`,
      `DELETE FROM expedientes_legacy.tbexpedientessuministradores
        WHERE idexpedientesuministrador = 905`,
    );
  }
});

test(`${titulo("FP07")} [CON-019/ficha-del-expediente]`, async ({ page: p, abrir }) => {
  const aviso = p.getByRole("alert");
  // 398 has PECAL and no petition.
  for (const [perfil, pase] of PERFILES) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/expedientes/398`);
    if (perfil === "tecnico") await expect(aviso).toHaveText("No se ha encontrado el expediente.");
    else await expect(tituloExpediente(p)).toHaveText("Expediente EXP-2026-0398");
    await expect(expediente(p)).toHaveCount(perfil === "tecnico" ? 0 : 1);
    await captura(p, "FP07", `-398-${perfil}`);
  }
  const { url } = await abrir(ADMIN);
  for (const [numero, texto] of [
    ["999999", "No se ha encontrado el expediente."],
    ["abc", "El número de expediente no es válido."],
  ]) {
    await p.goto(`${url}/condor/expedientes/${numero}`);
    await expect(aviso).toHaveText(texto ?? "");
    await expect(tituloExpediente(p)).toHaveText("Expediente");
    await captura(p, "FP07", `-${numero}`);
  }
  await p.getByRole("link", { name: "Ir a las peticiones" }).click();
  await expect(recuento(p)).toHaveText("3 peticiones");
});

test(titulo("FP08"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  const aviso = p.getByRole("alert");
  const reintentar = async () => {
    puerta.rutaCaida = undefined;
    await aviso.getByRole("button", { name: "Reintentar" }).click();
    await expect(aviso).toHaveCount(0);
  };
  puerta.rutaCaida = "/api/peticiones/1";
  await p.goto(`${puerta.url}/condor/peticiones/1`);
  await expect(aviso).toHaveText("No se ha podido cargar la petición. Reintentar");
  await expect(enlace(p, 1)).toBeVisible();
  await captura(p, "FP08", "-peticion");
  await reintentar();
  await abierta(p, 1);

  puerta.rutaCaida = "/api/peticiones?porPagina=25";
  await p.reload();
  await expect(aviso).toHaveText("No se han podido cargar las peticiones. Reintentar");
  await abierta(p, 1);
  await captura(p, "FP08", "-lista");
  await reintentar();
  await expect(enlace(p, 1)).toBeVisible();

  puerta.rutaCaida = "/api/expedientes/412";
  await verExpediente(p).click();
  await expect(aviso).toHaveText("No se ha podido cargar el expediente. Reintentar");
  await captura(p, "FP08", "-expediente");
  await reintentar();
  await expect(expediente(p)).toBeVisible();
});

test(titulo("FP09"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const puerta = await abrir(CALIDAD);
  const aviso = p.getByRole("alert");
  await ponerRaras(databaseUrl);
  try {
    for (const [numero, texto] of [
      [String(SIN_EXPEDIENTE), "No se ha encontrado el expediente de la petición."],
      ["999999", "No se ha encontrado la petición."],
      ["abc", "El número de petición no es válido."],
    ]) {
      await p.goto(`${puerta.url}/condor/peticiones/${numero}`);
      await expect(aviso).toHaveText(texto ?? "");
      await expect(cabecera(p)).toHaveText("Petición");
      await expect(cabecera(p)).toBeFocused();
      await expect(verExpediente(p)).toHaveCount(0);
      await captura(p, "FP09", `-${numero}`);
    }
  } finally {
    await quitarRaras(databaseUrl);
  }
  await cerrar(p).click();

  const conEspera = async (accion: () => Promise<unknown>, comprobar: () => Promise<unknown>) => {
    let soltar = () => {};
    puerta.espera = new Promise((listo) => {
      soltar = listo;
    });
    await accion();
    await comprobar();
    puerta.espera = undefined;
    soltar();
  };
  await p.reload();
  await expect(enlace(p, 1)).toBeVisible();
  await conEspera(
    () => enlace(p, 1).click(),
    async () => {
      await expect(ficha(p).getByRole("status")).toHaveText("Cargando la petición…");
      await expect(cabecera(p)).toBeFocused();
      await captura(p, "FP09", "-cargando");
    },
  );
  await expect(ficha(p).getByRole("status")).toHaveText("Petición 1 cargada.");
  const estado = p.getByRole("main").getByRole("status");
  await conEspera(
    () => verExpediente(p).click(),
    async () => {
      await expect(tituloExpediente(p)).toHaveText("Expediente");
      await expect(estado).toHaveText("Cargando el expediente…");
    },
  );
  await expect(estado).toHaveText("Expediente EXP-2026-0412 cargado.");
  await p.goBack();
  await abierta(p, 1);

  puerta.sesionCerrada = true;
  const caducada = "Su sesión ha caducado. Volver a entrar";
  await enlace(p, 2).click();
  await expect(aviso).toHaveText(caducada);
  await expect(ficha(p).getByText("Sin datos.")).toBeVisible();
  await expect(resultados(p).getByRole("rowheader")).toHaveCount(3);
  await captura(p, "FP09", "-sesion");
  puerta.sesionCerrada = false;
  await p.goto(`${puerta.url}/condor/peticiones/2`);
  await abierta(p, 2);
  puerta.sesionCerrada = true;
  await verExpediente(p).click();
  await expect(aviso).toHaveText(caducada);
  await expect(p.getByText("Sin datos.")).toBeVisible();
});

testSinBase(titulo("FP10"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/peticiones/1`);
  await expect(ficha(p).getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar las peticiones porque no hay base de datos. Reintentar",
  );
  await captura(p, "FP10", "-peticion");
  await p.goto(`${url}/condor/expedientes/412`);
  await expect(p.getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar los expedientes porque no hay base de datos. Reintentar",
  );
  await captura(p, "FP10", "-expediente");
});

test(titulo("FP11"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const largo = "NombreDePruebaSinEspacios".repeat(6);
  const poner = (titulo: string, documento: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE expedientes_legacy.tbexpedientes SET titulo = '${titulo}' WHERE idexpediente = 412`,
      `UPDATE condor_legacy.tbpeticionessubadjuntos SET nombrearchivo = '${documento}'`,
    );
  await ponerCadenas(databaseUrl, true);
  await poner(largo, `${largo}.pdf`);
  try {
    await p.goto(`${url}/condor/peticiones`);
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1366, 1280, 1279, 390]) {
        const sufijo = `-${tema.toLowerCase()}-${width}`;
        await p.setViewportSize({ width, height: 768 });
        await p.goto(`${url}/condor/peticiones/1`);
        await abierta(p, 1);
        await expect(resultados(p)).toBeVisible({ visible: width >= 1280 });
        await sinDesplazamiento(p, width);
        await captura(p, "FP11", `${sufijo}-peticion`);
        await verExpediente(p).click();
        await expect(expediente(p)).toBeVisible();
        await sinDesplazamiento(p, width);
        await captura(p, "FP11", `${sufijo}-expediente`);
      }
    }
  } finally {
    await quitarCadenas(databaseUrl);
    await poner(
      "Suministro de conectores de alimentación (datos inventados)",
      "peticion-1-original.pdf",
    );
  }
});

test(titulo("FP12"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const filtros = p.getByRole("search", { name: "Filtros de peticiones" });
  const boton = filtros.getByRole("button", { name: /^Filtros/ });
  const desde = filtros.getByLabel("Alta desde");
  await p.goto(`${url}/condor/peticiones?expediente=412&resultado=APROBADA`);
  await expect(desde).toBeVisible();
  await expect(boton).toHaveCount(0);
  await enlace(p, 1).click();
  await abierta(p, 1);
  await expect(boton).toHaveText("Filtros (2 activos)");
  await expect(boton).toHaveAttribute("aria-expanded", "false");
  await expect(desde).toBeHidden();

  await boton.press("Enter");
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await desde.focus();
  await captura(p, "FP12");
  await p.keyboard.press("Escape");
  await expect(boton).toBeFocused();
  await expect(desde).toBeHidden();
  expect(direccion(p)).toBe("/condor/peticiones/1?expediente=412&resultado=APROBADA");

  await boton.click();
  await filtros.getByLabel("Resultado").selectOption("");
  await expect(recuento(p)).toHaveText("2 peticiones");
  await expect(boton).toHaveText("Filtros (1 activo)");
  await abierta(p, 1);
  expect(direccion(p)).toBe("/condor/peticiones/1?expediente=412");
  await cerrar(p).click();
  await expect(boton).toHaveCount(0);
  await expect(desde).toBeVisible();
});
