import { expect } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import { abrirFicha, boton, CALIDAD, campo, dialogo, hecho, nuevaNc } from "./edicion.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

const test = conBasePropia();
const ENVIAR = "Enviar por correo";
const COLA = `SELECT aplicacion, originador, destinatarios, destinatariosconcopia, asunto, cuerpo, fechaenvio
  FROM correos_legacy.tbcorreosenviados ORDER BY idcorreo`;

test(titulo("CO09"), async ({ page: p, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const antes = (await enLaBase(COLA)).length;
  await abrirFicha(p, url, id);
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
  await captura(p, "CO09");
  await boton(p, "Enviar correo").click();
  await expect(hecho(p)).toHaveText("Correo ordenado para su envío.");
  expect(await enLaBase(COLA)).toHaveLength(antes + 1);
  await enviarSinRespuesta();
  await campo(p, "Para").fill("prueba02@ejemplo.invalid");
  await boton(p, "Enviar correo").click();
  await expect(dialogo(p)).toHaveCount(0);
  const conElCorregido = await enLaBase(COLA);
  expect(conElCorregido).toHaveLength(antes + 3);
  expect(conElCorregido.at(-1)).toMatchObject({ destinatarios: "prueba02@ejemplo.invalid" });
});
