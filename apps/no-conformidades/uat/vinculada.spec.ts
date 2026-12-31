import { expect, type Page } from "@playwright/test";
import { TITULOS_ESTADO } from "../src/shared/estado.js";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import {
  abrirFicha,
  estado,
  fichero,
  grabar,
  hecho,
  nuevaAccion,
  nuevaNc,
  nuevaTarea,
  panel,
  pedir,
  pestana,
} from "./edicion.js";
import {
  boton,
  buscar,
  campo,
  dialogo,
  elegido,
  recorrerHastaGrabar,
  resumen,
  sinDesplazamiento,
} from "./formulario.js";

// Las no conformidades son las de la semilla. El código de cada alta se lee de la respuesta.
const test = conBasePropia();
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const cabecera = (p: Page, original: string) =>
  p.getByRole("heading", {
    level: 1,
    name: `Alta de no conformidad vinculada a ${original}`,
    exact: true,
  });
const copiado = (p: Page, original: string) =>
  p.getByRole("region", { name: `Lo que se copia de ${original}` });

/** El día `n` respecto a hoy, AAAA-MM-DD: la semilla cuenta así las fechas. */
const dia = (n: number) => {
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
  return new Date(Date.parse(`${hoy}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
};

test(titulo("VI01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await p.getByRole("link", { name: "NC0004", exact: true }).click();
  await p.getByRole("link", { name: "Alta NC vinculada" }).click();
  await expect(cabecera(p, "NC0004")).toBeVisible();
  await expect(campo(p, "Descripción")).toHaveValue("Descripción de prueba de la NC 4.");
  await expect(campo(p, "Fecha de apertura")).toHaveValue(dia(0));
  await expect(elegido(p)).toContainText("Persona Prueba03");
  await expect(elegido(p)).toContainText("Persona Prueba01");
  await expect(copiado(p, "NC0004")).toContainText("2 acciones y 4 tareas");
  await expect(copiado(p, "NC0004")).toContainText("Causa de prueba.");
  await expect(copiado(p, "NC0004")).toContainText("Sin vehículo");
  await buscar(p, "dos");
  await expect(elegido(p)).toContainText("PRUEBA DOS (EXP-PRUEBA-02)");
  await expect(elegido(p)).toContainText("Persona Prueba04");
  await expect(elegido(p)).toContainText("Persona Prueba02");
  await campo(p, "Descripción").fill("Vinculada de la UAT.");
  await campo(p, "Detectado por").selectOption("Proveedor");
  await captura(p.locator("main"), "VI01", "-a-formulario");

  const [respuesta] = await Promise.all([
    p.waitForResponse((r) => r.request().method() === "POST"),
    boton(p, "Grabar").click(),
  ]);
  expect(respuesta.status()).toBe(201);
  const { id, codigo } = await respuesta.json();
  await expect(p).toHaveURL(/\/nc\/proyecto\?estado=todos$/);
  const aviso = p.getByRole("status").filter({ hasText: "Registro correcto" });
  await expect(aviso).toContainText(
    `Registro correcto de la NC de Proyecto ${codigo} asociada con la NC NC0004`,
  );
  await expect(aviso).toBeFocused();
  await expect(p.getByRole("link", { name: codigo, exact: true })).toBeVisible();
  await captura(p, "VI01", "-b-lista");
  await aviso.getByRole("link", { name: `Abrir ${codigo}` }).click();
  await expect(p).toHaveURL(new RegExp(`/nc/proyecto/${id}$`));
  await expect(p.getByRole("heading", { level: 1, name: codigo })).toBeVisible();
  await expect(p.locator("main")).toContainText("Vinculada a NC0004");
  await expect(p.getByRole("tab", { name: "Acciones y tareas (2)" })).toBeVisible();
  await captura(p, "VI01", "-c-ficha");
});

test(titulo("VI02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/5/vinculada`);
  await expect(cabecera(p, "NC0005")).toBeVisible();
  let enviadas = 0;
  p.on("request", (r) => {
    if (r.method() === "POST") enviadas++;
  });
  const apertura = campo(p, "Fecha de apertura");
  await apertura.fill(dia(-41));
  await boton(p, "Grabar").click();
  const mensaje = `No puede ser anterior a la de la original, ${dia(-40).split("-").reverse().join("/")}`;
  await expect(resumen(p)).toContainText(mensaje);
  await expect(apertura).toHaveAttribute("aria-invalid", "true");
  await expect(apertura).toHaveAccessibleDescription(new RegExp(mensaje));
  expect(enviadas).toBe(0);
  await captura(p, "VI02", "-a-anterior");
  await boton(p, "Cancelar").click();
  await expect(dialogo(p)).toHaveAccessibleName("Hay cambios sin grabar");
  await dialogo(p).getByRole("button", { name: "Seguir aquí" }).click();
  await apertura.fill(dia(-40));
  await expect(resumen(p)).toHaveCount(0);
  await boton(p, "Grabar").click();
  await expect(p.getByText(/asociada con la NC NC0005$/)).toBeVisible();
  expect(enviadas).toBe(1);
  await captura(p, "VI02", "-b-el-mismo-dia");
});

