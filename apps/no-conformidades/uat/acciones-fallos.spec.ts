import { expect } from "@playwright/test";
import { captura, testDeFicha as test, titulo } from "./ayudas.js";
import {
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  dialogo,
  escrituras,
  grabar,
  hecho,
  nuevaAccion,
  nuevaNc,
  nuevaTarea,
  panel,
  pestana,
  retener,
} from "./edicion.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

const ACCIONES = "Acciones y tareas";

test(titulo("AC06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id, codigo } = await nuevaNc(p, url);
  await nuevaAccion(p, id, "Corregir");
  // Desde la lista: «Atrás» vuelve a ella sin salir de la aplicación.
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await p.getByRole("link", { name: codigo, exact: true }).click();
  await pestana(p, ACCIONES).click();
  const enviadas = escrituras(p);
  await boton(p, "Añadir acción").click();
  // Sin nada escrito, no pregunta.
  await p.keyboard.press("Escape");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(boton(p, "Añadir acción")).toBeFocused();

  await boton(p, "Añadir acción").click();
  await campo(p, "Acción correctiva").fill("corregir");
  await p.keyboard.press("Escape");
  await expect(p.getByText("Hay cambios sin grabar")).toBeVisible();
  await captura(p, "AC06", "-a-sin-grabar");
  await boton(p, "Seguir aquí").click();
  await expect(campo(p, "Acción correctiva")).toHaveValue("corregir");
  await p.goBack();
  await boton(p, "Seguir aquí").click();
  await expect(campo(p, "Acción correctiva")).toHaveValue("corregir");

  await boton(p, "Grabar").click();
  await expect(campo(p, "Acción correctiva")).toHaveAccessibleDescription(
    "Ya hay otra acción igual en esta no conformidad",
  );
  await expect(campo(p, "Acción correctiva")).toBeFocused();
  await p.route("**/acciones", (r) => r.abort());
  await campo(p, "Acción correctiva").fill("Otra acción");
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toContainText(
    "compruebe en otra pestaña que el cambio no se ha guardado.",
  );
  await expect(campo(p, "Acción correctiva")).toHaveValue("Otra acción");
  await captura(p, "AC06", "-b-sin-red");
  await p.unroute("**/acciones");

  enviadas.length = 0;
  const seguir = await retener(p, "**/acciones");
  await boton(p, "Grabar").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  // Mientras graba no se sale, ni se dice que se pierde.
  await expect(dialogo(p).getByRole("button", { name: "Cancelar" })).toBeDisabled();
  await p.goBack();
  await expect(p).toHaveURL(new RegExp(`/proyecto/${id}$`));
  await expect(p.getByText("Hay cambios sin grabar")).toHaveCount(0);
  await expect(campo(p, "Acción correctiva")).toHaveValue("Otra acción");
  seguir();
  await expect(hecho(p)).toHaveText("Acción grabada.");
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  expect(enviadas).toHaveLength(1);
});

test(titulo("AC11"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await abrirFicha(p, url, id, ACCIONES);
  await p.route("**/tareas/*", (r) =>
    r.request().method() === "PUT"
      ? r.fulfill({ status: 400, json: { error: "x", campos: { motivo: "Escriba el motivo" } } })
      : r.continue(),
  );
  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Notas").fill("Otra");
  await expect(campo(p, "Motivo de la replanificación")).toHaveCount(0);
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toHaveText("No se ha grabado. Escriba el motivo.");
  await expect(dialogo(p).getByRole("alert")).toBeFocused();
  await expect(campo(p, "Notas")).toHaveValue("Otra");
  await p.unroute("**/tareas/*");
  await grabar(p);
  await captura(p, "AC11");
});
