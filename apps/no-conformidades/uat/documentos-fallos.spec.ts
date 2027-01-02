import { expect } from "@playwright/test";
import { captura, testDeFicha as test, titulo } from "./ayudas.js";
import {
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  fichero,
  hecho,
  nuevaNc,
  pestana,
  retener,
} from "./edicion.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

test(titulo("DO04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Documentos");
  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("Foto de equipos.jpg", "Una foto inventada"));
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route(`**/${id}/documentos`, async (r) => {
    await espera;
    await r.continue();
  });
  await boton(p, "Grabar").click();
  await expect(boton(p, "Subiendo el fichero…")).toBeDisabled();
  await captura(p, "DO04");
  seguir();
  await expect(hecho(p)).toHaveText("Documento añadido.");
});

test(titulo("NT03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Notas");
  await campo(p, "Nota").fill("Avisar al cliente.");
  const seguir = await retener(p, "**/nota");
  await boton(p, "Grabar").click();
  await pestana(p, "Documentos").click();
  await expect(p.getByText("Hay cambios sin grabar")).toHaveCount(0);
  await expect(campo(p, "Nota")).toHaveValue("Avisar al cliente.");
  seguir();
  await expect(hecho(p)).toHaveText("Nota guardada.");
  await captura(p, "NT03");
});
