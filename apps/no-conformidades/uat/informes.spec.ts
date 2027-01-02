import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { leerDocx } from "../tests/docx.js";
import { captura, conBasePropia, test, titulo } from "./ayudas.js";
import { CALIDAD, campo, pestana, TECNICO } from "./edicion.js";

const boton = (p: Page) => p.getByRole("button", { name: "Informe Word" });
async function descargar(p: Page) {
  const [descarga] = await Promise.all([p.waitForEvent("download"), boton(p).click()]);
  const docx = await leerDocx(await readFile(await descarga.path()));
  return {
    ...docx,
    nombre: descarga.suggestedFilename(),
    titulos: docx.cuerpo.filter((x) => typeof x === "string"),
  };
}
const deProyecto = (...ids: number[]) =>
  ids.map((id) => `NO CONFORMIDAD NC${String(id).padStart(4, "0")}`);

test(`${titulo("IW01")} [NC-043/informe-de-una] [NC-143/informe-de-una]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto/4`);
  const una = await descargar(p);
  expect(una.nombre).toMatch(/^Informe_NC_\d{4}_\d{2}_\d{2}_\d{6}\.docx$/);
  expect(una.titulos).toEqual(deProyecto(4));
  expect(una.cuerpo).toContainEqual([["Nº:2      Acción correctiva de prueba 2"]]);
  await captura(p, "IW01", "-a-proyecto");

  const deCalidad = await abrirConBase(CALIDAD);
  await p.goto(`${deCalidad.url}/nc/nc-auditoria/1`);
  const deAuditoria = await descargar(p);
  expect(deAuditoria.nombre).toMatch(/^Informe_NC_Auditoria_/);
  expect(deAuditoria.titulos).toEqual(["NO CONFORMIDAD 01"]);
  await captura(p, "IW01", "-b-auditoria");
});

test(`${titulo("IW02")} [NC-230/informe-de-la-lista] [NC-252/informe-de-la-lista]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?q=prueba&sort=codigo&dir=asc&size=5&page=2`);
  await expect(p.locator("tbody tr")).toHaveCount(5);
  const lista = await descargar(p);
  expect(lista.titulos).toEqual(deProyecto(...Array.from({ length: 16 }, (_, i) => i + 1)));
  expect(lista.paginas).toBe(16);
  await captura(p, "IW02", "-a-lista");

  await p.goto(`${url}/nc/proyecto?codigo=NADA`);
  await expect(boton(p)).toBeDisabled();

  await p.goto(`${url}/nc/nc-auditoria?estado=todos`);
  await expect(p.locator("tbody tr")).toHaveCount(5);
  expect((await descargar(p)).titulos).toHaveLength(5);
  await captura(p, "IW02", "-b-auditoria");
});

test(`${titulo("IW03")} [NC-098/informe-de-una-tarea] [NC-103/informe-de-una-pendiente] [NC-247/informe-de-las-tareas] [NC-248/informe-de-las-pendientes]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/seguimiento`);
  await expect(p.locator("tbody tr")).toHaveCount(2);
  expect((await descargar(p)).titulos).toEqual(deProyecto(7, 5));
  await captura(p, "IW03", "-a-tareas");
  await pestana(p, "Revisión de estados").click();
  await campo(p, "Estado").selectOption("Todas");
  const codigos = p.locator("tbody tr td:first-child");
  await expect(codigos.first()).toBeVisible();
  const vistos = (await codigos.allInnerTexts()).map((t) => /NC\d{4}/.exec(t)?.[0]);
  expect((await descargar(p)).titulos).toEqual(vistos.map((c) => `NO CONFORMIDAD ${c}`));
  await captura(p, "IW03", "-b-revision");

  await p.goto(`${url}/nc/seguimiento-auditorias`);
  await expect(pestana(p, "Tareas")).toBeVisible();
  await expect(boton(p)).toHaveCount(0);

  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${url}/nc/seguimiento`);
  await expect(boton(p)).toBeVisible();
  await captura(p, "IW03", "-c-390");
});

const sinPlantillas = conBasePropia({ PLANTILLAS_FS_RAIZ: "" });
sinPlantillas(titulo("IW04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(TECNICO);
  await p.goto(`${url}/nc/proyecto/4`);
  await boton(p).click();
  await expect(p.getByRole("alert")).toHaveText(
    "El informe Word no está disponible: faltan sus plantillas en esta instalación.",
  );
  await expect(pestana(p, "General")).toBeVisible();
  await captura(p, "IW04");
});
