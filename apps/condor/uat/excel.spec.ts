import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { leerLibro } from "../tests/ayudas.js";
import {
  ADMIN,
  CALIDAD,
  captura,
  ejecutar,
  guardarSalida,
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
const LISTAS = ["solicitudes", "peticiones"] as const;
type Lista = (typeof LISTAS)[number];

const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const boton = (p: Page) => resultados(p).getByRole("button", { name: /^Exportar a Excel/ });
const aviso = (p: Page) => p.getByRole("alert");

/** Presses the button and reads the file that is saved: its name, and its rows with the headers. */
async function exportar(p: Page, accion = () => boton(p).click()) {
  const [descarga] = await Promise.all([p.waitForEvent("download"), accion()]);
  const { filas } = await leerLibro(readFileSync(await descarga.path()));
  return { nombre: descarga.suggestedFilename(), filas };
}

/** What the table says, as the file has it: empty instead of «N/A», and real numbers and dates. */
async function enPantalla(p: Page): Promise<unknown[][]> {
  const filas = await resultados(p)
    .getByRole("row")
    .evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
  return filas.map((fila) =>
    fila.map((texto) => {
      if (texto === "N/A") return null;
      if (/^\d+$/.test(texto)) return Number(texto);
      const [, dia, mes, anio] = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(texto) ?? [];
      return dia ? new Date(`${anio}-${mes}-${dia}T00:00:00Z`) : texto;
    }),
  );
}

/** Each profile opens the list and exports it: the file has what the screen shows. */
async function exportaLoQueVe(
  p: Page,
  abrir: (pase: typeof ADMIN | typeof CALIDAD | typeof TECNICO) => Promise<{ url: string }>,
  [id, lista]: [string, Lista],
  totales: number[],
) {
  for (const [i, [perfil, pase]] of PERFILES.entries()) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/${lista}`);
    await expect(recuento(p)).toHaveText(`${totales[i]} ${lista}`);
    const { nombre, filas } = await exportar(p);
    expect(nombre).toMatch(new RegExp(`^${lista}-condor-\\d{8}\\.xlsx$`));
    expect(filas).toHaveLength((totales[i] ?? 0) + 1);
    expect(filas).toEqual(await enPantalla(p));
    await expect(aviso(p)).toHaveCount(0);
    expect(new URL(p.url()).pathname).toBe(`/condor/${lista}`);
    await captura(p, id, `-${perfil}`);
    guardarSalida(`${id}-${perfil}`, `${nombre}\n${filas.map((f) => f.join(" | ")).join("\n")}\n`);
  }
}

test(titulo("XL01"), async ({ page: p, abrir }) => {
  await exportaLoQueVe(p, abrir, ["XL01", "solicitudes"], [6, 6, 4]);
});

test(titulo("XL02"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  // Without its expediente nor its supplier, and with a text that looks like a formula.
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion)
      VALUES (900, 999, 998, '=1+1', 'APROBADA', '2026-12-28 00:30:00', 'Persona Prueba09')`,
  );
  try {
    await exportaLoQueVe(p, abrir, ["XL02", "peticiones"], [4, 4, 4]);
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub = 900",
    );
  }
});

test(titulo("XL03"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbsolicitudes (idsolicitud, idexpediente, tiposolicitud,
      codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
      SELECT 9000 + n, 412, 'PC', 'PC-PRUEBA-' || n, 1, '2026-01-01', 'Persona Prueba09'
      FROM generate_series(1, 30) n`,
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, idsolicitud, fechacreacion, usuariocreacion)
      SELECT 9000 + n, 412, 3, 'PCSUB', 'APROBADA', n, '2026-01-01', 'Persona Prueba09'
      FROM generate_series(1, 30) n`,
  );
  const nuevas = Array.from({ length: 30 }, (_, i) => 30 - i);
  try {
    await p.goto(`${url}/condor/solicitudes?pagina=2`);
    await expect(recuento(p)).toHaveText("36 solicitudes · Página 2 de 2");
    await p.getByLabel("Tipo", { exact: true }).selectOption({ label: "Propuesta de Cambio" });
    await expect(recuento(p)).toHaveText("32 solicitudes · Página 1 de 2");
    await resultados(p).getByRole("button", { name: "Siguiente" }).click();
    await expect(recuento(p)).toHaveText("32 solicitudes · Página 2 de 2");
    expect((await exportar(p)).filas.slice(1).map((f) => f[0])).toEqual([
      "PC-2026-0142",
      "PC-2026-0118",
      ...nuevas.map((n) => `PC-PRUEBA-${n}`),
    ]);
    await captura(p, "XL03", "-a-solicitudes");

    await p.goto(`${url}/condor/peticiones`);
    await expect(recuento(p)).toHaveText("33 peticiones · Página 1 de 2");
    await p.getByLabel("Vinculación a Condor", { exact: true }).selectOption("VINCULADA");
    await expect(recuento(p)).toHaveText("31 peticiones · Página 1 de 2");
    expect((await exportar(p)).filas.slice(1).map((f) => f[5])).toEqual([1003, ...nuevas]);
    await captura(p, "XL03", "-b-peticiones");
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud > 9000",
      "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub > 9000",
    );
  }
});

