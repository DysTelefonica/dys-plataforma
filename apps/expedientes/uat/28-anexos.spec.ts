import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { abrirFicha, expect, fila, foto, iniciarSesion, test, titulo, valorCampo } from "./ayudas";
import { psql, Registro, vitest } from "./desarrollo";

/*
 * Pestaña Anexos de la ficha (EXP-115 a 117) y enlace de SharePoint (EXP-088). Expedientes reservados 21 a 28 (BU28 borra el 20),
 * con los anexos sembrados por `uat/datos/preparacion-ficha.sql` (P4) y sus ficheros por `uat/global-setup.ts`.
 */

const alerta = (page: Page) => page.getByRole("alert");
const dialogo = (page: Page) => page.getByRole("dialog");
const filas = (page: Page) => page.locator(".fi-tabla tbody tr");
const subir = (page: Page, nombre: string, contenido = "contenido sintético") =>
  page.locator('input[type="file"]').setInputFiles({
    name: nombre,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(contenido),
  });
const nombres = (page: Page) => page.locator(".fi-tabla tbody tr td:first-child").allInnerTexts();
const carpetaAnexos = () => {
  const ruta = process.env.UAT_CARPETA_ANEXOS;
  if (!ruta) throw new Error("Falta UAT_CARPETA_ANEXOS");
  return ruta;
};
const ficheros = (id: number): string[] => {
  const dir = join(carpetaAnexos(), "ANEXOS", String(id).padStart(5, "0"));
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

test(`${titulo("U50")} [EXP-115/anadir-un-documento]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 28, "anexos");
  await expect(page.getByText("Este expediente no tiene anexos.")).toBeVisible();
  await expect(page.getByText("Añadir anexo", { exact: true })).toBeVisible();
  await foto(page, "U50", "sin-anexos");
  await subir(page, "Memoria técnica año ñandú.pdf");
  await expect(page.getByText("Documento añadido.")).toBeVisible();
  await expect(filas(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Memoria técnica año ñandú.pdf" })).toBeVisible();
  await foto(page, "U50", "documento-anadido");
  await page.reload();
  await expect(filas(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Memoria técnica año ñandú.pdf" })).toBeVisible();
  await foto(page, "U50", "tras-recargar");
});

test(titulo("U51"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 21, "anexos");
  await expect(filas(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Acta de recepción.pdf" })).toBeVisible();
  await foto(page, "U51", "anexo-existente");
  await subir(page, "Acta de recepción.pdf");
  await expect(alerta(page)).toContainText("Ya hay un anexo con ese nombre en el expediente.");
  await foto(page, "U51", "mismo-nombre");
  await subir(page, "ACTA DE RECEPCIÓN.PDF");
  await expect(alerta(page)).toContainText("Ya hay un anexo con ese nombre en el expediente.");
  await foto(page, "U51", "mayusculas-distintas");
  await expect(filas(page)).toHaveCount(1);
  expect(await nombres(page)).toEqual(["Acta de recepción.pdf"]);
  expect(ficheros(21)).toEqual(["Acta de recepción.pdf"]);
});

test(titulo("U52"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 22, "anexos");
  const rechazos: [string, string, string][] = [
    ["programa.exe", "La extensión del documento no está permitida.", "extension-no-permitida"],
    ["sinextension", "La extensión del documento no está permitida.", "sin-extension"],
    ["a:b.pdf", "El nombre del documento no puede llevar barras ni los caracteres", "dos-puntos"],
    ["a..b.pdf", "El nombre del documento no puede contener «..».", "puntos-seguidos"],
    [`${"a".repeat(252)}.pdf`, "no puede superar los 255 caracteres", "nombre-largo"],
  ];
  for (const [nombre, mensaje, slug] of rechazos) {
    await subir(page, nombre);
    await expect(alerta(page)).toContainText(mensaje);
    await foto(page, "U52", slug);
  }
  expect(await nombres(page)).toEqual(["Plano.pdf"]);
  expect(ficheros(22)).toEqual(["Plano.pdf"]);
  // El servidor repite la comprobación aunque se salte la pantalla.
  for (const nombre of ["programa.exe", "a%3Ab.pdf", "..%2Fa.pdf"]) {
    const res = await page.request.post(`/api/expedientes/22/anexos?nombre=${nombre}`, {
      headers: { "content-type": "application/octet-stream" },
      data: Buffer.from("x"),
    });
    expect(res.status(), nombre).toBe(400);
  }
  expect(ficheros(22)).toEqual(["Plano.pdf"]);
});

test(`${titulo("U53")} [EXP-232/abrir-un-documento]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 23, "anexos");
  const enlace = page.getByRole("link", { name: "Informe año ñandú.pdf" });
  await expect(enlace).toBeVisible();
  await foto(page, "U53", "lista-con-tildes");
  const [descarga] = await Promise.all([page.waitForEvent("download"), enlace.click()]);
  expect(descarga.suggestedFilename()).toBe("Informe año ñandú.pdf");
  const ruta = await descarga.path();
  expect(readFileSync(ruta, "utf8")).toBe("Informe con tildes (contenido sintético)");
  const href = (await enlace.getAttribute("href")) ?? "";
  const res = await page.request.get(href);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toBe(
    "attachment; filename=\"Informe a_o _and_.pdf\"; filename*=UTF-8''Informe%20a%C3%B1o%20%C3%B1and%C3%BA.pdf",
  );
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  await foto(page, "U53", "tras-abrir");
});

