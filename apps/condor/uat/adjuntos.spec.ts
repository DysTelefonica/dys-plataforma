import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  ADMIN,
  CALIDAD,
  captura,
  ejecutar,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const PERFILES = [
  ["admin", ADMIN],
  ["calidad", CALIDAD],
  ["tecnico", TECNICO],
] as const;

const ficha = (p: Page) => p.getByRole("region", { name: /^(Solicitud|Petición)( |$)/ });
const cabecera = (p: Page) => ficha(p).getByRole("heading", { level: 2 });
const parte = (p: Page) =>
  ficha(p)
    .locator("details")
    .filter({ has: p.locator('> summary h3:text-is("Adjuntos")') });
const resumen = (p: Page) => parte(p).locator("> summary");
const boton = (p: Page, nombre: string) =>
  ficha(p).getByRole("button", { name: `Descargar ${nombre}` });
const aviso = (p: Page) => p.getByRole("alert");
const celdas = (p: Page) =>
  parte(p)
    .locator("tbody > tr")
    .evaluateAll((filas) => filas.map((f) => [...f.children].map((c) => c.textContent)));

/** Waits for the file that a button saves: its name and what it has inside. */
async function descargado(p: Page, accion: () => Promise<unknown>) {
  const [descarga] = await Promise.all([p.waitForEvent("download"), accion()]);
  return [descarga.suggestedFilename(), readFileSync(await descarga.path(), "utf8")];
}

/** Attachments of these tests, newer than the ones of the seed. */
const poner = (databaseUrl: string, idSolicitud: number, ...filas: (string | null)[][]) => {
  const texto = (v: string | null | undefined) =>
    v == null ? "NULL" : `'${v.replaceAll("'", "''")}'`;
  return ejecutar(
    databaseUrl,
    ...filas.map(
      ([nombre, tipo, etapa, descripcion], i) => `INSERT INTO condor_legacy.tbadjuntos
        (idadjunto, idsolicitud, nombrearchivo, tipoaccion, etapawf, descripcion, fechasubida,
          usuariosubida)
        VALUES (${9001 + i}, ${idSolicitud}, ${texto(nombre)}, ${texto(tipo)}, ${texto(etapa)},
          ${texto(descripcion)}, '2026-12-${30 - i} 09:00:00', 'Persona Prueba09')`,
    ),
  );
};
const quitar = (databaseUrl: string) =>
  ejecutar(databaseUrl, "DELETE FROM condor_legacy.tbadjuntos WHERE idadjunto > 9000");

const SIN_FICHERO = "El fichero de este documento no está en la carpeta de documentos de Condor.";

test(`${titulo("AD01")} [CON-009/abrir-adjuntos] [CON-014/lista-de-adjuntos]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  await poner(
    databaseUrl,
    1001,
    ["<b>plano.pdf", "Adjuntado", "3", "Primera línea\nSegunda línea"],
    ["sin-estado.pdf", "Generado", "99", ""],
    ["", null, null, null],
  );
  try {
    for (const [perfil, pase] of PERFILES) {
      const { url } = await abrir(pase);
      await p.goto(`${url}/condor/solicitudes/1001`);
      await expect(resumen(p)).toHaveText("Adjuntos (5)");
      await expect(parte(p).locator("thead th")).toHaveText([
        "Nombre",
        "Tipo",
        "Etapa",
        "Descripción",
      ]);
      const DE_REGISTRO = ["Adjuntado", "REGISTRO", "Adjunto de la etapa REGISTRO"];
      expect(await celdas(p)).toEqual([
        [
          "Descargar <b>plano.pdf",
          "Adjuntado",
          "DESARROLLO TÉCNICO",
          "Primera línea\nSegunda línea",
        ],
        ["Descargar sin-estado.pdf", "Generado", "Estado ID 99", "N/A"],
        ["Sin nombre", "N/A", "N/A", "N/A"],
        ["Descargar pc-0142-plano.pdf", ...DE_REGISTRO],
        ["Descargar pc-0142-propuesta.pdf", ...DE_REGISTRO],
      ]);
      await expect(parte(p).getByRole("button")).toHaveCount(4);
      await parte(p).scrollIntoViewIfNeeded();
      await captura(p, "AD01", `-a-${perfil}`);
    }
    const { url } = await abrir(CALIDAD);
    await p.goto(`${url}/condor/solicitudes/1006`);
    await expect(parte(p)).toHaveText("Adjuntos (0)No hay adjuntos.");
    await parte(p).scrollIntoViewIfNeeded();
    await captura(p, "AD01", "-b-sin-adjuntos");
  } finally {
    await quitar(databaseUrl);
  }
});

test(`${titulo("AD02")} [CON-014/descargar-adjunto]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl, anexos },
}) => {
  const nombre = "Informe año 2026; 'versión' (1) #2.pdf";
  writeFileSync(join(anexos, nombre), "contenido inventado");
  await poner(databaseUrl, 1001, [nombre, "Adjuntado", "REGISTRO", null]);
  try {
    for (const [perfil, pase] of PERFILES) {
      const { url } = await abrir(pase);
      await p.goto(`${url}/condor/solicitudes/1001`);
      expect(await descargado(p, () => boton(p, nombre).click())).toEqual([
        nombre,
        "contenido inventado",
      ]);
      await expect(aviso(p)).toHaveCount(0);
      await expect(cabecera(p)).toHaveText("Solicitud PC-2026-0142");
      expect(new URL(p.url()).pathname).toBe("/condor/solicitudes/1001");
      await captura(p, "AD02", `-${perfil}`);
    }
  } finally {
    await quitar(databaseUrl);
  }
});