test(titulo("XL04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  for (const [direccion, texto, sufijo] of [
    ["solicitudes?q=noexiste", "No hay solicitudes con estos filtros.", "-a-solicitudes"],
    ["peticiones?fechaDesde=2026-12-27", "No hay peticiones con estos filtros.", "-b-peticiones"],
    [
      "peticiones?fechaDesde=2026-12-26&fechaHasta=2026-12-19",
      "Corrija las fechas para ver las peticiones.",
      "-c-fechas",
    ],
  ] as const) {
    await p.goto(`${url}/condor/${direccion}`);
    await expect(recuento(p)).toHaveText(texto);
    await expect(boton(p)).toBeDisabled();
    await captura(p, "XL04", sufijo);
  }
  await p.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(boton(p)).toBeEnabled();
});

test(titulo("XL05"), async ({ page: p, abrir, context, servidorConBase: { databaseUrl } }) => {
  const puerta = await abrir(CALIDAD);
  const descargas: string[] = [];
  p.on("download", (d) => descargas.push(d.suggestedFilename()));
  const falla = async (texto: string, sufijo: string) => {
    const antes = p.url();
    // Two failures in a row can have the same text: without this, the old notice would pass.
    const [pedida] = await Promise.all([p.waitForRequest(/\/exportar\.xlsx/), boton(p).click()]);
    await pedida.response();
    await expect(aviso(p)).toHaveText(texto);
    await expect(boton(p)).toBeFocused();
    expect(p.url()).toBe(antes);
    expect(descargas).toEqual([]);
    await captura(p, "XL05", sufijo);
  };
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion)
      SELECT 9000 + n, 412, 3, 'PCSUB', 'APROBADA', '2026-01-01', 'Persona Prueba09'
      FROM generate_series(1, 9998) n`,
  );
  try {
    await p.goto(`${puerta.url}/condor/peticiones`);
    await expect(recuento(p)).toHaveText("10.001 peticiones · Página 1 de 401");
    await falla(
      "La exportación admite como máximo 10.000 peticiones y hay 10.001 con estos filtros. Acote la búsqueda.",
      "-a-tope",
    );
    // The notice was about the previous filters.
    await p.getByLabel("Resultado", { exact: true }).selectOption("RECHAZADA");
    await expect(recuento(p)).toHaveText("1 petición");
    await expect(aviso(p)).toHaveCount(0);
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub > 9000",
    );
  }

  const SIN_TEXTO = "No se ha podido descargar el documento. Vuelva a intentarlo.";
  for (const lista of LISTAS) {
    await p.goto(`${puerta.url}/condor/${lista}`);
    await expect(boton(p)).toBeEnabled();
    puerta.rutaCaida = "/exportar.xlsx?";
    await falla(SIN_TEXTO, `-b-puerta-${lista}`);
    puerta.rutaCaida = undefined;
    await context.setOffline(true);
    await falla(SIN_TEXTO, `-c-sin-conexion-${lista}`);
    await context.setOffline(false);
    puerta.sesionCerrada = true;
    await falla("Su sesión ha caducado. Volver a entrar", `-d-sesion-${lista}`);
    puerta.sesionCerrada = false;
    // Coming back did not download anything by itself, and pressing again does.
    expect(descargas).toEqual([]);
    expect((await exportar(p)).filas).toEqual(await enPantalla(p));
    await expect(aviso(p)).toHaveCount(0);
    descargas.length = 0;
  }
});

test(titulo("XL06"), async ({ page: p, abrir }) => {
  const puerta = await abrir(TECNICO);
  let pedidos = 0;
  p.on("request", (r) => {
    if (r.url().includes("/exportar.xlsx")) pedidos += 1;
  });
  for (const [i, lista] of LISTAS.entries()) {
    await p.goto(`${puerta.url}/condor/${lista}`);
    await expect(boton(p)).toBeEnabled();
    await p.getByRole("button", { name: "Quitar filtros" }).focus();
    await p.keyboard.press("Tab");
    await expect(boton(p)).toBeFocused();
    let soltar = () => {};
    puerta.espera = new Promise((listo) => {
      soltar = listo;
    });
    const { filas } = await exportar(p, async () => {
      await p.keyboard.press("Enter");
      await expect(boton(p)).toHaveText("Exportar a Excel (descargando…)");
      await p.keyboard.press("Enter");
      await expect(boton(p)).toBeFocused();
      await captura(p, "XL06", `-${lista}`);
      puerta.espera = undefined;
      soltar();
    });
    expect(filas).toEqual(await enPantalla(p));
    await expect(boton(p)).toHaveText("Exportar a Excel");
    await expect(boton(p)).toBeFocused();
    expect(pedidos).toBe(i + 1);
    await p.keyboard.press("Tab");
    await expect(resultados(p).getByRole("link").first()).toBeFocused();
  }
});

test(titulo("XL07"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  puerta.rutaCaida = "/exportar.xlsx?";
  await p.goto(`${puerta.url}/condor/solicitudes`);
  for (const tema of ["Claro", "Oscuro"]) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
    await p.getByRole("menuitemradio", { name: tema }).click();
    for (const direccion of [...LISTAS, "solicitudes/1001", "peticiones/1"]) {
      // On a narrow screen the open record takes the place of the list.
      for (const width of direccion.includes("/") ? [1366] : [1366, 390]) {
        await p.setViewportSize({ width, height: 768 });
        await p.goto(`${puerta.url}/condor/${direccion}`);
        await expect(boton(p)).toBeEnabled();
        const sufijo = `-${tema.toLowerCase()}-${width}-${direccion.replace("/", "-")}`;
        await boton(p).scrollIntoViewIfNeeded();
        await captura(p, "XL07", sufijo);
        await boton(p).click();
        await expect(aviso(p)).toBeVisible();
        await sinDesplazamiento(p, width);
        if (width === 390)
          expect((await boton(p).boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await captura(p, "XL07", `${sufijo}-aviso`);
      }
    }
  }
});
