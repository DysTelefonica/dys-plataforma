import { expect, type Page } from "@playwright/test";
import {
  ADMIN,
  CALIDAD,
  captura,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const TITULO = "Qué es Condor y cómo avanza una solicitud";
const TIPOS = [
  "«Propuesta de Cambio»",
  "«Concesión/Desviación»",
  "«Propuesta de Cambio de subcontratista»",
  "«Concesión/Desviación de subcontratista»",
];
const ESTADOS = [
  "PRE-REGISTRO",
  "REGISTRO",
  "DESARROLLO TÉCNICO",
  "MODIFICACIÓN",
  "VALIDACIÓN",
  "REVISIÓN",
  "FORMALIZACIÓN",
  "APROBADA",
];

const enMenu = (p: Page) =>
  p
    .getByRole("navigation", { name: "Menú principal de Condor" })
    .getByRole("link", { name: "Ayuda", exact: true });
const guia = (p: Page) =>
  p
    .getByRole("region", { name: "Guías disponibles" })
    .getByRole("listitem")
    .filter({ has: p.getByRole("heading", { name: TITULO }) });

/** Open and whole: the four types, the eight states in order and the rejection. */
async function seLee(p: Page) {
  await expect(p).toHaveURL(/\/condor\/ayuda$/);
  await expect(guia(p).getByText(/^Hay cuatro tipos de solicitud/)).toBeVisible();
  for (const tipo of TIPOS) await expect(guia(p)).toContainText(tipo);
  const estados = guia(p).getByText(/^\d\. «/);
  await expect(estados).toHaveText(ESTADOS.map((e, i) => new RegExp(`^${i + 1}\\. «${e}»`)));
  for (const estado of await estados.all()) await expect(estado).toBeVisible();
  await expect(guia(p).getByText(/^«Rechazado» es/)).toBeVisible();
}

test(`${titulo("GU01")} [CON-003/manual-desde-menu-principal]`, async ({ page: p, abrir }) => {
  for (const [sufijo, pase] of [
    ["-a-admin", ADMIN],
    ["-b-calidad", CALIDAD],
  ] as const) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/`);
    await enMenu(p).click();
    await seLee(p);
    await captura(p, "GU01", sufijo);
  }
});

test(`${titulo("GU02")} [CON-003/manual-desde-menu-tecnico]`, async ({ page: p, abrir }) => {
  const { url } = await abrir(TECNICO);
  await p.goto(`${url}/condor/`);
  await enMenu(p).click();
  await seLee(p);
  await captura(p, "GU02");
});

test(titulo("GU03"), async ({ page: p, abrir }) => {
  for (const [sufijo, pase] of [
    ["-a-admin", ADMIN],
    ["-b-calidad", CALIDAD],
    ["-c-tecnico", TECNICO],
  ] as const) {
    const { url } = await abrir(pase);
    await p.goto(`${url}/condor/`);
    const enlace = p.getByRole("main").getByRole("link", { name: "«Ayuda»" });
    await expect(enlace).toBeVisible();

    await p.keyboard.press("?");
    const panel = p.locator("#panel-ayuda-contextual");
    await expect(panel.getByRole("button", { name: new RegExp(TITULO) })).toBeVisible();
    await captura(p, "GU03", `${sufijo}-panel`);
    await p.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    await enlace.focus();
    await p.keyboard.press("Enter");
    await seLee(p);

    await p.getByRole("searchbox").focus();
    await p.keyboard.type("formalizacion");
    await expect(guia(p)).toBeVisible();
    await p.getByRole("searchbox").fill("");

    const primero = guia(p).getByText(/^1\. «PRE-REGISTRO»/);
    await guia(p).locator("summary").focus();
    await p.keyboard.press("Enter");
    await expect(primero).toBeHidden();
    await p.keyboard.press("Enter");
    await expect(primero).toBeVisible();
    await captura(p, "GU03", `${sufijo}-guia`);
  }
});

test(titulo("GU04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(CALIDAD);
  for (const tema of ["Claro", "Oscuro"]) {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/condor/ayuda`);
    await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
    await p.getByRole("menuitemradio", { name: tema }).click();
    for (const width of [1366, 390]) {
      await p.setViewportSize({ width, height: 844 });
      await p.reload();
      await seLee(p);
      await sinDesplazamiento(p, width);
      await captura(guia(p), "GU04", `-${tema.toLowerCase()}-${width}`);
    }
  }
});
