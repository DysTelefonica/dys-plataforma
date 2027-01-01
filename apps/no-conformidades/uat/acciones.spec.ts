import { expect } from "@playwright/test";
import { captura, testDeFicha as test, titulo } from "./ayudas.js";
import {
  ADMINISTRADOR,
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  como,
  dia,
  dialogo,
  escrita,
  escrituras,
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
  retener,
  sinDesplazamiento,
  TECNICO,
} from "./edicion.js";

const ACCIONES = "Acciones y tareas";
const CONTROL = "Control de eficacia";

test(titulo("AC01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, ACCIONES);
  await boton(p, "Añadir acción").click();
  await expect(campo(p, "Acción correctiva")).toBeFocused();
  await expect(campo(p, "Responsable")).toHaveValue("prueba01");
  await campo(p, "Acción correctiva").fill("Corregir las etiquetas");
  await captura(p, "AC01", "-a-accion");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Acción grabada.");
  await expect(hecho(p)).toBeFocused();
  await expect(estado(p)).toHaveText("Acciones sin tareas");

  await boton(p, "Añadir una tarea a la acción 1").click();
  await expect(campo(p, "Tarea")).toBeFocused();
  await campo(p, "Tarea").fill("Imprimir las etiquetas");
  await campo(p, "Inicio").fill(dia(-2));
  await campo(p, "Fin previsto").fill(dia(5));
  await grabar(p);
  await expect(hecho(p)).toHaveText("Tarea grabada.");
  await expect(estado(p)).toHaveText("En ejecución");

  // Para terminarla, la evidencia.
  await boton(p, "Editar la tarea 1.1").click();
  await expect(campo(p, "Evidencia")).toHaveCount(0);
  await campo(p, "Fin real").fill(dia());
  await expect(campo(p, "Evidencia")).toHaveAccessibleDescription(
    /Para terminar una tarea.*Se admiten: pdf.*Tamaño máximo: 50 MB/,
  );
  await boton(p, "Grabar").click();
  await expect(campo(p, "Evidencia")).toHaveAccessibleDescription(/Adjunte la evidencia/);
  await expect(campo(p, "Evidencia")).toBeFocused();
  await captura(p, "AC01", "-b-falta-la-evidencia");
  await campo(p, "Evidencia").setInputFiles(fichero("Etiquetas nuevas.pdf"));
  await expect(campo(p, "Título de la evidencia")).toHaveValue("Etiquetas nuevas");
  await grabar(p);
  await expect(hecho(p)).toContainText(
    "Su estado pasa a ser «Cerrada Pendiente de control de eficacia»; pasará a «Cerrada» cuando se registre un control de eficacia conforme.",
  );
  await expect(estado(p)).toHaveText("Cerrada Pendiente de control de eficacia");
  await captura(p, "AC01", "-c-pendiente-de-control");

  await pestana(p, CONTROL).click();
  await campo(p, "Fecha del control").fill(dia());
  await campo(p, "Sí").check();
  await campo(p, "Resultado").fill("Lote revisado.");
  await grabar(p);
  await expect(hecho(p)).toContainText("La NC de proyecto pasa a estar cerrada");
  await expect(estado(p)).toHaveText("Cerrada");
  await captura(p, "AC01", "-d-cerrada");
  await pestana(p, "Documentos").click();
  await expect(panel(p).locator("tbody tr")).toContainText(["Etiquetas nuevas"]);
  await expect(panel(p).locator("tbody tr")).toContainText(["Tarea 1.1"]);
});

