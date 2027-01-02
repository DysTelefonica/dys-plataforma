import { expect, type Page } from "@playwright/test";
import { conBasePropia, titulo } from "./ayudas.js";
import { boton, campo, dialogo } from "./formulario.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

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