test(`${titulo("AD03")} [CON-066/documento-de-cada-estado] [CON-066/documento-de-cada-envio-rac] [CON-111/documento-original-de-la-peticion] [CON-016/abrir-documento]`, async ({
  page: p,
  abrir,
  servidorConBase: { anexos },
}) => {
  const DOCUMENTO = ["pc-0118-v1.docx", "documento inventado"] as const;
  const ORIGINAL = ["peticion-1-original.pdf", "original inventado"] as const;
  for (const [nombre, contenido] of [DOCUMENTO, ORIGINAL])
    writeFileSync(join(anexos, nombre), contenido);
  const { url } = await abrir(TECNICO);
  await p.goto(`${url}/condor/solicitudes/1005`);
  // Only the state and the round that have one.
  for (const fase of ["VALIDACIÓN"]) {
    await ficha(p)
      .getByRole("button", { name: `Ver detalle de ${fase}` })
      .click();
  }
  const delHistorial = ficha(p).getByRole("button", { name: /^(Abrir Word|\[Word\])/ });
  await expect(delHistorial).toHaveText(["Abrir Word de VALIDACIÓN", "[Word] de la vuelta 1"]);
  for (const [i, sufijo] of [
    [0, "-a-estado"],
    [1, "-b-rac"],
  ] as const) {
    expect(await descargado(p, () => delHistorial.nth(i).click())).toEqual(DOCUMENTO);
    await captura(p, "AD03", sufijo);
  }
  await p.goto(`${url}/condor/solicitudes/1003`);
  const original = ficha(p).getByRole("button", { name: "Ver documento original" });
  expect(await descargado(p, () => original.click())).toEqual(ORIGINAL);
  await captura(p, "AD03", "-c-solicitud");
  await p.goto(`${url}/condor/peticiones/1`);
  expect(await descargado(p, () => boton(p, "peticion-1-original.pdf").click())).toEqual(ORIGINAL);
  await captura(p, "AD03", "-d-peticion");
  await expect(aviso(p)).toHaveCount(0);
});

test(`${titulo("AD04")} [CON-110/abrir-la-peticion] [CON-083/peticion-vinculada]`, async ({
  page: p,
  abrir,
}) => {
  for (const [perfil, pase] of PERFILES) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/solicitudes/1003`);
    await ficha(p).getByRole("link", { name: "Ver solicitud SUB" }).press("Enter");
    await expect(cabecera(p)).toHaveText("Petición 1");
    await expect(cabecera(p)).toBeFocused();
    expect(new URL(p.url()).pathname).toBe("/condor/peticiones/1");
    await p.goBack();
    await expect(cabecera(p)).toHaveText("Solicitud PCSUB-2026-0031");
    await expect(ficha(p)).toContainText("Proviene de la solicitud de sub-suministrador 1");
    await captura(p, "AD04", `-${perfil}`);
  }
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/solicitudes/1001`);
  await expect(resumen(p)).toBeVisible();
  await expect(ficha(p)).not.toContainText("Proviene de");
  await expect(ficha(p).getByRole("button", { name: "Ver documento original" })).toHaveCount(0);
});