test(titulo("VI05"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/4`);
  await p.getByRole("link", { name: "Alta NC vinculada" }).click();
  await expect(campo(p, "Descripción")).toHaveValue("Descripción de prueba de la NC 4.");
  let enviadas = 0;
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route("**/api/nc-proyecto/4/vinculada", async (r) => {
    if (r.request().method() === "POST") {
      enviadas++;
      await espera;
    }
    await r.continue();
  });
  // Sin tocar nada: llega rellena y se puede grabar así.
  await boton(p, "Grabar").click();
  await expect(boton(p, "Grabando…")).toBeDisabled();
  await expect(boton(p, "Cancelar")).toBeDisabled();
  const menu = p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
  await menu.getByRole("link", { name: "Seguimiento" }).first().click();
  await p.goBack();
  await expect(cabecera(p, "NC0004")).toBeVisible();
  await expect(dialogo(p)).toHaveCount(0);
  seguir();
  await expect(p.getByText(/^Registro correcto de la NC de Proyecto NC\d{4}/)).toBeVisible();
  expect(enviadas).toBe(1);
});

test(titulo("VI03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/15`);
  await p.getByRole("link", { name: "Alta NC vinculada" }).click();
  await expect(p.locator("main form .note.amb")).toHaveText("La original, NC0015, está borrada.");
  await captura(p, "VI03", "-a-aviso");
  await p.setViewportSize({ width: 390, height: 844 });
  await sinDesplazamiento(p, 390);
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "VI03", "-b-aviso-390-oscuro");
  await grabar(p);
  await p.getByRole("link", { name: /^Abrir NC/ }).click();
  await expect(p.locator("main")).toContainText("Vinculada a NC0015, que está borrada.");
  await expect(estado(p)).not.toHaveText("Borrada");
  await expect(p.getByRole("link", { name: "Editar", exact: true })).toBeVisible();
  await captura(p, "VI03", "-c-ficha-390-oscuro");

  // La borran con el formulario ya abierto: se pregunta antes de grabar.
  const { id, codigo } = await nuevaNc(p, url);
  await p.goto(`${url}/nc/proyecto/${id}/vinculada`);
  await campo(p, "Descripción").fill("No se pierde.");
  await pedir(p, "POST", `/${id}/borrado`, { motivo: "Por error." });
  await boton(p, "Grabar").click();
  await expect(dialogo(p)).toContainText(`La original, ${codigo}, está borrada.`);
  await captura(p, "VI03", "-d-pregunta-390-oscuro");
  await boton(p, "No seguir").click();
  await expect(p.getByRole("alert")).toContainText("No se ha guardado ningún cambio.");
  await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
  await boton(p, "Grabar").click();
  await boton(p, "Seguir").click();
  await expect(hecho(p)).toHaveText(/^Registro correcto/);
});

test(titulo("VI04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const [ancho, alto] of [
    [390, 844],
    [768, 1024],
    [1366, 768],
  ] as const) {
    await p.setViewportSize({ width: ancho, height: alto });
    await p.goto(`${url}/nc/proyecto/4/vinculada`);
    await expect(cabecera(p, "NC0004")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await campo(p, "Detectado por").selectOption("");
    await boton(p, "Grabar").click();
    await expect(resumen(p)).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await recorrerHastaGrabar(p);
    await captura(p, "VI04", `-${ancho}`);
  }
});

