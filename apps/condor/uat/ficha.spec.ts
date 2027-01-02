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

const ficha = (p: Page) => p.getByRole("region", { name: /^Solicitud( |$)/ });
const cabecera = (p: Page) => ficha(p).getByRole("heading", { level: 2 });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const enlace = (p: Page, codigo: string) => resultados(p).getByRole("link", { name: codigo });
const cerrar = (p: Page) => ficha(p).getByRole("link", { name: "Cerrar la ficha" });
const requisitos = (p: Page) => ficha(p).locator(".sol-requisitos").getByRole("listitem");
const direccion = (p: Page) => {
  const { pathname, search } = new URL(p.url());
  return `${pathname}${decodeURIComponent(search)}`;
};

const campos = (p: Page): Promise<Record<string, string>> =>
  ficha(p)
    .locator('[id$="-resumen"] dl')
    .first()
    .evaluate((dl) =>
      Object.fromEntries(
        [...dl.querySelectorAll("dt")].map((dt) => [
          dt.textContent,
          dt.nextElementSibling?.textContent ?? "",
        ]),
      ),
    );
const abierta = (p: Page, codigo: string) =>
  expect(cabecera(p)).toHaveText(codigo ? `Solicitud ${codigo}` : "Solicitud");

const ponerEstado = (databaseUrl: string, id: number, estado: number, revision = "PENDIENTE") =>
  ejecutar(
    databaseUrl,
    `UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${estado},
      revisioncalidadestado = '${revision}' WHERE idsolicitud = ${id}`,
  );

