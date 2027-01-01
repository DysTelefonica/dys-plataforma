import { expect, type Page } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import {
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  dia,
  dialogo,
  hecho,
  nuevaAccion,
  nuevaNc,
  pestana,
  retener,
  sinDesplazamiento,
  TECNICO,
} from "./edicion.js";
import { abrirNc, nuevaAuditoria } from "./escribir-auditorias.js";
import { buscar, elegido } from "./formulario.js";

const test = conBasePropia();
const ENVIAR = "Enviar por correo";
const COLA = `SELECT aplicacion, originador, destinatarios, destinatariosconcopia, asunto, cuerpo, fechaenvio
  FROM correos_legacy.tbcorreosenviados ORDER BY idcorreo`;
const lista = (p: Page) =>
  p.getByRole("navigation").getByRole("link", { name: "Buscar no conformidad" });

/** Un alta por la pantalla, que es la que avisa. Devuelve su dirección. */
async function darDeAlta(p: Page, url: string, descripcion: string): Promise<number> {
  await p.goto(`${url}/nc/nueva`);
  await buscar(p, "uno");
  await expect(elegido(p)).toContainText("PRUEBA UNO");
  await campo(p, "Descripción").fill(descripcion);
  await campo(p, "Causa raíz y análisis").fill("Causa de la UAT.");
  await campo(p, "Tipología").selectOption("Tipo de prueba 2");
  await campo(p, "Detectado por").selectOption("Cliente");
  await campo(p, "Entidad responsable").selectOption("Cliente");
  await campo(p, "No").check();
  await campo(p, "Motivo de que no lo requiera").fill("No se repite.");
  await boton(p, "Grabar").click();
  await expect(p.getByText(/^Registro correcto de la NC de Proyecto NC\d{4}$/)).toBeVisible();
  return Number(new URL(p.url()).pathname.split("/").at(-1));
}

