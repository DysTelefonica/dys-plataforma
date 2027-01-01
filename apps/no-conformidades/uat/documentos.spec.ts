import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { captura, testDeFicha as test, titulo } from "./ayudas.js";
import {
  ADMINISTRADOR,
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  dia,
  dialogo,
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
} from "./edicion.js";

test(titulo("NT01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Notas");
  await expect(boton(p, "Eliminar la nota")).toHaveCount(0);
  await boton(p, "Grabar").click();
  await expect(campo(p, "Nota")).toHaveAccessibleDescription("Escriba la nota");
  await campo(p, "Nota").fill("Avisar al cliente.");
  const seguir = await retener(p, "**/nota");
  await boton(p, "Grabar").click();
  // Mientras graba no se cambia de pestaña.
  await pestana(p, "Documentos").click();
  await expect(p.getByText("Hay cambios sin grabar")).toHaveCount(0);
  await expect(campo(p, "Nota")).toHaveValue("Avisar al cliente.");
  seguir();
  await expect(hecho(p)).toHaveText("Nota guardada.");
  await captura(p, "NT01", "-a-guardada");
  await campo(p, "Nota").fill("");
  await boton(p, "Grabar").click();
  await expect(campo(p, "Nota")).toHaveAccessibleDescription(
    "Para quitar la nota, use «Eliminar la nota»",
  );
  await boton(p, "Eliminar la nota").click();
  await expect(dialogo(p)).toContainText("El texto queda en el historial.");
  await captura(p, "NT01", "-b-pregunta");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Nota eliminada.");
  await p.reload();
  await pestana(p, "Notas").click();
  await expect(campo(p, "Nota")).toHaveValue("");
});