test(`${titulo("FI01")} [CON-008/abrir-solicitud]`, async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes?tipo=PC`);
  await p.getByRole("searchbox").fill("sin buscar");
  // Anywhere in the row: the link of its code covers the other cells.
  const celda = await resultados(p).getByRole("cell", { name: "NEMO-PRUEBA-412" }).boundingBox();
  await p.mouse.click((celda?.x ?? 0) + 20, (celda?.y ?? 0) + 10);
  await abierta(p, "PC-2026-0142");
  expect(direccion(p)).toBe("/condor/solicitudes/1001?tipo=PC");
  await expect(cabecera(p)).toBeFocused();
  await expect(enlace(p, "PC-2026-0142")).toHaveAttribute("aria-current", "true");
  await expect(enlace(p, "PC-2026-0118")).not.toHaveAttribute("aria-current");
  await expect(p.getByRole("searchbox")).toBeHidden();
  const [lista, panel] = [await resultados(p).boundingBox(), await ficha(p).boundingBox()];
  expect(panel?.x).toBeGreaterThan((lista?.x ?? 0) + (lista?.width ?? 0));
  await expect(
    p.getByRole("navigation", { name: "Menú principal de Condor" }).locator("[aria-current]"),
  ).toHaveText(["Solicitudes"]);
  await captura(p, "FI01");

  await cerrar(p).click();
  await expect(ficha(p)).toHaveCount(0);
  expect(direccion(p)).toBe("/condor/solicitudes?tipo=PC");
  await expect(enlace(p, "PC-2026-0142")).toBeFocused();
  await expect(p.getByRole("searchbox")).toHaveValue("sin buscar");

  await enlace(p, "PC-2026-0118").click();
  await abierta(p, "PC-2026-0118");
  await p.goBack();
  await expect(ficha(p)).toHaveCount(0);
  expect(direccion(p)).toBe("/condor/solicitudes?tipo=PC");
  await expect(enlace(p, "PC-2026-0118")).toBeFocused();
  await p.goForward();
  await abierta(p, "PC-2026-0118");
});

test(`${titulo("FI02")} [CON-008/abrir-solicitud]`, async ({ page: p, abrir }) => {
  const { url } = await abrir(ADMIN);
  await p.goto(`${url}/condor/solicitudes`);
  await expect(enlace(p, "PCSUB-2026-0031")).toBeVisible();
  await p.getByRole("button", { name: "Quitar filtros" }).focus();
  await p.keyboard.press("Tab");
  await expect(enlace(p, "PCSUB-2026-0031")).toBeFocused();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await abierta(p, "CDCASUB-2026-0019");
  await expect(cabecera(p)).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(cerrar(p)).toBeFocused();
  await captura(p, "FI02");
  await p.keyboard.press("Enter");
  await expect(enlace(p, "CDCASUB-2026-0019")).toBeFocused();
});

test(`${titulo("FI03")} [CON-008/abrir-solicitud]`, async ({ page: p, abrir, context }) => {
  const { url } = await abrir(TECNICO);
  await p.goto(`${url}/condor/solicitudes?q=pcsub`);
  const [otra] = await Promise.all([
    context.waitForEvent("page"),
    enlace(p, "PCSUB-2026-0031").click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await abierta(otra, "PCSUB-2026-0031");
  expect(direccion(otra)).toBe("/condor/solicitudes/1003?q=pcsub");
  await otra.close();
  await expect(ficha(p)).toHaveCount(0);

  // Not theirs: it is not in their list, but its link opens.
  await p.goto(`${url}/condor/solicitudes/1004`);
  await abierta(p, "CDCASUB-2026-0019");
  await expect(cabecera(p)).toBeFocused();
  await expect(resultados(p).getByRole("status")).toHaveText("4 solicitudes");
  await expect(enlace(p, "CDCASUB-2026-0019")).toHaveCount(0);
  await captura(p, "FI03");
  await cerrar(p).click();
  await expect(resultados(p).getByRole("status")).toBeFocused();
});

test(`${titulo("FI04")} [CON-009/resumen]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  const abrirFicha = async (id: number, codigo: string) => {
    await p.goto(`${url}/condor/solicitudes/${id}`);
    await abierta(p, codigo);
    await expect(ficha(p).locator('[id$="-resumen"] dl').first().locator("dd").last()).toHaveText(
      /\dm/,
    );
    return campos(p);
  };
  const enCurso = expect.stringMatching(/^(\d+d )?(\d+h )?\d+m \(en curso\)$/);

  expect(await abrirFicha(1001, "PC-2026-0142")).toEqual({
    Tipo: "Propuesta de Cambio",
    "F. Solicitud": "20/11/2026",
    "NC Asociada": "NC-2026-0041",
    Expediente: "NEMO-PRUEBA-412 (EXP-2026-0412)",
    Contratista: "SUM-A",
    "Sub-suministradores": "SUB-C",
    "Resp. Técnico": "Persona Prueba03",
    "Técnico Calidad": "Persona Prueba02",
    "Creado por": "Persona Prueba02 el 20/11/2026 09:00",
    "Tiempo de Ciclo": enCurso,
  });
  await expect(ficha(p)).not.toContainText("Proviene de");
  await captura(p, "FI04", "-a-completa");

  const final = await abrirFicha(1005, "PC-2026-0118");
  expect(final["Tiempo de Ciclo"]).toBe("86d 0m");
  await expect(ficha(p)).toContainText("Solicitud cerrada.");

  const modificacion = await abrirFicha(1004, "CDCASUB-2026-0019");
  expect(modificacion["Decisión Calidad"]).toBe("RECHAZADO PTE REVISIÓN CAMBIOS");

  await abrirFicha(1003, "PCSUB-2026-0031");
  await expect(ficha(p)).toContainText("Proviene de la solicitud de sub-suministrador 1");

  await ejecutar(
    databaseUrl,
    `INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, codexp, pecal)
      VALUES (9001, 'EXP-PRUEBA-9001', 'No')`,
    `INSERT INTO condor_legacy.tbsolicitudes (idsolicitud, idexpediente, tiposolicitud,
      codigosolicitud, idncasociada, idestadointerno, fechacreacion, usuariocreacion)
      VALUES (9001, 9001, 'PC', 'PC-PRUEBA-9001', 77, 99, '2026-03-29 02:30:00', '<b>Prueba</b>')`,
  );
  try {
    expect(await abrirFicha(9001, "PC-PRUEBA-9001")).toEqual({
      Tipo: "Propuesta de Cambio",
      "F. Solicitud": "29/03/2026",
      "NC Asociada": "ID: 77 (No encontrada)",
      Expediente: "N/A (EXP-PRUEBA-9001)",
      Contratista: "N/A",
      "Sub-suministradores": "N/A",
      "Resp. Técnico": "N/A",
      "Técnico Calidad": "N/A",
      "Creado por": "<b>Prueba</b> el 29/03/2026 02:30",
      "Tiempo de Ciclo": enCurso,
    });
    await expect(ficha(p).getByText("Desconocido", { exact: true })).toBeVisible();
    await expect(requisitos(p)).toHaveCount(0);
    await captura(p, "FI04", "-b-sin-datos");
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud = 9001",
      "DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9001",
    );
  }
});

