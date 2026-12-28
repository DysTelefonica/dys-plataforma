import { expect } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import { abrirFicha, boton, CALIDAD, campo, dialogo, hecho, sinDesplazamiento } from "./edicion.js";

// Sin decir a quién van los correos, como en la máquina de pruebas.
const test = conBasePropia({
  CORREO_DESTINATARIOS: "",
  CORREO_COPIA_OCULTA: "uat@ejemplo.invalid",
});

test(titulo("CO07"), async ({ page: p, abrirConBase, enLaBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await abrirFicha(p, url, 4);
  await boton(p, "Enviar por correo").click();
  const [persona] = await enLaBase(
    "SELECT correousuario AS correo FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = 3",
  );
  await expect(dialogo(p)).toContainText(
    `EN PRUEBAS: el correo no se enviará a estos destinatarios; se enviará a ${persona?.correo}.`,
  );
  await captura(p, "CO07", "-a-aviso");
  await p.setViewportSize({ width: 390, height: 844 });
  await sinDesplazamiento(p, 390);
  await captura(p, "CO07", "-b-390");
  await campo(p, "Con copia").fill("prueba02@ejemplo.invalid");
  await boton(p, "Enviar correo").click();
  await expect(hecho(p)).toHaveText("Correo ordenado para su envío.");
  const [fila] = await enLaBase(
    "SELECT * FROM correos_legacy.tbcorreosenviados ORDER BY idcorreo DESC LIMIT 1",
  );
  expect(fila).toMatchObject({
    destinatarios: persona?.correo,
    destinatariosconcopia: null,
    destinatariosconcopiaoculta: null,
    cuerpo: expect.stringContaining("AVISO DE PERIODO DE PRUEBAS"),
  });
});