test(titulo("AC02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await abrirFicha(p, url, id, ACCIONES);
  await boton(p, "Editar la tarea 1.1").click();
  await expect(campo(p, "Motivo de la replanificación")).toHaveCount(0);
  await campo(p, "Fin previsto").fill(dia(-20));
  await expect(dialogo(p).getByRole("status")).toHaveText(
    "El fin previsto es anterior al inicio. Se puede grabar así.",
  );
  await boton(p, "Grabar").click();
  await expect(campo(p, "Motivo de la replanificación")).toHaveAccessibleDescription(
    /Escriba el motivo/,
  );
  await expect(campo(p, "Motivo de la replanificación")).toBeFocused();
  await captura(p, "AC02", "-a-motivo");
  await campo(p, "Motivo de la replanificación").fill("Falta material.");
  await campo(p, "Fin previsto").fill(dia(40));
  // El menú vuelve a preguntar cuántas hay pendientes.
  await Promise.all([p.waitForResponse("**/api/seguimiento/contador"), grabar(p)]);
  await pestana(p, "Replanificaciones (1)").click();
  await expect(panel(p).locator("tbody tr")).toContainText([escrita(dia(40))]);
  await expect(panel(p)).toContainText("Falta material.");
  await captura(p, "AC02", "-b-anotada");

  // Si el servidor rechaza algo que ahora no se ve, se dice arriba.
  await pestana(p, ACCIONES).click();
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

  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin previsto").fill("");
  await boton(p, "Grabar").click();
  await expect(campo(p, "Fin previsto")).toHaveAccessibleDescription(
    "Ponga otra fecha o quite también el inicio",
  );
  await captura(p, "AC02", "-c-quitar-el-fin");
  await campo(p, "Inicio").fill("");
  await grabar(p);
  await expect(panel(p).getByRole("row", { name: /Imprimir/ })).toContainText("Registrada");
  await expect(estado(p)).toHaveText("Planificada");
  await captura(p, "AC02", "-d-sin-planificar");

  await boton(p, "Eliminar la tarea 1.1").click();
  await grabar(p, "Eliminar");
  await expect(panel(p).getByRole("row", { name: /Imprimir/ })).toHaveCount(0);
  await expect(estado(p)).toHaveText("Acciones sin tareas");
});

test(titulo("AC03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url, "No");
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await abrirFicha(p, url, id, ACCIONES);
  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin real").fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("evidencia.txt"));
  await grabar(p);
  await expect(hecho(p)).toContainText("La NC de proyecto pasa a estar cerrada");

  await boton(p, "Añadir acción").click();
  await campo(p, "Acción correctiva").fill("Cambiar la plantilla");
  await grabar(p);
  await expect(hecho(p)).toContainText(
    "La no conformidad sigue cerrada. Añada una tarea a la acción para que vuelva a estar en ejecución.",
  );
  await expect(estado(p)).toHaveText("Cerrada");
  await captura(p, "AC03", "-a-sigue-cerrada");
  await boton(p, "Añadir una tarea a la acción 2").click();
  await campo(p, "Tarea").fill("Revisar la plantilla");
  await grabar(p);
  await expect(hecho(p)).toContainText("La NC de proyecto ha dejado de estar cerrada");
  await captura(p, "AC03", "-b-reabierta");
});

test(titulo("AC04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await nuevaTarea(p, id, accion.id, "Pegar");
  await abrirFicha(p, url, id, ACCIONES);
  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin previsto").fill(dia(12));
  await campo(p, "Motivo de la replanificación").fill("Retraso.");
  await campo(p, "Fin real").fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("prueba de impresion.pdf"));
  await grabar(p);

  await boton(p, "Eliminar la acción 1").click();
  await expect(dialogo(p)).toContainText(
    "Se elimina junto con sus 2 tareas. Se elimina también 1 replanificación. Su documento se conserva en «Documentos». No se puede deshacer.",
  );
  await expect(boton(p, "Cancelar")).toBeFocused();
  await captura(p, "AC04", "-a-pregunta");
  await p.keyboard.press("Enter");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(boton(p, "Eliminar la acción 1")).toBeFocused();
  await boton(p, "Eliminar la acción 1").click();
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Acción eliminada.");
  await expect(panel(p)).toContainText("No tiene acciones correctivas.");
  await pestana(p, "Documentos (1)").click();
  await expect(panel(p).locator("tbody tr")).toContainText(["De una tarea eliminada"]);
  await captura(p, "AC04", "-b-documento-conservado");
});