test(`${titulo("FI05")} [CON-091/aviso-de-rechazada]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(TECNICO);
  const aviso = ficha(p).locator(".note.red", { hasText: "La solicitud está rechazada" });
  const SOLO = "La solicitud está rechazada: solo se puede consultar o deshacer el rechazo.";
  const poner = (columna: string, valor: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE condor_legacy.tbcancelaciones SET ${columna} = ${valor} WHERE idsolicitud = 1006`,
    );
  await poner("motivo", "E'Primera línea\\nSegunda línea'");
  await p.goto(`${url}/condor/solicitudes/1006`);
  await expect(aviso).toContainText(SOLO);
  const detalle = aviso.locator("p").last();
  expect(await detalle.textContent()).toBe(
    "Rechazada el 28/12/2026 por Persona Prueba02. Motivo: Primera línea\nSegunda línea",
  );
  await expect(detalle).toHaveCSS("white-space", "pre-wrap");
  await expect(ficha(p)).toContainText("CONDOR RECHAZADO.");
  await captura(p, "FI05", "-a-con-registro");

  await poner("fecharehabilitacion", "'2026-12-29'");
  await p.reload();
  await expect(aviso).toHaveText(SOLO);
  await captura(p, "FI05", "-b-sin-registro");
  await ejecutar(
    databaseUrl,
    `UPDATE condor_legacy.tbcancelaciones SET fecharehabilitacion = NULL,
      motivo = 'Rechazada por Calidad (datos inventados).' WHERE idsolicitud = 1006`,
  );
});

test(titulo("FI06"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  await ponerEstado(databaseUrl, 1003, 3, "RECHAZADO");
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbrechazos (idsolicitud, fecharechazo, comentarios, esactivo)
      VALUES (1003, '2026-12-28', E'Falta el plano.\\nFalta el ensayo.', -1)`,
  );
  const deCalidad = {
    sin: "Estado: Esperando cambios del técnico",
    con: "Cambios detectados: El Técnico ha realizado cambios pero aún no ha promocionado el estado a Modificación.",
  };
  const casos = [
    ["admin", ADMIN, deCalidad],
    ["calidad", CALIDAD, deCalidad],
    [
      "tecnico",
      TECNICO,
      {
        sin: "Esperando correcciones: Debe realizar cambios en las pestañas técnicas antes de poder avanzar.",
        con: "Cambios detectados: Cambios realizados a falta de avanzar la fase a Modificación.",
      },
    ],
  ] as const;
  try {
    for (const momento of ["sin", "con"] as const) {
      if (momento === "con") {
        await ejecutar(
          databaseUrl,
          `UPDATE condor_legacy.tbrechazos SET cambiostecnico =
            '{"PROPUESTA":{"campo":{"valor_inicial":"a","valor_final":"b"}}}' WHERE idsolicitud = 1003`,
        );
      }
      for (const [perfil, pase, textos] of casos) {
        const { url } = await abrir(pase);
        await p.goto(`${url}/condor/solicitudes/1003`);
        await expect(ficha(p).locator(momento === "sin" ? ".note.red" : ".note.grn")).toHaveText(
          textos[momento],
        );
        // The reason shows when its button is pressed; who can still correct it sees the update.
        const edita = perfil !== "tecnico" && momento === "sin";
        const lectura = perfil !== "tecnico" && momento === "con";
        const boton = `Ver Motivos Rechazo${lectura ? " (Solo Lectura)" : ""}`;
        const motivo = ficha(p).locator(".sol-ventana-cuerpo .sol-texto");
        await expect(motivo).toBeHidden();
        await ficha(p).getByText(boton, { exact: true }).click();
        expect(await motivo.textContent()).toBe("Falta el plano.\nFalta el ensayo.");
        await expect(motivo).toHaveCSS("white-space", "pre-wrap");
        await expect(ficha(p).locator('[data-pendiente="corregir-motivo"]')).toHaveCount(
          edita ? 1 : 0,
        );
        await expect(ficha(p).getByText("Ver cambios", { exact: true })).toHaveCount(
          momento === "con" ? 1 : 0,
        );
        expect((await campos(p))["Decisión Calidad"]).toBe("RECHAZADO [Ver Detalle]");
        await expect(requisitos(p)).toHaveCount(0);
        await captura(p, "FI06", `-${momento}-cambios-${perfil}`);
      }
    }
  } finally {
    await ponerEstado(databaseUrl, 1003, 3);
    await ejecutar(databaseUrl, "DELETE FROM condor_legacy.tbrechazos WHERE idsolicitud = 1003");
  }
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes/1004`);
  await expect(ficha(p)).toContainText(
    "El técnico ha hecho cambios a la espera de decisión de calidad",
  );
  await expect(ficha(p).locator(".note.blu")).toHaveText(
    "Revisión de Subsanación: Esta solicitud ha sido corregida tras un rechazo.",
  );
});