test(titulo("VI06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id, codigo } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  const tarea = await nuevaTarea(p, id, accion.id, "Imprimir");
  const vinculada = await pedir<{ id: number; codigo: string }>(p, "POST", `/${id}/vinculada`, {
    ...{ idExpediente: 2, descripcion: "Vinculada de la UAT." },
    ...{ fechaApertura: dia(0), detectadoPor: "Cliente" },
  });
  // Lo de después: un documento en la tarea de la original y otra acción, sin tareas.
  const subido = await p.evaluate(async (ruta) => {
    const datos = new FormData();
    datos.set("titulo", "Acta");
    datos.set("fichero", new File(["Un acta inventada"], "acta.pdf"));
    return (await fetch(ruta, { method: "POST", body: datos })).status;
  }, `/nc/api/nc-proyecto/${id}/tareas/${tarea.id}/documentos`);
  expect(subido).toBe(201);
  const fila = p.getByRole("row").filter({ has: p.getByRole("link", { name: vinculada.codigo }) });
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await expect(fila).toContainText("En ejecución");
  await p.getByRole("link", { name: codigo, exact: true }).click();
  await pestana(p, "Acciones y tareas").click();
  await boton(p, "Añadir acción").click();
  await campo(p, "Acción correctiva").fill("Acción posterior");
  await grabar(p);
  await expect(hecho(p)).toHaveText(/Acción/);
  await p.getByRole("link", { name: "Volver a los resultados" }).click();
  await expect(fila).toContainText(TITULOS_ESTADO.ACSSINTAREAS);
  await captura(p, "VI06", "-a-lista");

  await fila.getByRole("link", { name: vinculada.codigo }).click();
  await expect(estado(p)).toHaveText(TITULOS_ESTADO.ACSSINTAREAS);
  await pestana(p, "Acciones y tareas").click();
  await expect(panel(p)).toContainText(`Está vinculada a ${codigo}: las acciones y tareas son las`);
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  await expect(panel(p).getByRole("button", { name: /^(Editar|Eliminar)/ })).toHaveCount(0);
  await expect(panel(p).getByRole("button", { name: /^Añadir/ })).toHaveCount(1);
  await panel(p)
    .getByRole("row", { name: /Imprimir/ })
    .getByRole("button", { name: /^Notas/ })
    .click();
  const descarga = p.waitForEvent("download");
  await panel(p)
    .getByRole("button", { name: /^Acta / })
    .click();
  expect((await descarga).suggestedFilename()).toMatch(/\.pdf$/);
  await captura(p, "VI06", "-b-acciones");

  // Desde ella se añade un documento a la tarea de la original, y se guarda allí.
  const anadir = boton(p, "Añadir un documento a la tarea 1.1");
  await anadir.click();
  await expect(dialogo(p)).toContainText(`Se guarda en la tarea 1.1 de ${codigo}, que es`);
  await p.setViewportSize({ width: 390, height: 844 });
  await sinDesplazamiento(p, 390);
  await p.emulateMedia({ colorScheme: "dark" });
  await campo(p, "Fichero").setInputFiles(fichero("Plano.pdf"));
  await captura(p, "VI06", "-e-anadir-390-oscuro");
  await grabar(p);
  await expect(hecho(p)).toHaveText(`Documento añadido a la tarea 1.1 de ${codigo}.`);
  await captura(p, "VI06", "-f-anadido-390-oscuro");
  await p.emulateMedia({ colorScheme: "light" });
  await expect(panel(p).getByText("Alta de Documento de AR de Proyecto")).toHaveCount(2);
  await pedir(p, "POST", `/${id}/borrado`, { motivo: "Por error." });
  await abrirFicha(p, url, vinculada.id, "Acciones y tareas");
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  await expect(anadir).toHaveCount(0);
  // Se dice, y sigue el estado que tendría sin borrar, también en la lista.
  await expect(p.locator("main .note.amb")).toContainText(
    `Vinculada a ${codigo}, que está borrada.`,
  );
  await expect(p.locator("main .note.amb").getByRole("link", { name: codigo })).toBeVisible();
  await expect(estado(p)).toHaveText(TITULOS_ESTADO.ACSSINTAREAS);
  await captura(p, "VI06", "-g-original-borrada");
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await expect(fila).toContainText(TITULOS_ESTADO.ACSSINTAREAS);
  await captura(p, "VI06", "-h-lista-original-borrada");

  await pedir(p, "POST", `/${vinculada.id}/borrado`, { motivo: "Por error." });
  await abrirFicha(p, url, vinculada.id);
  await expect(estado(p)).toHaveText("Borrada");
  await expect(p.locator("main .note.amb")).not.toContainText("cuyo estado es");
  await captura(p, "VI06", "-c-borrada");
});
