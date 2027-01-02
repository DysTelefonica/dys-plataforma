import { expect, type Locator, type Page } from "@playwright/test";
import {
  CALIDAD,
  captura,
  ejecutar,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const ficha = (p: Page) => p.getByRole("region", { name: /^Solicitud( |$)/ });
const parte = (p: Page, nombre: string) =>
  ficha(p)
    .locator("details")
    .filter({ has: p.locator(`> summary h3:text-is("${nombre}")`) });
const tabla = (p: Page, nombre: string) => parte(p, nombre).locator("> .sol-datos");
/** Text of each cell, by row. */
const celdas = (t: Locator) =>
  t
    .locator("> tbody > tr")
    .evaluateAll((filas) => filas.map((f) => [...f.children].map((c) => c.textContent)));
const estados = (p: Page) => tabla(p, "Estados y tiempos");
const rechazos = (p: Page) => tabla(p, "Rechazos de Calidad");
const envios = (p: Page) => tabla(p, "Envíos al RAC");
const abierta = (p: Page, codigo: string) =>
  expect(ficha(p).getByRole("heading", { level: 2 })).toHaveText(`Solicitud ${codigo}`);

const LARGO = "ReferenciaDePruebaSinEspacios".repeat(6);
const campo = (antes: unknown, despues: unknown, usuario: string, fecha: string) => ({
  valor_inicial: antes,
  valor_final: despues,
  usuario_mod: usuario,
  fecha_ult_mod: fecha,
});
const CAMBIOS = JSON.stringify({
  CDCA_Propuesta: {
    numPlanoEspecificacion: campo(
      "",
      "<b>Plano 2</b>\nHoja 3",
      "Persona Prueba03",
      "2026-12-06 08:15:00",
    ),
  },
  CDCASUB_Impacto: {
    afectaSeguridad: campo(false, true, "Persona Prueba09", "2026-12-07 18:40:00"),
    afectaVidaUtil: campo(true, true, "Persona Prueba09", "2026-12-07 18:41:00"),
  },
});

/** Three more rejections of 1004, besides the newest one of the seed, which has no changes. */
const ponerRechazos = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbrechazos (idrechazo, idsolicitud, fecharechazo, motivoprincipal,
      comentarios, usuariorechazo, cambiostecnico, esactivo) VALUES
      (9001, 1004, '2026-12-05 12:30:00', '<i>Motivo</i> de prueba', E'Primera línea\\nSegunda línea',
        'Persona Prueba09', '${CAMBIOS}', 0),
      (9002, 1004, '2026-12-04 12:30:00', '${LARGO}', NULL, 'Persona Prueba09', '{"mal', 0),
      (9003, 1004, NULL, NULL, NULL, NULL,
        '{"CDCASUB_Impacto":{"afectaSeguridad":{"valor_inicial":"a","valor_final":"a"}}}', 0)`,
  );
const quitarRechazos = (databaseUrl: string) =>
  ejecutar(databaseUrl, "DELETE FROM condor_legacy.tbrechazos WHERE idrechazo > 9000");

test(`${titulo("HI01")} [CON-009/tiempo-por-estado] [CON-009/historial-de-estados]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(TECNICO);
  const describir = (texto: string) =>
    ejecutar(
      databaseUrl,
      `UPDATE condor_legacy.tbestados SET descripcion = ${texto} WHERE idestado = 5`,
    );
  await describir("'Descripción de prueba'");
  try {
    await p.goto(`${url}/condor/solicitudes/1005`);
    await abierta(p, "PC-2026-0118");
    const PERSONA = "Persona Prueba02";
    expect(await celdas(estados(p))).toEqual([
      ["PRE-REGISTRO Pasado", "1d 0m", "N/A", "06/10/2026 09:00", PERSONA, ""],
      ["REGISTRO Pasado", "2d 0m", "06/10/2026 09:00", "08/10/2026 09:00", PERSONA, ""],
      [
        "DESARROLLO TÉCNICO Pasado",
        "20d 0m",
        "08/10/2026 09:00",
        "28/10/2026 09:00",
        "Persona Prueba03",
        "",
      ],
      ["MODIFICACIÓN Pasado", "10d 0m", "20/11/2026 09:00", "25/11/2026 09:00", PERSONA, ""],
      [
        "VALIDACIÓN PasadoDescripción de prueba",
        "3d 0m",
        "25/11/2026 09:00",
        "26/11/2026 09:00",
        PERSONA,
        "2",
      ],
      ["Descargar el documento de VALIDACIÓN"],
      ["REVISIÓN Pasado", "35d 0m", "26/11/2026 09:00", "15/12/2026 09:00", PERSONA, "2"],
      ["FORMALIZACIÓN Pasado", "15d 0m", "15/12/2026 09:00", "30/12/2026 09:00", PERSONA, ""],
      ["APROBADA Actual", "0m", "", "", "", ""],
      ["Rechazado No aplica", "", "", "", "", ""],
    ]);
    await expect(ficha(p).locator('[aria-current="step"]')).toContainText("APROBADA");
    await estados(p).scrollIntoViewIfNeeded();
    await captura(p, "HI01", "-a-aprobada");
  } finally {
    await describir("NULL");
  }

  await p.goto(`${url}/condor/solicitudes/1006`);
  await abierta(p, "CDCA-2026-0074");
  await expect(estados(p)).toBeVisible();
  expect((await celdas(estados(p))).slice(-3)).toEqual([
    ["FORMALIZACIÓN Pasado", "0m", "N/A", "N/A", "N/A", ""],
    ["APROBADA No aplica", "", "", "", "", ""],
    ["Rechazado Actual", expect.stringMatching(/^\d/), "", "", "", ""],
  ]);

  // A solicitud that went back: a later state already has its time.
  await ejecutar(
    databaseUrl,
    "UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 3 WHERE idsolicitud = 1004",
  );
  try {
    await p.goto(`${url}/condor/solicitudes/1004`);
    await abierta(p, "CDCASUB-2026-0019");
    await expect(estados(p)).toBeVisible();
    expect((await celdas(estados(p))).slice(1, 5).map((fila) => fila.slice(0, 2))).toEqual([
      ["REGISTRO Pasado", "2d 0m"],
      ["DESARROLLO TÉCNICO Actual", expect.stringMatching(/^\d/)],
      ["MODIFICACIÓN Futuro", "3d 0m"],
      ["VALIDACIÓN Futuro", ""],
    ]);
    await captura(p, "HI01", "-b-devuelta");
  } finally {
    await ejecutar(
      databaseUrl,
      "UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 4 WHERE idsolicitud = 1004",
    );
  }
});