test(`${titulo("FI07")} [CON-080/lista-de-requisitos]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  const LISTAS = [
    ["Completar pestaña 'Datos Generales' Cumplido"],
    ["Revisión del alcance (Manual) Cumplido"],
    ["Completar pestañas 'Detalle y Descripción' y 'Motivos' Cumplido"],
    [
      "Validar la información indicada por el JP; completar los apartados Aprobación Suministrador y RAC. Pendiente",
    ],
    ["Exportar borrador Pendiente", "Registrar Fecha Envio RAC Pendiente"],
    ["Validación de Datos Técnicos Cumplido"],
    ["Adjuntar documento de Cierre firmado Cumplido"],
    [],
    [],
  ];
  try {
    for (const [i, lista] of LISTAS.entries()) {
      await ponerEstado(databaseUrl, 1005, i + 1);
      await p.goto(`${url}/condor/solicitudes/1005`);
      await abierta(p, "PC-2026-0118");
      await expect(requisitos(p)).toHaveText(lista);
      if (i === 3) await captura(p, "FI07");
    }
  } finally {
    await ponerEstado(databaseUrl, 1005, 8, "APROBADO");
  }
});

test(titulo("FI08"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  const aviso = ficha(p).getByRole("alert");
  const partes: [string, string, string, string][] = [
    ["resumen", "/1001", "el resumen", "Revisión del alcance (Manual)"],
    ["requisitos", "/requisitos", "la lista de requisitos", "NC-2026-0041"],
    ["historial", "/historial", "el historial", "NC-2026-0041"],
    ["adjuntos", "/adjuntos", "los adjuntos", "NC-2026-0041"],
  ];
  for (const [nombre, ruta, que, queda] of partes) {
    puerta.rutaCaida = ruta;
    await p.goto(`${puerta.url}/condor/solicitudes/1001`);
    await expect(aviso).toHaveText(`No se ha podido cargar ${que}. Reintentar`);
    await expect(ficha(p)).toContainText(queda);
    await captura(p, "FI08", `-${nombre}`);
    puerta.rutaCaida = undefined;
    await aviso.getByRole("button", { name: "Reintentar" }).click();
    await expect(aviso).toHaveCount(0);
    await abierta(p, "PC-2026-0142");
    await expect(requisitos(p)).toHaveCount(1);
    await expect(ficha(p)).toContainText("(en curso)");
    await expect(ficha(p)).toContainText("Adjuntos (2)");
  }
});

test(titulo("FI09"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  const aviso = ficha(p).getByRole("alert");
  for (const [numero, texto] of [
    ["999999", "No se ha encontrado la solicitud."],
    ["abc", "El número de solicitud no es válido."],
  ]) {
    await p.goto(`${puerta.url}/condor/solicitudes/${numero}`);
    await expect(aviso).toHaveText(texto ?? "");
    await expect(cabecera(p)).toBeFocused();
    await expect(ficha(p).getByRole("heading")).toHaveText(["Solicitud"]);
    await captura(p, "FI09", `-${numero}`);
  }
  await cerrar(p).click();
  await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);

  let soltar = () => {};
  puerta.espera = new Promise((listo) => {
    soltar = listo;
  });
  await enlace(p, "PC-2026-0142").click();
  await expect(ficha(p).getByRole("status")).toHaveText("Cargando la solicitud…");
  await expect(ficha(p)).toContainText("Cargando los requisitos…");
  await expect(ficha(p)).toContainText("Cargando los datos específicos…");
  await expect(ficha(p)).toContainText("Cargando el historial…");
  await expect(ficha(p)).toContainText("Cargando los adjuntos…");
  await expect(cabecera(p)).toBeFocused();
  await captura(p, "FI09", "-cargando");
  soltar();
  await expect(ficha(p).getByRole("status")).toHaveText("Solicitud PC-2026-0142 cargada.");

  puerta.sesionCerrada = true;
  await enlace(p, "CDCA-2026-0074").click();
  await expect(p.getByRole("alert")).toHaveText("Su sesión ha caducado. Volver a entrar");
  await expect(ficha(p).getByText("Sin datos.")).toHaveCount(5);
  await expect(resultados(p).getByRole("rowheader")).toHaveCount(6);
  await captura(p, "FI09", "-sesion");
});

testSinBase(titulo("FI10"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes/1001`);
  await expect(ficha(p).getByRole("alert")).toHaveText(
    "Ahora no se pueden consultar las solicitudes porque no hay base de datos. Reintentar",
  );
  await captura(p, "FI10");
});

