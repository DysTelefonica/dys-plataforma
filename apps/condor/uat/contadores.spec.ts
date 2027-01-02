import { expect, type Page } from "@playwright/test";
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

const CONTADOR = "/api/solicitudes?porPagina=1&soloPendientes=true";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const resultados = (p: Page) => p.getByRole("region", { name: "Resultados" });
const recuento = (p: Page) => resultados(p).getByRole("status");
const enMenu = (p: Page, name: string) => menu(p).getByRole("link", { name, exact: true });
const enInicio = (p: Page) => p.getByRole("main").getByRole("link", { name: /^Tareas pendientes/ });

/** The number is part of the accessible name of both links; without it, the name is only the entry. */
async function cuenta(p: Page, numero?: string) {
  const nombre = numero ? `Tareas pendientes ${numero}` : "Tareas pendientes";
  await expect(enMenu(p, nombre)).toBeVisible();
  await expect(enInicio(p)).toHaveAccessibleName(
    `${nombre} Consulte solo las solicitudes pendientes para su perfil.`,
  );
}

const ponerEstado = (databaseUrl: string, id: number, estado: number) =>
  ejecutar(
    databaseUrl,
    `UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${estado} WHERE idsolicitud = ${id}`,
  );

test(`${titulo("CP01")} [CON-113/contador-pendientes]`, async ({ page: p, abrir }) => {
  for (const [sufijo, pase] of [
    ["-a-admin", ADMIN],
    ["-b-calidad", CALIDAD],
  ] as const) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/`);
    await cuenta(p, "4");
    await expect(enMenu(p, "Solicitudes")).toBeVisible();
    await captura(p, "CP01", `${sufijo}-inicio`);

    await enInicio(p).click();
    await expect(recuento(p)).toHaveText("4 solicitudes");
    await expect(enMenu(p, "Tareas pendientes 4")).toHaveAttribute("aria-current", "page");
    await captura(p, "CP01", `${sufijo}-lista`);
  }
});

test(`${titulo("CP02")} [CON-113/contador-pendientes-propias]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(TECNICO);
  await p.goto(`${url}/condor/`);
  await cuenta(p, "1");
  await captura(p, "CP02", "-a-una");
  await enMenu(p, "Tareas pendientes 1").click();
  await expect(recuento(p)).toHaveText("1 solicitud");

  // 1004 is not theirs; 1002 is.
  await ponerEstado(databaseUrl, 1004, 3);
  await ponerEstado(databaseUrl, 1002, 3);
  try {
    await p.goto(`${url}/condor/`);
    await cuenta(p, "2");
    await captura(p, "CP02", "-b-dos");
    await enInicio(p).click();
    await expect(recuento(p)).toHaveText("2 solicitudes");
  } finally {
    await ponerEstado(databaseUrl, 1004, 4);
    await ponerEstado(databaseUrl, 1002, 5);
  }
});

test(titulo("CP03"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(TECNICO);
  await ponerEstado(databaseUrl, 1003, 4);
  try {
    const respuesta = p.waitForResponse((r) => r.url().endsWith(CONTADOR));
    await p.goto(`${url}/condor/`);
    expect(await (await respuesta).json()).toEqual({ filas: [], total: 0 });
    await cuenta(p);
    await captura(p, "CP03");
    await enInicio(p).click();
    await expect(recuento(p)).toHaveText("No hay solicitudes con estos filtros.");
  } finally {
    await ponerEstado(databaseUrl, 1003, 3);
  }
});

test(titulo("CP04"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  puerta.rutaCaida = CONTADOR;
  const respuesta = p.waitForResponse((r) => r.url().endsWith(CONTADOR));
  await p.goto(`${puerta.url}/condor/`);
  expect((await respuesta).status()).toBe(502);
  await cuenta(p);
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p, "CP04");

  await enMenu(p, "Tareas pendientes").click();
  await expect(recuento(p)).toHaveText("4 solicitudes");

  puerta.rutaCaida = undefined;
  await enMenu(p, "Inicio").click();
  await cuenta(p, "4");
});

test(titulo("CP05"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await p.clock.install();
  await p.goto(`${url}/condor/solicitudes?soloPendientes=true`);
  await expect(recuento(p)).toHaveText("4 solicitudes");
  await expect(enMenu(p, "Tareas pendientes 4")).toBeVisible();
  try {
    await ponerEstado(databaseUrl, 1005, 9);
    await p.getByRole("button", { name: "Buscar" }).click();
    await expect(recuento(p)).toHaveText("5 solicitudes");
    await expect(enMenu(p, "Tareas pendientes 5")).toBeVisible();

    await ponerEstado(databaseUrl, 1005, 8);
    await p.clock.fastForward(16_000);
    await enMenu(p, "Inicio").click();
    await cuenta(p, "4");

    await ponerEstado(databaseUrl, 1005, 9);
    await p.clock.fastForward(16_000);
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await cuenta(p, "5");
  } finally {
    await ponerEstado(databaseUrl, 1005, 8);
  }
});

test(titulo("CP06"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  await p.goto(`${url}/condor/`);
  await cuenta(p, "4");
  await enMenu(p, "Solicitudes").focus();
  await p.keyboard.press("Tab");
  await expect(enMenu(p, "Tareas pendientes 4")).toBeFocused();
  await captura(p, "CP06", "-a-menu");
  await p.keyboard.press("Enter");
  await expect(recuento(p)).toHaveText("4 solicitudes");

  await p.goBack();
  await p
    .getByRole("main")
    .getByRole("link", { name: /^Solicitudes/ })
    .focus();
  await p.keyboard.press("Tab");
  await expect(enInicio(p)).toBeFocused();
  await captura(p, "CP06", "-b-inicio");
  await p.keyboard.press("Enter");
  await expect(recuento(p)).toHaveText("4 solicitudes");
});

test(titulo("CP07"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(ADMIN);
  await ejecutar(
    databaseUrl,
    `INSERT INTO condor_legacy.tbsolicitudes
      (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, idestadointerno, fechacreacion, usuariocreacion)
      SELECT 3000 + n, 412, 'PC', 'PC-PRUEBA-' || n, 1, '2026-01-01', 'Persona Prueba02'
      FROM generate_series(1, 120) n`,
  );
  try {
    await p.goto(`${url}/condor/`);
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const [width, height] of [
        [1366, 768],
        [390, 844],
      ] as const) {
        await p.setViewportSize({ width, height });
        await p.reload();
        await cuenta(p, "124");
        await sinDesplazamiento(p, width);
        const sufijo = `-${tema.toLowerCase()}-${width}`;
        await captura(p, "CP07", sufijo);
        await captura(enMenu(p, "Tareas pendientes 124"), "CP07", `${sufijo}-menu`);
      }
    }
  } finally {
    await ejecutar(
      databaseUrl,
      "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud BETWEEN 3001 AND 3120",
    );
  }
});