test(`${titulo("U54")} [EXP-117/eliminar-un-documento]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 24, "anexos");
  await expect(filas(page)).toHaveCount(2);
  await fila(page, "para-eliminar.txt")
    .getByRole("button", { name: /^Eliminar/ })
    .click();
  await expect(dialogo(page).getByRole("heading")).toHaveText(
    "¿Desea realmente eliminar el anexo seleccionado?",
  );
  await expect(dialogo(page)).toContainText("Se eliminará «para-eliminar.txt» de este expediente.");
  await foto(page, "U54", "confirmar-eliminar");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(filas(page)).toHaveCount(2);
  expect(ficheros(24)).toEqual(["conservar.pdf", "para-eliminar.txt"]);
  await foto(page, "U54", "tras-cancelar");
  await fila(page, "para-eliminar.txt")
    .getByRole("button", { name: /^Eliminar/ })
    .click();
  await dialogo(page).getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.getByText("Documento eliminado.")).toBeVisible();
  await expect(filas(page)).toHaveCount(1);
  expect(await nombres(page)).toEqual(["conservar.pdf"]);
  expect(ficheros(24)).toEqual(["conservar.pdf"]);
  await foto(page, "U54", "anexo-eliminado");
});

test(`${titulo("U55")} [EXP-116/consultar-la-lista-de-documentos]`, async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await abrirFicha(page, 25, "anexos");
  const enlace = page.getByRole("link", { name: "heredado.dwx" });
  await expect(enlace).toBeVisible();
  await expect(page.getByText("Añadir anexo", { exact: true })).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Eliminar/ })).toHaveCount(0);
  await foto(page, "U55", "solo-lectura-con-enlace");
  const [descarga] = await Promise.all([page.waitForEvent("download"), enlace.click()]);
  expect(descarga.suggestedFilename()).toBe("heredado.dwx");
  expect(readFileSync(await descarga.path(), "utf8")).toBe(
    "Anexo heredado con otra extensión (contenido sintético)",
  );
  // Por otra vía, el servidor lo rechaza.
  const href = (await enlace.getAttribute("href")) ?? "";
  const alta = await page.request.post("/api/expedientes/25/anexos?nombre=nuevo.pdf", {
    headers: { "content-type": "application/octet-stream" },
    data: Buffer.from("x"),
  });
  expect(alta.status()).toBe(403);
  expect(await alta.text()).toContain("Solo las personas tramitadoras pueden añadir anexos");
  const baja = await page.request.delete(href);
  expect(baja.status()).toBe(403);
  expect(await baja.text()).toContain("Operacion no autorizada");
  await page.reload();
  await expect(filas(page)).toHaveCount(1);
  expect(ficheros(25)).toEqual(["heredado.dwx"]);
  await foto(page, "U55", "tras-intentos");
});

test(`${titulo("U56")} [EXP-088/abrir-la-carpeta-de-sharepoint] [EXP-214/guardar-el-enlace-de-sharepoint]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 26);
  const antes = (await valorCampo(page, "Acceso a SharePoint").innerText()).trim();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const campo = page.getByLabel("Acceso a SharePoint", { exact: true });
  await campo.fill("texto libre que no es un enlace");
  await foto(page, "U56", "valor-no-valido");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(alerta(page)).toContainText(
    "El acceso a SharePoint debe ser un enlace http o https válido.",
  );
  await foto(page, "U56", "rechazado");
  await campo.fill("https://sharepoint.ejemplo.invalid/uat/expediente-26");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  const enlace = valorCampo(page, "Acceso a SharePoint").getByRole("link");
  await expect(enlace).toHaveAttribute(
    "href",
    "https://sharepoint.ejemplo.invalid/uat/expediente-26",
  );
  await expect(enlace).toHaveAttribute("target", "_blank");
  expect(antes).not.toBe("https://sharepoint.ejemplo.invalid/uat/expediente-26");
  await foto(page, "U56", "enlace-valido");
  await page.reload();
  await expect(valorCampo(page, "Acceso a SharePoint").getByRole("link")).toHaveAttribute(
    "href",
    "https://sharepoint.ejemplo.invalid/uat/expediente-26",
  );
  await foto(page, "U56", "tras-recargar");
});