test(titulo("FI11"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const filtros = p.getByRole("search", { name: "Filtros de solicitudes" });
  const medidas: string[] = [];
  await p.goto(`${url}/condor/solicitudes`);
  for (const tema of ["Claro", "Oscuro"]) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
    await p.getByRole("menuitemradio", { name: tema }).click();
    for (const [id, codigo] of [
      [1006, "CDCA-2026-0074"],
      [1004, "CDCASUB-2026-0019"],
    ] as const) {
      for (const width of [1920, 1366, 1280, 1279, 900, 390, 360]) {
        await p.setViewportSize({ width, height: 768 });
        await p.goto(`${url}/condor/solicitudes/${id}`);
        await abierta(p, codigo);
        await expect(ficha(p).locator('[aria-current="step"]')).toBeVisible();
        await expect(filtros).toBeVisible({ visible: width >= 1280 });
        await sinDesplazamiento(p, width);
        if (width >= 1280) {
          const [l, f] = [await resultados(p).boundingBox(), await ficha(p).boundingBox()];
          expect(l?.width).toBe(350);
          expect(f?.width).toBeGreaterThanOrEqual(600);
          expect(f?.x).toBeGreaterThanOrEqual((l?.x ?? 0) + 350);
          medidas.push(`${width}: lista ${l?.width}, ficha ${f?.width}`);
        }
        await captura(p, "FI11", `-${tema.toLowerCase()}-${width}-${id}`);
      }
    }
  }
  guardarSalida("FI11", `${[...new Set(medidas)].join("\n")}\n`);
  await cerrar(p).click();
  await expect(enlace(p, "CDCASUB-2026-0019")).toBeFocused();
  await expect(enlace(p, "CDCASUB-2026-0019")).toBeInViewport();
});

test(titulo("FI12"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  const filtros = p.getByRole("search", { name: "Filtros de solicitudes" });
  const boton = filtros.getByRole("button", { name: /^Filtros/ });
  const buscador = filtros.getByRole("searchbox");
  await p.goto(`${url}/condor/solicitudes?q=nemo&soloPendientes=true`);
  await expect(buscador).toBeVisible();
  await expect(boton).toHaveCount(0);
  await expect(enlace(p, "CDCASUB-2026-0019")).toBeVisible();
  const filas = await resultados(p).getByRole("rowheader").allTextContents();

  await enlace(p, "CDCASUB-2026-0019").click();
  await abierta(p, "CDCASUB-2026-0019");
  await expect(boton).toHaveText("Filtros (2 activos)");
  await expect(boton).toHaveAttribute("aria-expanded", "false");
  await expect(buscador).toBeHidden();
  const antes = await ficha(p).boundingBox();
  const donde = "/condor/solicitudes/1004?q=nemo&soloPendientes=true";
  expect(direccion(p)).toBe(donde);
  expect(await resultados(p).getByRole("rowheader").allTextContents()).toEqual(filas);

  await boton.focus();
  await p.keyboard.press("Enter");
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await p.keyboard.press("Tab");
  await expect(buscador).toBeFocused();
  // Neither covered nor squeezed.
  expect(await ficha(p).boundingBox()).toEqual(antes);
  const panel = await filtros.boundingBox();
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBeLessThan(antes?.x ?? 0);
  await captura(p, "FI12");

  // Escape closes them and nothing else: the browser would also empty the search box.
  await p.keyboard.press("Escape");
  await expect(boton).toHaveAttribute("aria-expanded", "false");
  await expect(boton).toBeFocused();
  await expect(buscador).toBeHidden();
  expect(direccion(p)).toBe(donde);
  expect(await resultados(p).getByRole("rowheader").allTextContents()).toEqual(filas);

  // They still filter, with the record open.
  await boton.click();
  await expect(buscador).toHaveValue("nemo");
  await filtros.getByLabel("Solo tareas pendientes").uncheck();
  await expect(boton).toHaveText("Filtros (1 activo)");
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await abierta(p, "CDCASUB-2026-0019");

  await cerrar(p).click();
  await expect(boton).toHaveCount(0);
  await expect(buscador).toHaveValue("nemo");
  await enlace(p, "CDCASUB-2026-0019").click();
  await expect(boton).toHaveAttribute("aria-expanded", "false");
});

