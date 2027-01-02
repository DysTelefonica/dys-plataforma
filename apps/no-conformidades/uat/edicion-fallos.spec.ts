import { expect, type Page } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import { boton, campo, dialogo } from "./formulario.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// Las no conformidades son las de la semilla; cada caso cambia las suyas.
const test = conBasePropia();
const de = (sub: string, permiso = "EsUsuarioCalidad") => ({
  permisos: { [permiso]: true },
  cambios: { sub, nombre: `Persona Prueba0${sub}` },
});
const CALIDAD = de("3");
const formulario = (p: Page) => p.getByRole("form", { name: /^Datos generales de / });
const registro = (p: Page, nc: string) =>
  p.getByText(`Registro correcto de la NC de Proyecto ${nc}`, { exact: true });
async function abrir(p: Page, url: string, id: number) {
  await p.goto(`${url}/nc/proyecto/${id}/editar`);
  await expect(formulario(p)).toBeVisible();
}
async function guardada(p: Page, id: number, nc: string) {
  await expect(p).toHaveURL(new RegExp(`/nc/proyecto/${id}$`));
  await expect(p.getByRole("status").filter({ has: registro(p, nc) })).toBeFocused();
}

test(titulo("EA08"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/6`);
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(formulario(p)).toBeVisible();
  // Sin nada escrito, no pregunta.
  await boton(p, "Cancelar").click();
  await expect(p).toHaveURL(`${url}/nc/proyecto/6`);
  await expect(formulario(p)).toHaveCount(0);

  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await campo(p, "Descripción").fill("Sin grabar.");
  await boton(p, "Cancelar").click();
  await expect(dialogo(p)).toHaveAccessibleName("Hay cambios sin grabar");
  await captura(p, "EA08", "-a-cancelar");
  await dialogo(p).getByRole("button", { name: "Seguir aquí" }).click();
  await expect(boton(p, "Cancelar")).toBeFocused();
  await p.goBack();
  await expect(dialogo(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p).toHaveURL(`${url}/nc/proyecto/6/editar`);
  await expect(campo(p, "Descripción")).toHaveValue("Sin grabar.");
  const [aviso] = await Promise.all([p.waitForEvent("dialog"), p.close({ runBeforeUnload: true })]);
  expect(aviso.type()).toBe("beforeunload");
  await aviso.dismiss();
  await expect(campo(p, "Descripción")).toHaveValue("Sin grabar.");

  await p.getByRole("tab", { name: /^Notas/ }).click();
  await captura(p, "EA08", "-b-otra-pestana");
  await dialogo(p).getByRole("button", { name: "Salir sin grabar" }).click();
  await expect(p).toHaveURL(`${url}/nc/proyecto/6`);
  await expect(p.getByRole("tab", { name: /^Notas/ })).toHaveAttribute("aria-selected", "true");
  await expect(p.getByText("Sin grabar.")).toHaveCount(0);

  // Mientras graba no se sale por ningún lado, ni se dice que se pierde.
  await p.goto(`${url}/nc/proyecto/4`);
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await campo(p, "Descripción").fill("Con la respuesta tarde.");
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route("**/api/nc-proyecto/4", async (r) => {
    if (r.request().method() === "PUT") await espera;
    await r.continue();
  });
  await boton(p, "Grabar").click();
  await expect(boton(p, "Grabando…")).toBeDisabled();
  await expect(boton(p, "Cancelar")).toBeDisabled();
  await p.getByRole("tab", { name: /^Notas/ }).click();
  await p.goBack();
  await expect(p).toHaveURL(`${url}/nc/proyecto/4/editar`);
  await expect(dialogo(p)).toHaveCount(0);
  await expect(campo(p, "Descripción")).toHaveValue("Con la respuesta tarde.");
  seguir();
  await guardada(p, 4, "NC0004");
});

test(titulo("EA10"), async ({ page: p, abrirConBase }) => {
  // Nadie de la semilla tiene ese identificador, así que no tiene usuario de red.
  const sinRed = { ...CALIDAD, cambios: { sub: "99", nombre: "Persona Prueba99" } };
  await abrir(p, (await abrirConBase(sinRed)).url, 11);
  await campo(p, "Descripción").fill("No se pierde.");
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toHaveText(
    "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.",
  );
  await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
  await captura(p, "EA10", "-a-sin-usuario-de-red");
  await p.route("**/api/nc-proyecto/11", (r) =>
    r.request().method() === "PUT" ? r.abort() : r.continue(),
  );
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText("No ha llegado la respuesta del servidor.");
  await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
  await expect(boton(p, "Grabar")).toBeEnabled();
  await captura(p, "EA10", "-b-sin-red");
  await p.unroute("**/api/nc-proyecto/11");

  const suplantacion = {
    actor_id_lanzadera: "5",
    actor_nombre: "Persona Prueba05",
    modo: "ver",
  };
  const viendo = { ...CALIDAD, cambios: { ...CALIDAD.cambios, suplantacion } };
  await abrir(p, (await abrirConBase(viendo)).url, 11);
  await expect(boton(p, "Grabar")).toHaveAttribute("aria-disabled", "true");
  await expect(boton(p, "Grabar")).toHaveAccessibleDescription(/en solo lectura: no puede grabar/);
  await captura(p, "EA10", "-c-viendo");
});