test(titulo("NT02"), async ({ page: p, context, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Notas");
  await campo(p, "Nota").fill("La mía.");
  const otra = await context.newPage();
  await otra.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/`);
  await pedir(otra, "PUT", `/${id}/nota`, { base: "", nota: "La de otra persona." });
  await otra.close();
  await boton(p, "Grabar").click();
  await expect(panel(p).getByRole("alert")).toContainText(
    /Persona Prueba05 ha cambiado esta no conformidad a las \d\d:\d\d\./,
  );
  await expect(campo(p, "Nota")).toHaveValue("La mía.");
  await captura(p, "NT02");
  await boton(p, "Cargar lo guardado ahora").click();
  await expect(campo(p, "Nota")).toHaveValue("La de otra persona.");
});

test(titulo("DO01"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Documentos");
  const enviadas = escrituras(p);
  await boton(p, "Añadir documento").click();
  await expect(dialogo(p)).toContainText("Tamaño máximo: 50 MB.");
  await expect(campo(p, "Fichero")).toBeFocused();
  await boton(p, "Grabar").click();
  await expect(campo(p, "Fichero")).toHaveAccessibleDescription(/^Elija un fichero/);
  await campo(p, "Fichero").setInputFiles(fichero("programa.exe"));
  await expect(campo(p, "Fichero")).toHaveAccessibleDescription(
    /^Ese tipo de fichero no se admite/,
  );
  await captura(p, "DO01", "-a-no-se-admite");
  await boton(p, "Grabar").click();
  expect(enviadas).toHaveLength(0);
  await campo(p, "Fichero").setInputFiles(fichero("Foto de equipos.jpg", "Una foto inventada"));
  await expect(campo(p, "Título")).toHaveValue("Foto de equipos");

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
  await captura(p, "DO01", "-b-subiendo");
  const creado = p.waitForResponse((r) => r.request().method() === "POST");
  seguir();
  const { archivo } = await (await creado).json();
  await expect(hecho(p)).toHaveText("Documento añadido.");
  await expect(panel(p).locator("tbody tr")).toContainText(["No conformidad"]);
  expect(readFileSync(join(anexos, archivo), "utf8")).toBe("Una foto inventada");

  await boton(p, "Cambiar el título de Foto de equipos").click();
  await campo(p, "Título").fill("Foto final");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Título cambiado.");
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    boton(p, "Foto final").click(),
  ]);
  expect(descarga.suggestedFilename()).toBe(archivo);

  await boton(p, "Eliminar Foto final").click();
  await expect(dialogo(p)).toContainText("Se elimina también el fichero y no se puede recuperar.");
  await expect(boton(p, "Cancelar")).toBeFocused();
  await captura(p, "DO01", "-c-pregunta");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Documento eliminado.");
  await expect(panel(p)).toContainText("No tiene documentos.");
  expect(existsSync(join(anexos, archivo))).toBe(false);
});

test(titulo("DO02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, id, "Corregir");
  await nuevaTarea(p, id, accion.id, "Imprimir");
  await abrirFicha(p, url, id, "Acciones y tareas");
  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin real").fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("primera.pdf"));
  await grabar(p);
  await pestana(p, "Documentos").click();
  await boton(p, "Eliminar primera").click();
  await boton(p, "Eliminar").click();
  await expect(dialogo(p).getByRole("alert")).toHaveText(
    "Es la única evidencia de una tarea terminada. Añada otra antes de eliminar esta.",
  );
  await captura(p, "DO02", "-a-unica-evidencia");
  await boton(p, "Cancelar").click();

  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("segunda.pdf"));
  await campo(p, "De").selectOption({ label: "Tarea 1.1. Imprimir" });
  await grabar(p);
  await expect(panel(p).locator("tbody tr")).toHaveText([/Tarea 1\.1/, /Tarea 1\.1/]);
  await boton(p, "Eliminar primera").click();
  await grabar(p, "Eliminar");
  await expect(panel(p).locator("tbody tr")).toHaveText([/segunda/]);
  await captura(p, "DO02", "-b-queda-la-otra");
  await boton(p, "Cambiar el título de segunda").click();
  await campo(p, "Título").fill("Fotos impresas");
  await grabar(p);
  await expect(panel(p).locator("tbody tr")).toHaveText([/Fotos impresas.*Tarea 1\.1/]);

  // El de la no conformidad tampoco puede llamarse como el de la tarea.
  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("fotos impresas.pdf"));
  await boton(p, "Grabar").click();
  await expect(campo(p, "Título")).toHaveAccessibleDescription(
    "Ya hay otro documento con ese título en la tarea 1.1",
  );
  await captura(p, "DO02", "-c-titulo-repetido");
  await campo(p, "Título").fill("Fotos del cliente");
  await grabar(p);
  await expect(panel(p).locator("tbody tr")).toHaveCount(2);
});

test(titulo("DO03"), async ({ page: p, servidorConBase: { anexos }, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // El de la NC 8 pasa a usar el mismo fichero que el primero de la NC 4.
  await enLaBase(
    "UPDATE noconformidades_legacy.tbncdocumentos SET nombreanexo = $1 WHERE iddocumento = 3",
    ["NC0004_01.pdf"],
  );
  await abrirFicha(p, url, 4, "Documentos");
  await boton(p, "Eliminar Documento de prueba 1").click();
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toContainText(
    "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.",
  );
  expect(existsSync(join(anexos, "NC0004_01.pdf"))).toBe(true);
  await captura(p, "DO03", "-a-compartido");

  const { id } = await nuevaNc(p, url);
  await abrirFicha(p, url, id, "Documentos");
  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("perdido.txt"));
  const { archivo } = await (await grabar(p)).json();
  rmSync(join(anexos, archivo));
  await boton(p, "perdido").click();
  await expect(panel(p).getByRole("alert")).toContainText("no está en la carpeta de anexos.");
  await boton(p, "Eliminar perdido").click();
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Documento eliminado.");
  await captura(p, "DO03", "-b-sin-fichero");
});

test(titulo("BO01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // La 16 de la semilla está vinculada a la 7. Se llega desde la lista, para ver que se pide otra vez.
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await p.getByRole("link", { name: "NC0007", exact: true }).click();
  await boton(p, "Borrar").click();
  await expect(dialogo(p)).toContainText(
    "Tiene una vinculada, NC0016. No se borra y seguirá enseñando los datos de esta.",
  );
  await expect(campo(p, "Motivo")).toBeFocused();
  await boton(p, "Marcar como borrada").click();
  await expect(campo(p, "Motivo")).toHaveAccessibleDescription("Escriba el motivo");
  await captura(p, "BO01", "-a-pregunta");
  await campo(p, "Motivo").fill("Dada de alta por error.");
  await grabar(p, "Marcar como borrada");
  await expect(hecho(p)).toHaveText("Marcada como borrada.");
  await expect(estado(p)).toHaveText("Borrada");
  await expect(p.getByText("Borrada. Motivo: Dada de alta por error.")).toBeVisible();
  await expect(boton(p, "Borrar")).toHaveCount(0);
  await captura(p, "BO01", "-b-borrada");
  await p.goBack();
  const enlace = p.getByRole("link", { name: "NC0007", exact: true });
  await expect(p.getByRole("row").filter({ has: enlace })).toContainText("Borrada");
});

test(titulo("BO02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id, codigo } = await nuevaNc(p, url);
  await pedir(p, "POST", `/${id}/borrado`, { motivo: "Por error." });
  await abrirFicha(p, url, id);
  await boton(p, "Habilitar").click();
  await expect(dialogo(p)).toHaveAccessibleName(`¿Habilitar ${codigo}?`);
  await expect(dialogo(p)).toContainText(
    "Vuelve a su estado y se puede cambiar. El motivo del borrado queda solo en el historial.",
  );
  await expect(boton(p, "Cancelar")).toBeFocused();
  await captura(p, "BO02", "-a-pregunta");
  await dialogo(p).getByRole("button", { name: "Habilitar" }).click();
  await expect(hecho(p)).toHaveText("Habilitada.");
  await expect(estado(p)).toHaveText("Registrada");
  await expect(boton(p, "Borrar")).toBeVisible();
  await captura(p, "BO02", "-b-habilitada");
});