test(titulo("D17"), async ({ page }) => {
  test.setTimeout(600_000);
  const reg = new Registro("D17");
  const filasAnexos =
    "SELECT iddocumento, idexpediente, nombredocumento FROM expedientes_legacy.tbexpedientesanexos WHERE idexpediente = 27 ORDER BY iddocumento;";
  const ultimo =
    "SELECT idexpediente, idusuariocambio FROM expedientes_legacy.tbultimocambio WHERE idexpediente = 27;";
  await iniciarSesion(page, "tramitadora");
  const nombre = "Informe año ñandú.pdf";

  reg.nota("Paso 1: añadir por la API (fila en la transacción y después el fichero)");
  expect(psql(reg, filasAnexos).filas).toEqual([]);
  const alta = await page.request.post(
    `/api/expedientes/27/anexos?nombre=${encodeURIComponent(nombre)}`,
    { headers: { "content-type": "application/octet-stream" }, data: Buffer.from("D17 sintético") },
  );
  reg.literal(`POST /api/expedientes/27/anexos?nombre=… → ${alta.status()}`, await alta.text());
  expect(alta.status()).toBe(201);
  const id = (await alta.json()).id as number;
  reg.literal(`ls ANEXOS/00027/`, ficheros(27).join("\n"));
  expect(psql(reg, filasAnexos).filas).toEqual([[String(id), "27", nombre]]);
  expect(ficheros(27)).toEqual([nombre]);
  reg.nota("Paso 2: añadir NO registra el último cambio (paridad con el Access)");
  expect(psql(reg, ultimo).filas).toEqual([]);

  reg.nota("Paso 3: abrir devuelve los mismos bytes como adjunto");
  const abierto = await page.request.get(`/api/expedientes/27/anexos/${id}`);
  reg.literal(
    `GET /api/expedientes/27/anexos/${id} → ${abierto.status()}`,
    `content-disposition: ${abierto.headers()["content-disposition"]}\n${await abierto.text()}`,
  );
  expect(abierto.status()).toBe(200);
  expect(await abierto.text()).toBe("D17 sintético");

  reg.nota("Paso 4: eliminar borra la fila y el fichero y registra el último cambio");
  const baja = await page.request.delete(`/api/expedientes/27/anexos/${id}`);
  reg.literal(`DELETE /api/expedientes/27/anexos/${id} → ${baja.status()}`, await baja.text());
  expect(baja.status()).toBe(200);
  expect(psql(reg, filasAnexos).filas).toEqual([]);
  reg.literal(`ls ANEXOS/00027/`, ficheros(27).join("\n") || "(vacía)");
  expect(ficheros(27)).toEqual([]);
  expect(psql(reg, ultimo).filas.map((f) => f[0])).toEqual(["27"]);

  reg.nota("Paso 5: un nombre repetido (también por mayúsculas) no deja ni fila ni fichero de más");
  const uno = await page.request.post("/api/expedientes/27/anexos?nombre=Doble.pdf", {
    headers: { "content-type": "application/octet-stream" },
    data: Buffer.from("uno"),
  });
  expect(uno.status()).toBe(201);
  const otro = await page.request.post("/api/expedientes/27/anexos?nombre=DOBLE.PDF", {
    headers: { "content-type": "application/octet-stream" },
    data: Buffer.from("dos"),
  });
  reg.literal(`POST …?nombre=DOBLE.PDF → ${otro.status()}`, await otro.text());
  expect(otro.status()).toBe(409);
  expect(psql(reg, filasAnexos).filas.map((f) => f[2])).toEqual(["Doble.pdf"]);
  expect(ficheros(27)).toEqual(["Doble.pdf"]);
  const limpia = await page.request.delete(
    `/api/expedientes/27/anexos/${(await uno.json()).id as number}`,
  );
  expect(limpia.status()).toBe(200);

  reg.nota("Paso 6: si falla el INSERT o el guardado del fichero no queda ni fila ni fichero");
  const resumen = vitest(
    reg,
    "tests/anexos.test.ts",
    "tests/almacen-anexos-fs.test.ts",
    "-t",
    "si el INSERT falla|si no se puede guardar el fichero|si la subida se corta|si el fichero no se puede borrar tras confirmar",
  );
  expect(resumen).toMatch(/^\d+ passed/);
  expect(resumen).not.toMatch(/failed/);
});