test(
  titulo("AD05"),
  async ({ page: p, abrir, context, servidorConBase: { databaseUrl, anexos } }) => {
    const puerta = await abrir(CALIDAD);
    const descargas: string[] = [];
    p.on("download", (d) => descargas.push(d.suggestedFilename()));
    const falla = async (cual: Locator, texto: string, sufijo: string) => {
      const antes = p.url();
      // Two failures in a row can have the same text: without this, the old notice would pass.
      const [pedida] = await Promise.all([
        p.waitForRequest(/\/(adjuntos\/\d+|documento)$/),
        cual.click(),
      ]);
      await pedida.response();
      await expect(aviso(p)).toHaveText(texto);
      await expect(cual).toBeFocused();
      expect(p.url()).toBe(antes);
      expect(descargas).toEqual([]);
      await aviso(p).scrollIntoViewIfNeeded();
      await captura(p, "AD05", sufijo);
    };
    // The document of the round 1 is no longer there, as when somebody deletes it.
    await ejecutar(
      databaseUrl,
      "UPDATE condor_legacy.tbvalidacionrevision SET idadjunto = 9999 WHERE idsolicitud = 1005 AND ordinal = 1",
    );
    try {
      await p.goto(`${puerta.url}/condor/solicitudes/1005`);
      await ficha(p).getByRole("button", { name: "Ver detalle de REVISIÓN" }).click();
      await falla(
        ficha(p).getByRole("button", { name: "[Word] de la vuelta 1" }),
        "No se ha encontrado el adjunto en esta solicitud.",
        "-a-no-existe",
      );
    } finally {
      await ejecutar(
        databaseUrl,
        "UPDATE condor_legacy.tbvalidacionrevision SET idadjunto = 5 WHERE idsolicitud = 1005 AND ordinal = 1",
      );
    }

    await p.goto(`${puerta.url}/condor/solicitudes/1001`);
    const plano = boton(p, "pc-0142-plano.pdf");
    await falla(plano, SIN_FICHERO, "-b-sin-fichero");

    writeFileSync(join(anexos, "pc-0142-plano.pdf"), "plano inventado");
    renameSync(anexos, `${anexos}-fuera`);
    try {
      await falla(
        plano,
        "Ahora no se pueden descargar documentos porque su carpeta no está disponible en el servidor.",
        "-c-sin-carpeta",
      );
    } finally {
      renameSync(`${anexos}-fuera`, anexos);
    }

    puerta.rutaCaida = "/adjuntos/2";
    puerta.textoCaida =
      "No se ha podido leer el fichero de este documento. Vuelva a intentarlo más tarde.";
    await falla(plano, puerta.textoCaida, "-d-no-se-lee");
    puerta.textoCaida = undefined;
    const SIN_TEXTO = "No se ha podido descargar el documento. Vuelva a intentarlo.";
    await falla(plano, SIN_TEXTO, "-e-puerta");
    puerta.rutaCaida = undefined;

    await context.setOffline(true);
    await falla(plano, SIN_TEXTO, "-f-sin-conexion");
    await context.setOffline(false);

    puerta.sesionCerrada = true;
    await falla(plano, "Su sesión ha caducado. Volver a entrar", "-g-sesion");
    puerta.sesionCerrada = false;

    // Coming back did not download anything by itself.
    expect(descargas).toEqual([]);
    expect(await descargado(p, () => plano.click())).toEqual([
      "pc-0142-plano.pdf",
      "plano inventado",
    ]);
    await expect(aviso(p)).toHaveCount(0);

    await p.goto(`${puerta.url}/condor/peticiones/1`);
    descargas.length = 0;
    renameSync(anexos, `${anexos}-fuera`);
    try {
      await falla(
        boton(p, "peticion-1-original.pdf"),
        "Ahora no se pueden descargar documentos porque su carpeta no está disponible en el servidor.",
        "-h-peticion",
      );
    } finally {
      renameSync(`${anexos}-fuera`, anexos);
    }
  },
);

test(titulo("AD06"), async ({ page: p, abrir, servidorConBase: { anexos } }) => {
  const puerta = await abrir(TECNICO);
  writeFileSync(join(anexos, "pc-0142-plano.pdf"), "plano inventado");
  await p.goto(`${puerta.url}/condor/solicitudes/1001`);
  await expect(parte(p)).toBeVisible();
  let pedidos = 0;
  p.on("request", (r) => {
    if (r.url().endsWith("/adjuntos/2")) pedidos += 1;
  });
  const plano = boton(p, "pc-0142-plano.pdf");
  await resumen(p).focus();
  await p.keyboard.press("Tab");
  await expect(plano).toBeFocused();
  let soltar = () => {};
  puerta.espera = new Promise((listo) => {
    soltar = listo;
  });
  const fichero = await descargado(p, async () => {
    await p.keyboard.press("Enter");
    await expect(plano).toHaveText("Descargar pc-0142-plano.pdf (descargando…)");
    await p.keyboard.press("Enter");
    await expect(plano).toBeFocused();
    await captura(p, "AD06");
    puerta.espera = undefined;
    soltar();
  });
  expect(fichero).toEqual(["pc-0142-plano.pdf", "plano inventado"]);
  await expect(plano).toHaveText("Descargar pc-0142-plano.pdf");
  await expect(plano).toBeFocused();
  expect(pedidos).toBe(1);

  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await expect(plano).toBeHidden();
});

test(titulo("AD07"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const largo = "NombreDePruebaSinEspacios".repeat(9);
  await poner(
    databaseUrl,
    1001,
    [`${largo}.pdf`, "Adjuntado", "Documento Final Firmado", largo],
    ["informe de prueba con espacios.pdf", "Generado", "3", "Descripción corta"],
  );
  try {
    await p.goto(`${url}/condor/solicitudes/1001`);
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const width of [1366, 1280, 1279, 390]) {
        await p.setViewportSize({ width, height: 768 });
        await p.goto(`${url}/condor/solicitudes/1001`);
        await expect(resumen(p)).toHaveText("Adjuntos (4)");
        if (width === 390) await resumen(p).click();
        await boton(p, `${largo}.pdf`).click();
        await expect(aviso(p)).toHaveText(SIN_FICHERO);
        await sinDesplazamiento(p, width);
        expect(await ficha(p).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
        await parte(p).evaluate((e) => e.scrollIntoView());
        await captura(p, "AD07", `-${tema.toLowerCase()}-${width}`);
      }
    }
  } finally {
    await quitar(databaseUrl);
  }
});