test(titulo("CO01"), async ({ page: p, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id, codigo } = await nuevaNc(p, url);
  await nuevaAccion(p, id, "Corregir");
  const antes = (await enLaBase(COLA)).length;
  await abrirFicha(p, url, id);
  await boton(p, ENVIAR).click();
  await expect(campo(p, "Para")).toBeFocused();
  await expect(campo(p, "Para")).toHaveValue(/@/);
  await expect(campo(p, "Con copia")).toHaveValue("");
  await expect(campo(p, "Asunto")).toHaveValue(`Informe de NC de proyecto ${codigo}`);
  await captura(p, "CO01", "-a-ventana");

  await campo(p, "Para").fill("nadie");
  await campo(p, "Asunto").fill("");
  await boton(p, "Enviar correo").click();
  await expect(campo(p, "Para")).toHaveAccessibleDescription(
    /Escriba direcciones de correo válidas/,
  );
  await expect(campo(p, "Asunto")).toHaveAccessibleDescription("El asunto está vacío");
  await captura(p, "CO01", "-b-lo-que-falta");
  await campo(p, "Para").fill("");
  await campo(p, "Asunto").fill("Para su revisión");
  await boton(p, "Enviar correo").click();
  await expect(campo(p, "Para")).toHaveAccessibleDescription(/No hay destinatarios/);
  expect(await enLaBase(COLA)).toHaveLength(antes);

  await campo(p, "Para").fill("prueba01@ejemplo.invalid; prueba02@ejemplo.invalid");
  await campo(p, "Con copia").fill("prueba03@ejemplo.invalid");
  await boton(p, "Enviar correo").click();
  await expect(hecho(p)).toHaveText("Correo ordenado para su envío.");
  await captura(p, "CO01", "-c-enviado");
  const cola = await enLaBase(COLA);
  expect(cola).toHaveLength(antes + 1);
  expect(cola.at(-1)).toMatchObject({
    aplicacion: "NoConformidades",
    originador: "prueba03",
    destinatarios: "prueba01@ejemplo.invalid;prueba02@ejemplo.invalid",
    destinatariosconcopia: "prueba03@ejemplo.invalid",
    asunto: "Para su revisión",
    fechaenvio: null,
  });
  // Si no llega la respuesta, se dice, y repetirlo no lo envía dos veces; corregido, sí sale.
  const enviarSinRespuesta = async () => {
    await boton(p, ENVIAR).click();
    await p.route("**/correo", async (r) => {
      if (r.request().method() === "POST") await r.fetch();
      await (r.request().method() === "POST" ? r.abort() : r.continue());
    });
    await boton(p, "Enviar correo").click();
    await expect(dialogo(p).getByRole("alert")).toContainText("No ha llegado la respuesta");
    await p.unroute("**/correo");
  };
  await enviarSinRespuesta();
  await boton(p, "Enviar correo").click();
  await expect(hecho(p)).toHaveText("Correo ordenado para su envío.");
  expect(await enLaBase(COLA)).toHaveLength(antes + 2);
  await enviarSinRespuesta();
  await campo(p, "Para").fill("prueba02@ejemplo.invalid");
  await boton(p, "Enviar correo").click();
  await expect(dialogo(p)).toHaveCount(0);
  const conElCorregido = await enLaBase(COLA);
  expect(conElCorregido).toHaveLength(antes + 4);
  expect(conElCorregido.at(-1)).toMatchObject({ destinatarios: "prueba02@ejemplo.invalid" });

  // El mensaje, como lo verá quien lo reciba.
  const cuerpo = String(cola.at(-1)?.cuerpo);
  await p.setContent(cuerpo);
  await expect(p.getByRole("heading", { name: codigo })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Acción 1: Corregir" })).toBeVisible();
  await captura(p, "CO01", "-d-mensaje");
});

test(titulo("CO02"), async ({ page: p, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const sinAcciones = await darDeAlta(p, url, "Sin acciones.");
  // Sus pestañas y su formulario siguen siendo ella: todavía no se avisa.
  await pestana(p, "Notas").click();
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(p).toHaveURL(new RegExp(`/proyecto/${sinAcciones}/editar$`));
  const antes = (await enLaBase(COLA)).length;
  await lista(p).click();
  await expect(dialogo(p)).toContainText(
    "No se va a mandar el correo a Calidad al no haber acciones registradas.",
  );
  await captura(p, "CO02", "-a-sin-acciones");
  await boton(p, "Entendido").click();
  await expect(dialogo(p)).toHaveCount(0);
  expect(await enLaBase(COLA)).toHaveLength(antes);
  // Ni al volver a ella y salir otra vez.
  await p.goBack();
  await expect(p).toHaveURL(new RegExp(`/proyecto/${sinAcciones}`));
  await lista(p).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText("No conformidades de proyecto");
  await expect(dialogo(p)).toHaveCount(0);
});

test(titulo("CO03"), async ({ page: p, context, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const enCola = async () => (await enLaBase(COLA)).length;
  const conAccion = await darDeAlta(p, url, "Con una acción.");
  await nuevaAccion(p, conAccion, "Corregir");
  const antes = await enCola();
  await Promise.all([p.waitForResponse("**/aviso-alta"), lista(p).click()]);
  await expect.poll(enCola).toBe(antes + 1);
  await expect(dialogo(p)).toHaveCount(0);
  const aviso = (await enLaBase(COLA)).at(-1);
  expect(aviso).toMatchObject({ aplicacion: "NoConformidades", originador: "prueba03" });
  expect(aviso?.asunto).toMatch(/^Alta de No Conformidad de proyecto NC\d{4}\(No Conformidades\)$/);
  expect(aviso?.cuerpo).toContain("en nombre de: Persona Prueba03");

  // Cerrar la página también es salir.
  const otra = await darDeAlta(p, url, "Se cierra la página.");
  await nuevaAccion(p, otra, "Corregir");
  await p.goto("about:blank");
  await expect.poll(enCola).toBe(antes + 2);

  // Una que ya existía no avisa al salir.
  await abrirFicha(p, url, 4);
  await lista(p).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText("No conformidades de proyecto");
  expect(await enCola()).toBe(antes + 2);

  // Sin conexión el aviso no se envía: se dice que la no conformidad sí está grabada, y al volver la conexión no se
  // envía solo.
  await darDeAlta(p, url, "Se sale sin conexión.");
  await context.setOffline(true);
  await lista(p).click();
  await expect(dialogo(p)).toContainText(
    "La no conformidad está grabada. No hay conexión y el aviso a Calidad no se ha enviado.",
  );
  expect(await enCola()).toBe(antes + 2);
  await context.setOffline(false);
  await p.waitForTimeout(2_000);
  expect(await enCola()).toBe(antes + 2);
});

test(titulo("CO04"), async ({ page: p, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2013);
  await p.goto(`${url}/nc/nueva-nc-auditoria?auditoria=${auditoria}`);
  await campo(p, "Tipo").selectOption("OB");
  await campo(p, "Descripción").fill("No requiere acciones.");
  await campo(p, "Causa raíz y análisis").fill("Causa de la UAT.");
  await campo(p, "Punto de la norma").selectOption("Punto de prueba 1");
  await campo(p, "Responsable de la implantación").selectOption("Persona Prueba03");
  await campo(p, "Fecha de apertura").fill(dia());
  const si = (pregunta: RegExp, valor: string) =>
    p.getByRole("radiogroup", { name: pregunta }).getByLabel(valor, { exact: true }).check();
  await si(/Requiere acciones correctivas/, "No");
  await campo(p, "Motivo de que no requiera acciones correctivas").fill("Resuelta en el momento.");
  await campo(p, "Motivo de que no lo requiera").fill("No hace falta.");
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toContainText("Creada:");
  const antes = (await enLaBase(COLA)).length;
  await lista(p).click();
  await expect.poll(async () => (await enLaBase(COLA)).length).toBe(antes + 1);
  await expect(dialogo(p)).toHaveCount(0);
  expect((await enLaBase(COLA)).at(-1)?.asunto).toBe(
    "Alta de Observación de auditoría 2013_Interna 01(No Conformidades)",
  );

  // A mano, no se propone a nadie.
  await abrirNc(p, url, 1);
  await boton(p, ENVIAR).click();
  await expect(campo(p, "Para")).toHaveValue("");
  await captura(p, "CO04", "-de-auditoria");
});

test(titulo("CO05"), async ({ page: p, abrirConBase }) => {
  const deTecnico = await abrirConBase(TECNICO);
  await p.goto(`${deTecnico.url}/nc/proyecto/4`);
  await expect(p.getByRole("heading", { level: 1, name: "NC0004" })).toBeVisible();
  await expect(boton(p, ENVIAR)).toHaveCount(0);

  const { url } = await abrirConBase(CALIDAD);
  await p.setViewportSize({ width: 390, height: 844 });
  await abrirFicha(p, url, 4);
  await boton(p, ENVIAR).click();
  await expect(campo(p, "Para")).toHaveValue(/@/);
  await sinDesplazamiento(p, 390);
  await captura(p, "CO05", "-390");
  // Mientras se envía no se sale.
  const seguir = await retener(p, "**/correo");
  await boton(p, "Enviar correo").click();
  await expect(boton(p, "Enviando…")).toBeDisabled();
  await expect(dialogo(p).getByRole("button", { name: "Cancelar" })).toBeDisabled();
  seguir();
  await expect(hecho(p)).toHaveText("Correo ordenado para su envío.");
});

test(titulo("CO06"), async ({ page: p, context, abrirConBase }) => {
  /** La que se abre en otra pestaña. */
  const verPagina = async () => {
    const [otra] = await Promise.all([
      context.waitForEvent("page"),
      p.getByRole("link", { name: "Ver como página" }).click(),
    ]);
    await expect(otra.locator("body")).toContainText("Notificación de No Conformidades");
    return otra;
  };
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/nc-auditoria/1`);
  const deAuditoria = await verPagina();
  await expect(deAuditoria).toHaveTitle("NC Auditoría 01");
  await expect(deAuditoria.locator("body")).toContainText("Tarea de prueba 2");
  await deAuditoria.close();

  const tecnico = await abrirConBase(TECNICO);
  await p.goto(`${tecnico.url}/nc/proyecto/4`);
  const deProyecto = await verPagina();
  await expect(deProyecto).toHaveTitle("NC NC0004");
  await expect(deProyecto.locator("body")).toContainText("Acción 1");
  await captura(deProyecto, "CO06", "-de-proyecto");
  const respuesta = await deProyecto.goto(`${tecnico.url}/nc/api/nc-auditoria/1/pagina`);
  expect(respuesta?.status()).toBe(403);
  await captura(p, "CO06", "-boton");
});