test(titulo("FI13"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const fases = ficha(p).getByRole("list", { name: "Fases de la solicitud" });
  const actual = fases.locator('[aria-current="step"]');
  const describir = (texto: string) =>
    ejecutar(databaseUrl, `UPDATE condor_legacy.tbestados SET descripcion = ${texto}`);
  await describir("'Descripción de prueba de la fase ' || idestado");
  try {
    await ponerEstado(databaseUrl, 1003, 1);
    await p.goto(`${url}/condor/solicitudes/1003`);
    await expect(actual.getByRole("button", { name: /Avanzar a 'REGISTRO'/ })).toBeVisible();

    await ponerEstado(databaseUrl, 1003, 3);
    await p.reload();
    await expect(actual.getByRole("heading", { level: 4 })).toHaveText(
      "DESARROLLO TÉCNICO. Fase actual",
    );
    await expect(actual).toContainText("Descripción de prueba de la fase 3");
    await expect(requisitos(p)).toHaveCount(1);
    await expect(actual.locator(".sol-requisitos")).toBeVisible();
    // Only the current phase has actions, and the destructive one is drawn apart.
    await expect(fases.locator("[data-pendiente]")).toHaveCount(2);
    const reset = actual.locator('[data-pendiente="deshacer-fase"]');
    await expect(reset).toContainText("RESET FASE");
    await expect(reset).toHaveCSS("border-top-style", "dashed");
    // The buttons of the panel are always there: greyed, without «Próximamente», where they do not apply.
    await expect(
      ficha(p).getByRole("group", { name: "Acciones de la solicitud: Rechazar CONDOR" }),
    ).toContainText("Próximamente");
    for (const nombre of ["Deshacer rechazo", "Eliminar Solicitud"]) {
      const inactivo = ficha(p).getByRole("button", { name: nombre, exact: true });
      await expect(inactivo).toHaveAttribute("aria-disabled", "true");
    }
    for (const [boton, destino] of [
      ["Ver Ficha Resumen", "Resumen"],
      ["Visor de Adjuntos", "Adjuntos"],
    ] as const) {
      await ficha(p).getByRole("button", { name: boton }).focus();
      await p.keyboard.press("Enter");
      await expect(ficha(p).locator(":focus")).toContainText(destino);
      await expect(ficha(p).locator(":focus")).toBeInViewport();
    }

    const panel = ficha(p).locator(".sol-panel");
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1920, 1366, 390, 360]) {
        // Tall enough for a capture with every phase.
        await p.setViewportSize({ width, height: 1600 });
        await p.goto(`${url}/condor/solicitudes/1003`);
        await expect(actual).toBeVisible();
        await sinDesplazamiento(p, width);
        const [a, b] = [await panel.boundingBox(), await fases.boundingBox()];
        if (width >= 900) {
          expect(b?.x).toBeGreaterThanOrEqual((a?.x ?? 0) + (a?.width ?? 0));
        } else {
          expect(b?.y).toBeGreaterThanOrEqual((a?.y ?? 0) + (a?.height ?? 0));
        }
        await captura(p, "FI13", `-${tema.toLowerCase()}-${width}`);
      }
    }
  } finally {
    await ponerEstado(databaseUrl, 1003, 3);
    await describir("NULL");
  }
});

test(titulo("FI14"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await p.setViewportSize({ width: 1366, height: 500 });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await ponerEstado(databaseUrl, 1005, 7);
  try {
    await p.goto(`${url}/condor/solicitudes/1005`);
    // The current phase ends up in sight, in the middle of the record, without moving the page.
    const margenes = () =>
      ficha(p).evaluate((caja) => {
        const paso = caja.querySelector('[aria-current="step"]')?.getBoundingClientRect();
        const { top, bottom } = caja.getBoundingClientRect();
        return paso ? Math.abs(paso.top - top - (bottom - paso.bottom)) : Number.NaN;
      });
    await expect.poll(margenes).toBeLessThan(4);
    expect(await ficha(p).evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    expect(await p.evaluate(() => window.scrollY)).toBe(0);
    await expect(cabecera(p)).toBeFocused();
    await captura(p, "FI14");
  } finally {
    await ponerEstado(databaseUrl, 1005, 8, "APROBADO");
  }
});