test(`${titulo("HI02")} [CON-009/rechazos-de-calidad] [CON-056/cambios-tras-el-rechazo]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  await ponerRechazos(databaseUrl);
  try {
    await p.goto(`${url}/condor/solicitudes/1004`);
    await expect(parte(p, "Rechazos de Calidad").locator("> summary")).toHaveText(
      "Rechazos de Calidad (4, 2 con cambios)",
    );
    const filas = await celdas(rechazos(p));
    expect(filas.filter((fila) => fila.length > 1)).toEqual([
      [
        "18/12/2026 09:00",
        "Persona Prueba02",
        "Falta actualizar el plano de la placa",
        "Se pide adjuntar el plano actualizado (datos inventados).",
      ],
      [
        "05/12/2026 12:30",
        "Persona Prueba09",
        "<i>Motivo</i> de prueba",
        "Primera línea\nSegunda línea",
      ],
      ["04/12/2026 12:30", "Persona Prueba09", LARGO, "N/A"],
      ["Sin fecha", "N/A", "N/A", "N/A"],
    ]);
    expect(filas.filter((fila) => fila.length === 1).flat()).toEqual([
      "No se guardó ningún cambio tras este rechazo.",
      expect.stringMatching(/^Ver cambios tras el rechazo del 05\/12\/2026 12:30/),
      "Hay cambios guardados tras este rechazo, pero no se pueden leer.",
      "Los datos que se cambiaron tras este rechazo volvieron a su valor anterior.",
    ]);
    await expect(rechazos(p).getByText("Primera línea")).toHaveCSS("white-space", "pre-wrap");
    await rechazos(p).scrollIntoViewIfNeeded();
    await captura(p, "HI02", "-a-rechazos");

    const cambios = rechazos(p).locator("details");
    await expect(cambios).toHaveCount(1);
    await expect(cambios.getByText("(Vacío)")).toBeHidden();
    await cambios.locator("summary").click();
    await expect(cambios.getByText("(Vacío)")).toBeVisible();
    await expect(cambios.locator("caption")).toHaveText(["DETALLE Y DESCRIPCIÓN", "MOTIVOS"]);
    expect(await celdas(cambios.locator("> .sol-datos"))).toEqual([
      [
        "Plano / Especificación",
        "(Vacío)",
        "<b>Plano 2</b>\nHoja 3",
        "Persona Prueba03 el 06/12/2026 08:15",
      ],
      ["Afecta Seguridad", "No", "Sí", "Persona Prueba09 el 07/12/2026 18:40"],
    ]);
    await cambios.scrollIntoViewIfNeeded();
    await captura(p, "HI02", "-b-cambios");
  } finally {
    await quitarRechazos(databaseUrl);
  }
});

test(`${titulo("HI03")} [CON-009/hitos-del-rac] [CON-063/historial-del-rac]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(TECNICO);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbvalidacionrevision (id, idsolicitud, ordinal, fechaenvio)
      VALUES (9001, 1005, 3, '2026-12-20 10:05:00')`,
  );
  try {
    await p.goto(`${url}/condor/solicitudes/1005`);
    await expect(parte(p, "Envíos al RAC").locator("> summary")).toHaveText("Envíos al RAC (3)");
    expect(await celdas(envios(p))).toEqual([
      ["Vuelta 3", "Pendiente", "20/12/2026 10:05", "N/A", "N/A", "N/A"],
      ["Vuelta 2", "Aprobado", "26/11/2026 09:00", "15/12/2026 09:00", "Persona Prueba02", "N/A"],
      [
        "Vuelta 1",
        "Con comentarios",
        "04/11/2026 09:00",
        "20/11/2026 09:00",
        "Persona Prueba02",
        "Falta el ensayo (inventado).",
      ],
      ["Descargar el documento de la vuelta 1"],
    ]);
    await expect(ficha(p)).toContainText("No hay rechazos de Calidad.");
    await envios(p).scrollIntoViewIfNeeded();
    await captura(p, "HI03");
  } finally {
    await ejecutar(databaseUrl, "DELETE FROM condor_legacy.tbvalidacionrevision WHERE id = 9001");
  }
  await p.goto(`${url}/condor/solicitudes/1001`);
  await expect(ficha(p)).toContainText("No hay envíos al RAC.");
});

test(titulo("HI04"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await ponerRechazos(databaseUrl);
  try {
    await p.goto(`${url}/condor/solicitudes/1004`);
    await expect(estados(p)).toBeVisible();
    const resumen = (nombre: string) => parte(p, nombre).locator("> summary");
    await ficha(p).getByRole("link", { name: "Cerrar la ficha" }).focus();
    // The pending actions above take the focus too, so that they are read.
    do await p.keyboard.press("Tab");
    while (await p.locator("[data-pendiente]:focus").count());
    await expect(resumen("Datos específicos")).toBeFocused();
    await p.keyboard.press("Enter");
    await p.keyboard.press("Tab");
    await expect(resumen("Estados y tiempos")).toBeFocused();
    await p.keyboard.press("Enter");
    await expect(estados(p)).toBeHidden();
    await p.keyboard.press("Tab");
    await expect(resumen("Rechazos de Calidad")).toBeFocused();
    await p.keyboard.press("Tab");
    await expect(rechazos(p).locator("summary")).toBeFocused();
    await p.keyboard.press("Space");
    await expect(rechazos(p).getByText("(Vacío)")).toBeVisible();
    await captura(p, "HI04", "-a-teclado");

    // Both histories are loaded: coming back keeps neither what was opened nor what was folded.
    const enlace = (codigo: string) =>
      p.getByRole("region", { name: "Resultados" }).getByRole("link", { name: codigo });
    await enlace("PC-2026-0118").click();
    await abierta(p, "PC-2026-0118");
    await expect(estados(p)).toBeVisible();
    await p.goBack();
    await abierta(p, "CDCASUB-2026-0019");
    await expect(estados(p)).toBeVisible();
    await expect(rechazos(p).getByText("(Vacío)")).toBeHidden();

    await p.setViewportSize({ width: 390, height: 768 });
    await p.reload();
    await expect(resumen("Rechazos de Calidad")).toHaveText(
      "Rechazos de Calidad (4, 2 con cambios)",
    );
    await expect(ficha(p).locator("details[open]")).toHaveCount(0);
    await resumen("Envíos al RAC").scrollIntoViewIfNeeded();
    await captura(p, "HI04", "-b-estrecho");
  } finally {
    await quitarRechazos(databaseUrl);
  }
});

test(titulo("HI05"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await ponerRechazos(databaseUrl);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbvalidacionrevision
      (id, idsolicitud, ordinal, fechaenvio, fecharecepcion, resultado, usuario, comentarios) VALUES
      (9001, 1004, 1, '2026-12-08 09:00', '2026-12-10 09:00', 'COMENTARIOS', 'Persona Prueba02',
        'Falta el ensayo (inventado).'),
      (9002, 1004, 2, '2026-12-12 09:00', '2026-12-14 09:00', 'APROBADO', 'Persona Prueba02', NULL)`,
  );
  try {
    await p.goto(`${url}/condor/solicitudes/1004`);
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1920, 1366, 1280, 1279, 900, 390, 360]) {
        await p.setViewportSize({ width, height: 768 });
        await p.goto(`${url}/condor/solicitudes/1004`);
        await expect(parte(p, "Envíos al RAC")).toBeVisible();
        const cerrados = ficha(p).locator("details:not([open]) > summary");
        while ((await cerrados.count()) > 0) await cerrados.first().click();
        await expect(rechazos(p).getByText("(Vacío)")).toBeVisible();
        await sinDesplazamiento(p, width);
        expect(await ficha(p).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
        // Side by side where they fit, one under the other where they do not.
        const [primera, segunda] = await envios(p)
          .locator("tbody tr")
          .first()
          .locator("> *")
          .evaluateAll((c) => c.map((celda) => celda.getBoundingClientRect().top));
        expect(primera === segunda).toBe(width >= 900);
        for (const [nombre, t] of [
          ["estados", estados(p)],
          ["rechazos", rechazos(p)],
          ["rac", envios(p)],
        ] as const) {
          await t.evaluate((e) => e.parentElement?.scrollIntoView());
          await captura(p, "HI05", `-${tema.toLowerCase()}-${width}-${nombre}`);
        }
        if (width === 1366) {
          await p.getByRole("button", { name: "Filtros", exact: true }).click();
          await rechazos(p).evaluate((e) => e.parentElement?.scrollIntoView());
          await p.getByRole("searchbox").scrollIntoViewIfNeeded();
          await captura(p, "HI05", `-${tema.toLowerCase()}-${width}-con-filtros`);
        }
      }
    }
  } finally {
    await quitarRechazos(databaseUrl);
    await ejecutar(databaseUrl, "DELETE FROM condor_legacy.tbvalidacionrevision WHERE id > 9000");
  }
});