test(titulo("AC05"), async ({ page: p, context, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  const guardada = { accion: "Corregir", responsable: "prueba01", notas: "" };
  await abrirFicha(p, url, id, ACCIONES);
  await boton(p, "Editar la acción 1").click();
  await campo(p, "Notas").fill("Mi nota.");

  const otra = await context.newPage();
  await otra.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/`);
  const suya = { ...guardada, accion: "Corregir todo", notas: "Otra nota." };
  await pedir(otra, "PUT", `/${id}/acciones/${accion.id}`, { base: guardada, valores: suya });
  await otra.close();

  await boton(p, "Grabar").click();
  const aviso = dialogo(p).getByRole("alert");
  await expect(aviso).toContainText(
    /No se ha grabado: Persona Prueba05 ha cambiado esta acción a las \d\d:\d\d\./,
  );
  await expect(aviso).toBeFocused();
  await expect(aviso).toContainText("Otra nota.");
  await expect(aviso).toContainText("Mi nota.");
  await captura(p, "AC05", "-a-conflicto");
  await boton(p, "Conservar lo mío").click();
  await expect(campo(p, "Acción correctiva")).toHaveValue("Corregir todo");
  await expect(campo(p, "Notas")).toHaveValue("Mi nota.");
  await grabar(p);
  await expect(panel(p).getByRole("article")).toContainText("1. Corregir todo");

  // Y al eliminar, no se elimina lo que no se ha visto.
  await boton(p, "Eliminar la acción 1").click();
  await expect(dialogo(p)).toContainText("«Corregir todo»");
  const base = { ...suya, notas: "Mi nota." };
  const valores = { ...base, accion: "Corregir ya" };
  await pedir(p, "PUT", `/${id}/acciones/${accion.id}`, { base, valores });
  await boton(p, "Eliminar").click();
  await expect(dialogo(p).getByRole("alert")).toContainText("No se ha eliminado nada.");
  await expect(dialogo(p)).toContainText("«Corregir ya»");
  await captura(p, "AC05", "-b-al-eliminar");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Acción eliminada.");
});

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

test(titulo("AC07"), async ({ page: p, abrirConBase }) => {
  const cambiar = panel(p).getByRole("button", {
    name: /^(Añadir|Editar|Eliminar|Grabar|Cambiar)/,
  });
  const calidad = await abrirConBase(CALIDAD);
  const tecnico = await abrirConBase(TECNICO);
  for (const [quien, url, id, textos] of [
    ["tecnico", tecnico.url, 4, /Solo Calidad y los administradores/],
    ["vinculada", calidad.url, 16, /Está vinculada a NC0007/],
    ["borrada", calidad.url, 15, /Está borrada\. Para cambiar/],
  ] as const) {
    await abrirFicha(p, url, id);
    for (const nombre of [ACCIONES, "Notas", "Documentos"]) {
      await pestana(p, nombre).click();
      await expect(panel(p).getByText(textos)).toBeVisible();
      // En una vinculada, solo añadir un documento a la tarea de la original.
      await expect(cambiar).toHaveCount(quien === "vinculada" && nombre === ACCIONES ? 1 : 0);
    }
    await pestana(p, ACCIONES).click();
    await captura(p, "AC07", `-${quien}`);
  }
  await abrirFicha(p, tecnico.url, 4, CONTROL);
  await expect(panel(p).locator("form")).toHaveCount(0);
  await expect(boton(p, "Borrar")).toHaveCount(0);
});

test(titulo("AC08"), async ({ page: p, abrirConBase }) => {
  const actuando = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, actuando.url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await abrirFicha(p, (await abrirConBase(como("actuar"))).url, id, ACCIONES);
  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin real").fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("evidencia.pdf"));
  const respuesta = await grabar(p);
  expect(await respuesta.request().headerValue("x-confirmar-actuar")).toBe("1");
  expect(await respuesta.request().headerValue("content-type")).toContain("multipart/form-data");
  await captura(p, "AC08", "-a-actuando");

  await abrirFicha(p, (await abrirConBase(como("ver"))).url, id, ACCIONES);
  const enviadas = escrituras(p);
  await boton(p, "Editar la acción 1").click();
  await campo(p, "Notas").fill("No se graba.");
  await expect(boton(p, "Grabar")).toHaveAccessibleDescription(
    "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.",
  );
  await boton(p, "Grabar").click({ force: true });
  await captura(p, "AC08", "-b-viendo");
  await boton(p, "Cancelar").click();
  await boton(p, "Salir sin grabar").click();
  await boton(p, "Eliminar la acción 1").click();
  await expect(boton(p, "Eliminar")).toHaveAttribute("aria-disabled", "true");
  await boton(p, "Eliminar").click({ force: true });
  expect(enviadas).toHaveLength(0);
});

test(titulo("AC09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 800 });
    await abrirFicha(p, url, id);
    for (const nombre of [ACCIONES, CONTROL, "Notas", "Documentos"]) {
      await pestana(p, nombre).click();
      await sinDesplazamiento(p, ancho);
      await captura(p, "AC09", `-${ancho}-${nombre.split(" ")[0]}`);
    }
    await pestana(p, ACCIONES).click();
    await boton(p, "Editar la tarea 1.1").press("Enter");
    await campo(p, "Fin previsto").fill(dia(20));
    await campo(p, "Fin real").fill(dia());
    await expect(campo(p, "Evidencia")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    const cuerpo = dialogo(p).locator(".db");
    expect(await cuerpo.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    // Con el tabulador, hasta «Grabar» y con el foco siempre a la vista.
    await campo(p, "Tarea").focus();
    const foco = p.locator(":focus");
    for (let paso = 0; ; paso++) {
      expect(paso).toBeLessThan(40);
      await p.keyboard.press("Tab");
      if ((await foco.count()) === 0) continue;
      await expect(foco).toHaveCSS("outline-style", "solid");
      await expect(foco).toBeInViewport();
      if (await boton(p, "Grabar").evaluate((b) => b === document.activeElement)) break;
    }
    await captura(p, "AC09", `-${ancho}-ventana`);
  }
});

test(titulo("AC10"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await nuevaAccion(p, id, "Corregir");
  await enLaBase(
    "UPDATE noconformidades_legacy.tbnoconformidades SET causayanalisraiz = NULL WHERE idnoconformidad = $1",
    [id],
  );
  await abrirFicha(p, url, id, ACCIONES);
  await expect(panel(p)).toContainText(
    "Faltan datos en «General». Complételos para poder añadir acciones.",
  );
  await expect(panel(p).getByRole("button", { name: /^Añadir/ })).toHaveCount(0);
  await expect(boton(p, "Editar la acción 1")).toBeVisible();
  await captura(p, "AC10");
});

test(titulo("CE01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, CONTROL);
  await boton(p, "Grabar").click();
  await expect(panel(p).getByRole("alert")).toHaveText("No hay cambios que guardar.");
  await campo(p, "En qué consiste").fill("");
  await campo(p, "Sí").check();
  await boton(p, "Grabar").click();
  const resumen = p.getByRole("region", { name: /^No se ha grabado/ });
  for (const texto of [
    "Escriba en qué consiste el control",
    "Ponga la fecha del control",
    "Escriba el resultado",
    "No puede ser conforme mientras queden tareas sin terminar",
  ]) {
    await expect(resumen).toContainText(texto);
  }
  await captura(p, "CE01", "-a-lo-que-falta");
  await resumen.getByRole("link", { name: "Escriba el resultado" }).click();
  await expect(campo(p, "Resultado")).toBeFocused();

  // Cambiar de pestaña pregunta, y «Seguir aquí» lo conserva.
  await pestana(p, "Notas").click();
  await expect(dialogo(p)).toHaveAccessibleName("Hay cambios sin grabar");
  await boton(p, "Seguir aquí").click();
  await expect(campo(p, "Sí")).toBeChecked();
  await boton(p, "Cancelar").click();
  await boton(p, "Salir sin grabar").click();
  await expect(campo(p, "En qué consiste")).toHaveValue("Revisar un lote.");
  await pestana(p, "Notas").click();
  await expect(pestana(p, "Notas")).toHaveAttribute("aria-selected", "true");
});

test(titulo("CE02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // La 10 de la semilla está pendiente de su control.
  await abrirFicha(p, url, 10, CONTROL);
  await campo(p, "Fecha del control").fill(dia());
  await campo(p, "No").check();
  await campo(p, "Resultado").fill("Siguen mal.");
  await grabar(p);
  await expect(dialogo(p)).toContainText(
    "Al indicar que no es conforme se han de planificar nuevas acciones. ¿Desea planificar una nueva acción?",
  );
  await captura(p, "CE02", "-a-no-conforme");
  await boton(p, "Planificar una acción").click();
  await expect(pestana(p, ACCIONES)).toHaveAttribute("aria-selected", "true");
  await expect(dialogo(p)).toHaveAccessibleName("Añadir acción correctiva");
  await expect(campo(p, "Acción correctiva")).toBeFocused();
  await captura(p, "CE02", "-b-nueva-accion");
  await p.keyboard.press("Escape");
  await expect(boton(p, "Añadir acción")).toBeFocused();

  await pestana(p, CONTROL).click();
  await boton(p, "Quitar el resultado").click();
  await expect(dialogo(p)).toContainText(
    "Se borran la fecha, el resultado y si fue conforme. La previsión se conserva.",
  );
  await expect(dialogo(p).getByRole("button", { name: "Cancelar" })).toBeFocused();
  await Promise.all([
    p.waitForResponse((r) => r.request().method() === "PUT"),
    dialogo(p).getByRole("button", { name: "Quitar el resultado" }).click(),
  ]);
  await expect(hecho(p)).toContainText("Resultado quitado.");
  await expect(campo(p, "Resultado")).toHaveValue("");
  await expect(campo(p, "En qué consiste")).toHaveValue("Control de eficacia de prueba.");
  await expect(boton(p, "Quitar el resultado")).toHaveCount(0);
  await captura(p, "CE02", "-c-quitado");

  // Vaciar la previsión no la borra: sin resultado no hay nada que grabar, y con él solo se quita este.
  const vaciar = async () => {
    await campo(p, "Fecha prevista").fill("");
    await campo(p, "En qué consiste").fill("");
    await boton(p, "Grabar").click();
  };
  const prevista = await campo(p, "Fecha prevista").inputValue();
  const seConserva = async () => {
    await expect(campo(p, "Fecha prevista")).toHaveValue(prevista);
    await expect(campo(p, "En qué consiste")).toHaveValue("Control de eficacia de prueba.");
  };
  expect(prevista).not.toBe("");
  await expect(panel(p)).toContainText(
    "Si vacía los dos datos y graba, la previsión se conserva y solo se quita el resultado.",
  );
  await vaciar();
  await expect(panel(p).getByRole("alert")).toHaveText(
    "No hay cambios que guardar. La previsión se conserva.",
  );
  await seConserva();
  await captura(p, "CE02", "-d-nada-que-grabar");
  await campo(p, "Fecha del control").fill(dia());
  await campo(p, "No").check();
  await campo(p, "Resultado").fill("Siguen mal.");
  await grabar(p);
  await boton(p, "Ahora no").click();
  await vaciar();
  await expect(dialogo(p)).toHaveAccessibleName("¿Quitar el resultado?");
  await captura(p, "CE02", "-e-prevision-vacia");
  await dialogo(p).getByRole("button", { name: "Quitar el resultado" }).click();
  await expect(hecho(p)).toContainText("Resultado quitado.");
  await seConserva();
  await expect(campo(p, "Resultado")).toHaveValue("");
  await p.reload();
  await pestana(p, CONTROL).click();
  await seConserva();
});
