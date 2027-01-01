import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import {
  ADMINISTRADOR,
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
  panel,
  pedir,
  pestana,
  sinDesplazamiento,
  TECNICO,
} from "./edicion.js";
import {
  abrirNc,
  enVentana,
  fila,
  nuevaAuditoria,
  nuevaNcDe,
  respuesta,
} from "./escribir-auditorias.js";
import { recorrerHastaGrabar, resumen } from "./formulario.js";

const ACCIONES = "Acciones y tareas";
const CONTROL = "Control de eficacia";
const REQUIERE_ACCIONES = /Requiere acciones correctivas/;
const REQUIERE_CONTROL = /Requiere control de eficacia/;
const TRAER = "Traer los cambios y conservar lo mío";

test(titulo("AE01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/auditorias?tipo=Interna`);
  const enviadas = escrituras(p);
  const entrada = p.getByRole("navigation").getByRole("link", { name: "Nueva auditoría" });
  await entrada.click();
  await expect(dialogo(p)).toHaveAccessibleName("Nueva auditoría");
  await expect(enVentana(p, "Tipo")).toBeFocused();
  await boton(p, "Grabar").click();
  await expect(enVentana(p, "Tipo")).toHaveAccessibleDescription(/^Elija el tipo/);
  await expect(enVentana(p, "Fecha de inicio")).toHaveAccessibleDescription(
    "Ponga la fecha de inicio",
  );
  await expect(enVentana(p, "Fecha final")).toHaveAccessibleDescription("Ponga la fecha final");
  await expect(enVentana(p, "Tipo")).toBeFocused();
  await captura(p, "AE01", "-a-lo-que-falta");

  await enVentana(p, "Tipo").selectOption("Externa");
  await enVentana(p, "Fecha de inicio").fill("2011-03-09");
  await enVentana(p, "Fecha final").fill("2011-03-06");
  await boton(p, "Grabar").click();
  await expect(enVentana(p, "Fecha de inicio")).toHaveAccessibleDescription(
    "No puede ser posterior a la fecha final",
  );
  expect(enviadas).toHaveLength(0);

  // Con algo escrito, cerrarla pregunta; al salir se queda en la lista, sin preguntar otra vez.
  await p.keyboard.press("Escape");
  await expect(p.getByText("Hay cambios sin grabar")).toBeVisible();
  await boton(p, "Salir sin grabar").click();
  await expect(dialogo(p)).toHaveCount(0);
  await expect(p).toHaveURL(`${url}/nc/auditorias`);

  await entrada.click();
  await enVentana(p, "Tipo").selectOption("Externa");
  await enVentana(p, "Fecha de inicio").fill("2011-03-02");
  await enVentana(p, "Fecha final").fill("2011-03-06");
  await grabar(p);
  await expect(p).toHaveURL(`${url}/nc/auditorias`);
  await expect(hecho(p)).toHaveText(
    "Auditoría 2011_Externa creada. Ya puede añadir sus documentos y sus no conformidades desde la lista.",
  );
  await expect(hecho(p)).toBeFocused();
  await expect(fila(p, "2011_Externa")).toContainText("02/03/2011");
  await captura(p, "AE01", "-b-creada");

  // Desde la lista filtrada, la nueva también se ve.
  await p.goto(`${url}/nc/auditorias?tipo=Externa`);
  await boton(p, "Nueva auditoría").click();
  await enVentana(p, "Tipo").selectOption("Interna");
  await enVentana(p, "Fecha de inicio").fill("2011-05-02");
  await enVentana(p, "Fecha final").fill("2011-05-02");
  await grabar(p);
  await expect(fila(p, "2011_Interna")).toBeVisible();
});

test(titulo("AE02"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // La 1 de la semilla, interna, tiene un documento propio y empezó hace 200 días.
  const nombre = `${dia(-200).slice(0, 4)}_Interna`;
  await p.goto(`${url}/nc/auditorias`);
  await boton(p, `Editar ${nombre}`).click();
  await expect(dialogo(p)).toContainText(
    `Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo. Las fechas sí, dentro de ${nombre.slice(0, 4)}.`,
  );
  await expect(enVentana(p, "Tipo")).toBeDisabled();
  await captura(p, "AE02", "-a-con-documentos");
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toHaveText("No hay cambios que guardar.");

  const otroAnio = dia(-600);
  await enVentana(p, "Fecha de inicio").fill(otroAnio);
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toHaveText(
    "Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo.",
  );
  await expect(enVentana(p, "Fecha de inicio")).toHaveValue(otroAnio);
  await captura(p, "AE02", "-b-el-servidor-lo-rechaza");
  await enVentana(p, "Fecha de inicio").fill(dia(-200));
  await enVentana(p, "Fecha final").fill(dia(-194));
  await grabar(p);
  await expect(hecho(p)).toHaveText(`Auditoría ${nombre} grabada.`);
  await expect(fila(p, nombre)).toContainText(escrita(dia(-194)));

  // Sin documentos, cambia de nombre y lo dice.
  await nuevaAuditoria(p, url, 2012);
  await p.goto(`${url}/nc/auditorias`);
  await boton(p, "Editar 2012_Interna").click();
  await enVentana(p, "Tipo").selectOption("Externa");
  await grabar(p);
  await expect(hecho(p)).toHaveText(
    "Auditoría 2012_Externa grabada. Antes se llamaba 2012_Interna.",
  );
});

test(titulo("AE03"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const con = await nuevaAuditoria(p, url, 2013);
  await nuevaNcDe(p, con.id);
  await nuevaAuditoria(p, url, 2013, "Externa");
  await p.goto(`${url}/nc/auditorias?anio=2013`);
  await boton(p, "Eliminar 2013_Interna").click();
  await expect(dialogo(p)).toContainText(
    "Tiene al menos una no conformidad asociada. También cuentan las que están borradas.",
  );
  await expect(boton(p, "Entendido")).toBeFocused();
  await captura(p, "AE03", "-a-no-se-puede");
  await boton(p, "Entendido").click();
  await expect(boton(p, "Eliminar 2013_Interna")).toBeFocused();

  await p.getByRole("link", { name: "Añadir un documento a 2013_Externa" }).click();
  await boton(p, "Añadir documento").click();
  await enVentana(p, "Fichero").setInputFiles(fichero("Plan.pdf"));
  const { archivo } = await (await grabar(p)).json();
  const ruta = join(anexos, "auditorias", "2013_Externa", archivo);
  expect(existsSync(ruta)).toBe(true);
  await p.getByRole("link", { name: "Volver a las auditorías" }).click();
  await expect(p).toHaveURL(/anio=2013/);
  await boton(p, "Eliminar 2013_Externa").click();
  await expect(dialogo(p)).toContainText(
    "Se elimina también su documento, salvo el fichero que use otro. No se puede deshacer.",
  );
  await expect(boton(p, "Cancelar")).toBeFocused();
  await captura(p, "AE03", "-b-pregunta");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Auditoría 2013_Externa eliminada.");
  await expect(fila(p, "2013_Externa")).toHaveCount(0);
  expect(existsSync(ruta)).toBe(false);
});

test(titulo("AE04"), async ({ page: p, context, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id, datos } = await nuevaAuditoria(p, url, 2014);
  await p.goto(`${url}/nc/auditorias?anio=2014`);
  await boton(p, "Editar 2014_Interna").click();
  await enVentana(p, "Fecha de inicio").fill("2014-03-03");
  const otra = await context.newPage();
  await otra.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/`);
  const suya = { ...datos, fechaFin: "2014-03-20" };
  await pedir(otra, "PUT", `/${id}`, { base: datos, valores: suya }, "auditorias");

  await boton(p, "Grabar").click();
  const aviso = dialogo(p).getByRole("alert");
  await expect(aviso).toContainText("No se ha grabado: otra persona ha cambiado esta auditoría.");
  await expect(aviso).toBeFocused();
  await expect(aviso).toContainText("20/03/2014");
  await captura(p, "AE04", "-a-conflicto");
  await boton(p, "Conservar lo mío").click();
  await expect(enVentana(p, "Fecha de inicio")).toHaveValue("2014-03-03");
  await expect(enVentana(p, "Fecha final")).toHaveValue("2014-03-20");
  await grabar(p);

  await boton(p, "Eliminar 2014_Interna").click();
  const base = { ...suya, fechaInicio: "2014-03-03" };
  const valores = { ...base, fechaFin: "2014-03-21" };
  await pedir(otra, "PUT", `/${id}`, { base, valores }, "auditorias");
  await boton(p, "Eliminar").click();
  await expect(aviso).toContainText("No se ha eliminado nada.");
  await expect(aviso).toContainText("21/03/2014");
  await captura(p, "AE04", "-b-al-eliminar");
  // Y si le añaden un documento, que se iría con ella sin saberlo.
  await otra.goto(`${new URL(otra.url()).origin}/nc/auditorias/${id}/documentos`);
  await boton(otra, "Añadir documento").click();
  await campo(otra, "Fichero").setInputFiles(fichero("De otra persona.pdf"));
  await grabar(otra);
  await boton(p, "Eliminar").click();
  await expect(aviso).toContainText("Le han añadido documentos: ahora tiene 1.");
  await expect(dialogo(p)).toContainText("documento");
  await captura(p, "AE04", "-c-con-un-documento-nuevo");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Auditoría 2014_Interna eliminada.");
});

test(titulo("AE05"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id } = await nuevaAuditoria(p, url, 2015);
  await p.goto(`${url}/nc/auditorias/${id}/documentos`);
  await expect(p.getByText("Todavía no tiene documentos.")).toBeVisible();
  await expect(p.getByText("Auditoría interna, del 02/03/2015 al 06/03/2015")).toBeVisible();
  await boton(p, "Añadir documento").click();
  await expect(campo(p, "De")).toHaveCount(0);
  await campo(p, "Fichero").setInputFiles(fichero("Informe del auditor.pdf", "Un informe"));
  await expect(campo(p, "Título")).toHaveValue("Informe del auditor");
  const { archivo } = await (await grabar(p)).json();
  await expect(hecho(p)).toHaveText("Documento añadido.");
  const ruta = join(anexos, "auditorias", "2015_Interna", archivo);
  expect(readFileSync(ruta, "utf8")).toBe("Un informe");
  await captura(p, "AE05", "-a-anadido");

  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("Otro.pdf"));
  await campo(p, "Título").fill("INFORME DEL AUDITOR");
  await boton(p, "Grabar").click();
  await expect(campo(p, "Título")).toHaveAccessibleDescription(
    "Ya hay otro documento con ese título en la auditoría",
  );
  await boton(p, "Cancelar").click();
  await boton(p, "Salir sin grabar").click();

  await boton(p, "Cambiar el título de Informe del auditor").click();
  await campo(p, "Título").fill("Informe final");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Título cambiado.");
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    boton(p, "Informe final").click(),
  ]);
  expect(descarga.suggestedFilename()).toBe(archivo);
  await boton(p, "Eliminar Informe final").click();
  await expect(dialogo(p)).toContainText(
    "Se elimina también el fichero, salvo que lo use otro documento. No se puede deshacer.",
  );
  await captura(p, "AE05", "-b-pregunta");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Documento eliminado.");
  expect(existsSync(ruta)).toBe(false);
});

test(titulo("AE06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await nuevaAuditoria(p, url, 2016);
  await p.goto(`${url}/nc/auditorias?anio=2016`);
  await p.getByRole("link", { name: "Añadir una no conformidad a 2016_Interna" }).click();
  await expect(campo(p, "Auditoría")).toBeDisabled();
  await campo(p, "Fecha de apertura").fill("");
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Faltan 8 datos:");
  await expect(resumen(p).getByRole("listitem")).toHaveText([
    "Elija el tipo",
    "Escriba la descripción",
    "Escriba la causa raíz",
    "Elija o escriba el punto de la norma",
    "Elija el responsable de la implantación",
    "Ponga la fecha de apertura",
    "Diga si requiere acciones correctivas",
    "Diga si requiere control de eficacia",
  ]);
  await captura(p, "AE06", "-a-lo-que-falta");
  await resumen(p).getByRole("link", { name: "Diga si requiere control de eficacia" }).click();
  await expect(respuesta(p, REQUIERE_CONTROL, "Sí")).toBeFocused();

  await campo(p, "Tipo").selectOption({ label: "Observación" });
  await campo(p, "Descripción").fill("Registro de prueba sin firmar.");
  await campo(p, "Causa raíz y análisis").fill("Nadie lo revisa.");
  await campo(p, "Fecha de apertura").fill(dia());
  await campo(p, "Punto de la norma").selectOption({ label: "Otro: escribirlo" });
  await expect(campo(p, "Punto de la norma nuevo")).toBeFocused();
  // Con «Otro» elegido, lo que falta es lo que hay que escribir.
  await boton(p, "Grabar").click();
  await resumen(p)
    .getByRole("link", { name: /punto de la norma/ })
    .click();
  await expect(campo(p, "Punto de la norma nuevo")).toBeFocused();
  await campo(p, "Punto de la norma nuevo").fill("9.9.1 [7.7]");
  await campo(p, "Responsable de la implantación").selectOption("Persona Prueba03");
  await respuesta(p, REQUIERE_ACCIONES, "Sí").check();
  await respuesta(p, REQUIERE_CONTROL, "No").check();
  await campo(p, "Motivo de que no lo requiera").fill("No se repite.");
  await captura(p.locator("main"), "AE06", "-b-relleno");
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toHaveText(
    "Creada: observación 1 de 2016_Interna «9.9.1 [7.7]» se ha añadido a la lista de puntos de la norma.",
  );
  await expect(hecho(p)).toBeFocused();
  await expect(p).toHaveURL(/\/nc\/nc-auditoria\/\d+$/);
  await expect(estado(p)).toHaveText("Registrada");
  await captura(p, "AE06", "-c-ficha");

  // Desde el menú se elige la auditoría, y el punto nuevo ya se ofrece.
  await p.getByRole("navigation").getByRole("link", { name: "Nueva NC de auditoría" }).click();
  // Se deja una recién creada sin acciones: no se avisa a Calidad, y se dice.
  await boton(p, "Entendido").click();
  await expect(campo(p, "Auditoría")).toBeEnabled();
  await campo(p, "Punto de la norma").selectOption("9.9.1 [7.7]");
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Elija la auditoría");
});

test(titulo("AE07"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2017);
  await nuevaNcDe(p, auditoria, { tipo: "OB" });
  const { id } = await nuevaNcDe(p, auditoria);
  await abrirNc(p, url, id);
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(p.getByRole("form")).toBeFocused();
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toHaveText("No hay cambios que guardar.");
  await expect(campo(p, "Tipo")).toHaveAccessibleDescription("Si lo cambia, conserva su número.");
  await campo(p, "Tipo").selectOption({ label: "Observación" });
  await boton(p, "Grabar").click();
  const repetida = "Ya existe la observación 1 en esta auditoría. No se ha guardado nada.";
  await expect(dialogo(p)).toContainText(`${repetida} Puede cambiar el tipo con el siguiente`);
  await expect(boton(p, "No grabar")).toBeFocused();
  await captura(p, "AE07", "-a-numero-repetido");
  await p.keyboard.press("Escape");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(p.locator(":focus")).toHaveText(repetida);
  await expect(campo(p, "Tipo")).toHaveValue("OB");
  await campo(p, "Tipo").selectOption({ label: "Oportunidad de mejora" });
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toHaveText("Grabada: oportunidad de mejora 1 de 2017_Interna");
  await expect(p.getByRole("heading", { level: 1 })).toHaveText("2017_Interna · 1");

  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await respuesta(p, REQUIERE_ACCIONES, "No").check();
  await expect(p.getByText("Al grabar quedará cerrada en su fecha de apertura.")).toBeVisible();
  await expect(respuesta(p, REQUIERE_CONTROL, "Sí")).toBeDisabled();
  await expect(respuesta(p, REQUIERE_CONTROL, "No")).toBeChecked();
  // Al volver, el control sigue como estaba.
  await respuesta(p, REQUIERE_ACCIONES, "Sí").check();
  await expect(campo(p, CONTROL)).toHaveValue("Revisar un lote.");
  await respuesta(p, REQUIERE_ACCIONES, "No").check();
  await campo(p, "Motivo de que no requiera acciones correctivas").fill("Se arregló.");
  await campo(p, "Motivo de que no lo requiera").fill("Se comprobó.");
  await captura(p.locator("main"), "AE07", "-b-no-requiere");
  await boton(p, "Grabar").click();
  await expect(dialogo(p)).toHaveAccessibleName("Había un control de eficacia ya descrito");
  await captura(p, "AE07", "-c-pregunta");
  await boton(p, "Guardar y perderlo").click();
  await expect(hecho(p)).toContainText("Queda cerrada en su fecha de apertura.");
  await expect(estado(p)).toHaveText("Cerrada");

  // Se confirma otro número, con lo demás que se ha escrito. Mientras tanto, alguien toma el que se enseñaba.
  const { id: tercera } = await nuevaNcDe(p, auditoria);
  // El fichero de su documento ya no está: se graba igual y se dice.
  const archivo = await p.evaluate(async (ruta) => {
    const datos = new FormData();
    datos.set("titulo", "Acta");
    datos.set("fichero", new File(["Un acta inventada"], "acta.pdf"));
    return (await (await fetch(ruta, { method: "POST", body: datos })).json()).archivo;
  }, `/nc/api/nc-auditoria/${tercera}/documentos`);
  rmSync(join(anexos, "auditorias", "2017_Interna", "NC01", archivo));
  await p.goto(`${url}/nc/nc-auditoria/${tercera}/editar`);
  await campo(p, "Tipo").selectOption({ label: "Observación" });
  await campo(p, "Descripción").fill("Lo que no se pierde.");
  await boton(p, "Grabar").click();
  await expect(boton(p, "Grabar con el número 2")).toBeVisible();
  await nuevaNcDe(p, auditoria, { tipo: "OB" });
  await boton(p, "Grabar con el número 2").click();
  await expect(dialogo(p)).toContainText("y el siguiente número libre ya no es el 2.");
  await expect(boton(p, "No grabar")).toBeFocused();
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await captura(p, "AE07", "-e-ofrece-otro-390");
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "AE07", "-f-ofrece-otro-oscuro");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await expect(hecho(p)).toHaveText(
    "Grabada: observación 3 de 2017_InternaEstos documentos se conservan, pero no se ha encontrado su fichero en la carpeta de anexos: Acta.",
  );
  await expect(hecho(p)).toBeFocused();
  await captura(p, "AE07", "-g-aviso-390-oscuro");
  await p.emulateMedia({ colorScheme: "light" });
  await captura(p, "AE07", "-h-aviso-390");
  await expect(p.locator("main")).toContainText("Lo que no se pierde.");

  // La 1 de la semilla tiene documentos.
  await p.goto(`${url}/nc/nc-auditoria/1/editar`);
  await expect(campo(p, "Tipo")).toBeEnabled();
  await captura(p, "AE07", "-d-con-documentos");
});

test(titulo("AE08"), async ({ page: p, context, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2018);
  const { id } = await nuevaNcDe(p, auditoria);
  await p.goto(`${url}/nc/nc-auditoria/${id}/editar`);
  await campo(p, "Descripción").fill("Lo que escribo yo.");
  const otra = await context.newPage();
  await otra.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/`);
  const base = await otra.evaluate(
    async (ruta) => (await (await fetch(ruta)).json()).valores,
    `/nc/api/nc-auditoria/${id}/edicion`,
  );
  const valores = { ...base, descripcion: "Lo de la otra persona.", tipo: "OP" };
  await pedir(otra, "PUT", `/${id}`, { base, valores }, "nc-auditoria");
  await otra.close();

  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText(
    /No se ha grabado: Persona Prueba05 ha cambiado esta no conformidad a las \d\d:\d\d\./,
  );
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribo yo.");
  await captura(p, "AE08", "-a-conflicto");
  await boton(p, TRAER).click();
  await expect(p.locator(":focus")).toContainText("Ya tiene los cambios de Persona Prueba05.");
  await expect(p.locator(":focus")).toContainText(
    "Tipo: lo ha cambiado a «Oportunidad de mejora».",
  );
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribo yo.");
  await expect(p.getByText("Lo de la otra persona.")).toBeVisible();
  await captura(p.locator("main"), "AE08", "-b-traidos");
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toHaveText("Grabada: oportunidad de mejora 1 de 2018_Interna");
  await expect(p.locator("main")).toContainText("Lo que escribo yo.");
});

test(titulo("AE09"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2019);
  // El responsable, escrito a mano: se propone aunque no esté entre los de Calidad.
  const { id } = await nuevaNcDe(p, auditoria, { responsable: "Persona Prueba99" });
  await abrirNc(p, url, id, ACCIONES);
  await boton(p, "Añadir acción").click();
  await expect(campo(p, "Responsable")).toHaveValue("Persona Prueba99");
  await campo(p, "Acción correctiva").fill("Corregir el registro");
  await campo(p, "Responsable").selectOption("");
  await boton(p, "Grabar").click();
  await expect(campo(p, "Responsable")).toHaveAccessibleDescription("Elija el responsable");
  await campo(p, "Responsable").selectOption("Persona Prueba99");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Acción grabada.");
  await expect(estado(p)).toHaveText("Acciones sin tareas");

  await boton(p, "Añadir una tarea a la acción 1").click();
  await campo(p, "Tarea").fill("Revisar el registro");
  await campo(p, "Inicio").fill(dia(-5));
  await campo(p, "Fin previsto").fill(dia(5));
  await grabar(p);
  await expect(panel(p).getByRole("row", { name: /Revisar el registro/ })).toContainText(
    "Persona Prueba99",
  );
  await expect(panel(p).getByRole("button", { name: /^Eliminar/ })).toHaveCount(2);
  await captura(p, "AE09", "-a-accion-y-tarea");
  await boton(p, "Editar la acción 1").click();
  await campo(p, "Acción correctiva").fill("Corregir el registro a mano");
  await campo(p, "Responsable").selectOption("Otra persona: escribir su nombre");
  const escrito = campo(p, "Nombre del responsable");
  await expect(escrito).toBeFocused();
  await escrito.fill("x".repeat(256));
  await boton(p, "Grabar").click();
  await expect(escrito).toHaveAccessibleDescription("No puede pasar de 255 caracteres");
  await expect(escrito).toBeFocused();
  await captura(p, "AE09", "-d-escrito");
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "AE09", "-e-escrito-390-oscuro");
  await p.emulateMedia({ colorScheme: "light" });
  await p.setViewportSize({ width: 1366, height: 768 });
  await escrito.fill("Empresa de prueba");
  await grabar(p);
  await expect(panel(p).getByRole("article")).toContainText("Empresa de prueba");
  await expect(panel(p)).toContainText("Corregir el registro a mano");

  await boton(p, "Editar la tarea 1.1").click();
  await campo(p, "Fin previsto").fill(dia(12));
  await campo(p, "Motivo de la replanificación").fill("Falta un equipo.");
  await campo(p, "Fin real").fill(dia());
  await boton(p, "Grabar").click();
  await expect(campo(p, "Evidencia")).toHaveAccessibleDescription(/Adjunte la evidencia/);
  await campo(p, "Evidencia").setInputFiles(fichero("Registro firmado.pdf"));
  await captura(p, "AE09", "-b-evidencia");
  await grabar(p);
  await expect(hecho(p)).toContainText("Cerrada Pendiente de control de eficacia");
  await pestana(p, "Replanificaciones (1)").click();
  await expect(panel(p)).toContainText("Falta un equipo.");
  await pestana(p, "Documentos (1)").click();
  await expect(panel(p).locator("tbody tr")).toContainText(["Registro firmado"]);
  const archivo = await panel(p).locator('td[data-l="Fichero"]').textContent();
  expect(
    existsSync(join(anexos, "auditorias", "2019_Interna", "NC01", "AR01", archivo ?? "")),
  ).toBe(true);
  await boton(p, "Cambiar el título de Registro firmado").click();
  await campo(p, "Título").fill("Registro con las firmas");
  await grabar(p);
  await expect(panel(p).locator("tbody tr")).toContainText(["Registro con las firmas"]);
  // De los dos de la tarea, uno se puede eliminar.
  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("De más.pdf"));
  await campo(p, "De").selectOption({ label: "Tarea 1.1. Revisar el registro" });
  await grabar(p);
  await boton(p, "Eliminar De más").click();
  await grabar(p, "Eliminar");
  await expect(panel(p).locator("tbody tr")).toHaveText([/Registro con las firmas/]);

  // El historial de la acción y el de la tarea, cada uno con lo suyo.
  await pestana(p, ACCIONES).click();
  for (const detalle of [/^Notas e historial/, /^Notas, documentos e historial/]) {
    await panel(p).getByRole("button", { name: detalle }).click();
  }
  for (const cambio of ["Alta de Acción Correctiva", "Alta de Acción Realizada"]) {
    await expect(panel(p).locator(".historial b").getByText(cambio)).toBeVisible();
  }

  await pestana(p, CONTROL).click();
  await campo(p, "Fecha del control").fill(dia());
  await campo(p, "Sí").check();
  await campo(p, "Resultado").fill("Todo firmado.");
  await grabar(p);
  await expect(hecho(p)).toContainText("La no conformidad pasa a estar cerrada");
  await expect(estado(p)).toHaveText("Cerrada");
  await captura(p, "AE09", "-c-cerrada");
});

test(titulo("AE14"), async ({ page: p, servidorConBase: { anexos }, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2018);
  const { id } = await nuevaNcDe(p, auditoria);
  await abrirNc(p, url, id, ACCIONES);
  await boton(p, "Añadir acción").click();
  await campo(p, "Acción correctiva").fill("Corregir el registro");
  await grabar(p);
  for (const [tarea, evidencia] of [
    ["Revisar", "Registro uno.pdf"],
    ["Firmar", "Registro dos.pdf"],
  ] as const) {
    await boton(p, "Añadir una tarea a la acción 1").click();
    await campo(p, "Tarea").fill(tarea);
    await campo(p, "Inicio").fill(dia(-5));
    await campo(p, "Fin previsto").fill(dia(5));
    await campo(p, "Fin real").fill(dia());
    await campo(p, "Evidencia").setInputFiles(fichero(evidencia));
    await grabar(p);
    await expect(panel(p).getByRole("row", { name: new RegExp(tarea) })).toBeVisible();
  }
  const carpeta = join(anexos, "auditorias", "2018_Interna", "NC01");
  const suyos = (...donde: string[]) =>
    existsSync(join(carpeta, ...donde))
      ? readdirSync(join(carpeta, ...donde)).filter((f) => f.endsWith(".pdf"))
      : [];
  expect([suyos("AR01").length, suyos("AR02").length, suyos().length]).toEqual([1, 1, 0]);

  await boton(p, "Eliminar la tarea 1.1").click();
  await expect(dialogo(p)).toContainText("Su documento se conserva en «Documentos».");
  await captura(p, "AE14", "-a-pregunta");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toContainText("Tarea eliminada.");
  await expect(panel(p).getByRole("row", { name: /Revisar/ })).toHaveCount(0);
  expect([suyos("AR01").length, suyos("AR02").length, suyos().length]).toEqual([0, 1, 1]);

  await boton(p, "Eliminar la acción 1").click();
  await expect(dialogo(p)).toContainText("Se elimina junto con su tarea.");
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toContainText("Acción eliminada.");
  await expect(panel(p)).toContainText("No tiene acciones correctivas.");
  expect([suyos("AR02").length, suyos().length]).toEqual([0, 2]);
  await pestana(p, "Documentos (2)").click();
  await expect(panel(p).locator("tbody tr")).toHaveCount(2);
  await captura(p, "AE14", "-b-documentos-conservados");
});

test(titulo("AE10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2010);
  const { id } = await nuevaNcDe(p, auditoria);
  const accion = { accion: "Avisar a la oficina", responsable: "Persona Prueba03" };
  await pedir(p, "POST", `/${id}/acciones`, accion, "nc-auditoria");
  await p.goto(`${url}/nc/nc-auditoria/${id}/editar`);
  await respuesta(p, REQUIERE_ACCIONES, "No").check();
  await expect(p.getByText("se conserva, pero no se podrá cambiar.")).toBeVisible();
  await campo(p, "Motivo de que no requiera acciones correctivas").fill("Se arregló.");
  await campo(p, "Motivo de que no lo requiera").fill("Se comprobó.");
  await boton(p, "Grabar").click();
  await boton(p, "Guardar y perderlo").click();
  await expect(estado(p)).toHaveText("Cerrada");
  await pestana(p, ACCIONES).click();
  await expect(panel(p)).toContainText(
    "En «General» dice que no requiere acciones correctivas: no se pueden añadir ni cambiar.",
  );
  await expect(panel(p).getByRole("article")).toContainText("1. Avisar a la oficina");
  await expect(panel(p).getByRole("button", { name: /^(Añadir|Editar|Eliminar)/ })).toHaveCount(0);
  await captura(p, "AE10");
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "AE10", "-b-390-oscuro");
});

test(titulo("AE15"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2023);
  const { id } = await nuevaNcDe(p, auditoria);
  const accion = { accion: "Corregir", responsable: "Persona Prueba03" };
  await pedir(p, "POST", `/${id}/acciones`, accion, "nc-auditoria");
  await abrirNc(p, url, id, ACCIONES);
  await boton(p, "Añadir una tarea a la acción 1").click();
  await campo(p, "Tarea").fill("Revisar");
  for (const cuando of ["Inicio", "Fin previsto", "Fin real"]) await campo(p, cuando).fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("Registro.pdf"));
  await grabar(p);
  await pestana(p, "Documentos (1)").click();
  await boton(p, "Eliminar Registro").click();
  await boton(p, "Eliminar").click();
  const pregunta = p.getByRole("dialog", { name: "¿Seguir adelante?" });
  await expect(pregunta).toContainText("la tarea se queda sin ninguna y sigue terminada.");
  await expect(boton(p, "No seguir")).toBeFocused();
  await captura(p, "AE15", "-a-pregunta");
  await p.keyboard.press("Escape");
  await expect(p.locator(":focus")).toHaveText("No se ha guardado ningún cambio.");
  await expect(panel(p).locator("tbody tr")).toHaveCount(1);

  await boton(p, "Eliminar").click();
  await p.setViewportSize({ width: 390, height: 800 });
  await sinDesplazamiento(p, 390);
  await p.emulateMedia({ colorScheme: "dark" });
  await captura(p, "AE15", "-b-390-oscuro");
  await grabar(p, "Seguir");
  await expect(hecho(p)).toHaveText(/^Documento eliminado\./);
  await expect(panel(p)).toContainText("No tiene documentos.");
  await pestana(p, ACCIONES).click();
  await panel(p)
    .getByRole("button", { name: /^Notas.*historial/ })
    .last()
    .click();
  await expect(panel(p)).toContainText("Era la única evidencia de la tarea, ya terminada.");
});

test(titulo("AE16"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2009);
  const { id } = await nuevaNcDe(p, auditoria);
  const accion = { accion: "Corregir", responsable: "Persona Prueba03" };
  await pedir(p, "POST", `/${id}/acciones`, accion, "nc-auditoria");
  await abrirNc(p, url, id, ACCIONES);
  await boton(p, "Añadir una tarea a la acción 1").click();
  await campo(p, "Tarea").fill("Revisar");
  for (const cuando of ["Inicio", "Fin previsto", "Fin real"]) await campo(p, cuando).fill(dia());
  await campo(p, "Evidencia").setInputFiles(fichero("Registro.pdf"));
  await grabar(p);
  await pedir(p, "POST", `/${id}/borrado`, { motivo: "Repetida." }, "nc-auditoria");

  await abrirNc(p, url, id, "Notas");
  await campo(p, "Nota").fill("Lo que no se pierde.");
  await boton(p, "Grabar").click();
  const pregunta = p.getByRole("dialog", { name: "¿Seguir adelante?" });
  await expect(pregunta).toContainText("Esta no conformidad está borrada.");
  await captura(p, "AE16", "-a-pregunta");
  await boton(p, "No seguir").click();
  await expect(p.locator(":focus")).toHaveText("No se ha guardado ningún cambio.");
  await expect(campo(p, "Nota")).toHaveValue("Lo que no se pierde.");
  await boton(p, "Grabar").click();
  await expect(pregunta).toBeVisible();
  await grabar(p, "Seguir");
  await expect(hecho(p)).toHaveText("Nota guardada.");

  await pestana(p, ACCIONES).click();
  await expect(boton(p, "Editar la acción 1")).toBeDisabled();
  await expect(boton(p, "Editar la tarea 1.1")).toBeDisabled();
  await captura(p, "AE16", "-b-acciones");
  await boton(p, "Añadir acción").click();
  await campo(p, "Acción correctiva").fill("Avisar a la oficina");
  await boton(p, "Grabar").click();
  await expect(pregunta).toBeVisible();
  await grabar(p, "Seguir");
  await expect(panel(p)).toContainText("2. Avisar a la oficina");

  await pestana(p, "Documentos (1)").click();
  await p.setViewportSize({ width: 390, height: 800 });
  await p.emulateMedia({ colorScheme: "dark" });
  await sinDesplazamiento(p, 390);
  await captura(panel(p), "AE16", "-c-documentos-390-oscuro");
  await boton(p, "Eliminar Registro").click();
  await boton(p, "Eliminar").click();
  await expect(pregunta).toContainText("Esta no conformidad está borrada.");
  await boton(p, "Seguir").click();
  await expect(pregunta).toContainText("la tarea se queda sin ninguna y sigue terminada.");
  await grabar(p, "Seguir");
  await expect(panel(p)).toContainText("No tiene documentos.");
  await expect(estado(p)).toHaveText("Borrada");
  await boton(p, "Historial").click();
  await expect(p.getByRole("region", { name: /^Historial/ })).toContainText("Registrar Notas");
});

test(titulo("AE11"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2020);
  const { id } = await nuevaNcDe(p, auditoria);
  await abrirNc(p, url, id, "Notas");
  await campo(p, "Nota").fill("Avisar al laboratorio.");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Nota guardada.");
  await boton(p, "Eliminar la nota").click();
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Nota eliminada.");
  await expect(campo(p, "Nota")).toHaveValue("");

  await pestana(p, "Documentos").click();
  await expect(panel(p)).toContainText("Los de la auditoría están en «Auditorías».");
  await boton(p, "Añadir documento").click();
  await campo(p, "Fichero").setInputFiles(fichero("Foto.jpg"));
  await grabar(p);
  await expect(panel(p).locator("tbody tr")).toContainText(["No conformidad"]);
  await captura(p, "AE11", "-a-documentos");
  await boton(p, "Cambiar el título de Foto").click();
  await campo(p, "Título").fill("Foto del laboratorio");
  await grabar(p);
  await expect(hecho(p)).toHaveText("Título cambiado.");
  await boton(p, "Eliminar Foto del laboratorio").click();
  await grabar(p, "Eliminar");
  await expect(hecho(p)).toHaveText("Documento eliminado.");

  await boton(p, "Borrar").click();
  await expect(dialogo(p)).toHaveAccessibleName("¿Marcar 2020_Interna · 1 como borrada?");
  await campo(p, "Motivo").fill("Estaba repetida.");
  await grabar(p, "Marcar como borrada");
  await expect(estado(p)).toHaveText("Borrada");
  await expect(p.locator("main")).toContainText("Estaba repetida.");
  await expect(p.getByRole("link", { name: "Editar", exact: true })).toHaveCount(0);
  for (const nombre of [ACCIONES, CONTROL, "Notas", "Documentos"]) {
    await pestana(p, nombre).click();
    await expect(panel(p).getByText(/Está borrada/)).toBeVisible();
  }
  await captura(p, "AE11", "-b-borrada");
  await boton(p, "Habilitar").click();
  await Promise.all([
    p.waitForResponse((r) => r.request().method() === "DELETE"),
    dialogo(p).getByRole("button", { name: "Habilitar" }).click(),
  ]);
  await expect(estado(p)).toHaveText("Registrada");
});

test(titulo("AE12"), async ({ page: p, abrirConBase }) => {
  const actuando = await abrirConBase(como("actuar"));
  await p.goto(`${actuando.url}/nc/nueva-auditoria`);
  await enVentana(p, "Tipo").selectOption("Interna");
  await enVentana(p, "Fecha de inicio").fill("2021-03-02");
  await enVentana(p, "Fecha final").fill("2021-03-06");
  const creada = await grabar(p);
  expect(await creada.request().headerValue("x-confirmar-actuar")).toBe("1");
  await captura(p, "AE12", "-a-actuando");

  const viendo = await abrirConBase(como("ver"));
  const enviadas = escrituras(p);
  const porQue = "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.";
  await p.goto(`${viendo.url}/nc/auditorias`);
  await boton(p, "Editar 2021_Interna").click();
  await enVentana(p, "Fecha final").fill("2021-03-07");
  await expect(boton(p, "Grabar")).toHaveAccessibleDescription(porQue);
  await boton(p, "Grabar").click({ force: true });
  await captura(p, "AE12", "-b-viendo");
  await boton(p, "Cancelar").click();
  await boton(p, "Salir sin grabar").click();
  await boton(p, "Eliminar 2021_Interna").click();
  await expect(boton(p, "Eliminar")).toHaveAttribute("aria-disabled", "true");
  await boton(p, "Cancelar").click();
  await p.goto(`${viendo.url}/nc/nueva-nc-auditoria`);
  await expect(boton(p, "Grabar")).toHaveAttribute("aria-disabled", "true");
  await p.goto(`${viendo.url}/nc/nc-auditoria/1/editar`);
  await expect(boton(p, "Grabar")).toHaveAttribute("aria-disabled", "true");
  expect(enviadas).toHaveLength(0);

  const tecnico = await abrirConBase(TECNICO);
  for (const ruta of [
    "nueva-auditoria",
    "nueva-nc-auditoria",
    "auditorias/1/documentos",
    "nc-auditoria/1/editar",
  ]) {
    await p.goto(`${tecnico.url}/nc/${ruta}`);
    await expect(p.getByRole("alert")).toHaveText(
      "Las auditorías solo las ven Calidad y los administradores.",
    );
  }
  await captura(p, "AE12", "-c-tecnico");
});

test(titulo("AE13"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2022);
  const { id } = await nuevaNcDe(p, auditoria);
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 800 });
    await p.goto(`${url}/nc/auditorias`);
    await expect(fila(p, "2022_Interna")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-a-lista`);
    await boton(p, "Editar 2022_Interna").press("Enter");
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-b-ventana`);
    await p.keyboard.press("Escape");
    await expect(boton(p, "Editar 2022_Interna")).toBeFocused();
    await p.goto(`${url}/nc/auditorias/1/documentos`);
    await expect(boton(p, "Añadir documento")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-c-documentos`);
    await p.goto(`${url}/nc/nc-auditoria/${id}/editar`);
    await expect(p.getByRole("form")).toBeFocused();
    await recorrerHastaGrabar(p);
    await sinDesplazamiento(p, ancho);
    await captura(p.locator("main"), "AE13", `-${ancho}-d-edicion`);
    await abrirNc(p, url, 1);
    for (const nombre of [ACCIONES, CONTROL, "Notas", "Documentos"]) {
      await pestana(p, nombre).click();
      await sinDesplazamiento(p, ancho);
      await captura(p, "AE13", `-${ancho}-e-${nombre.split(" ")[0]}`);
    }
  }

  // Sin respuesta, lo escrito sigue y se puede volver a grabar.
  await p.goto(`${url}/nc/nueva-nc-auditoria?auditoria=${auditoria}`);
  await campo(p, "Tipo").selectOption({ label: "Observación" });
  await campo(p, "Descripción").fill("No se pierde.");
  await campo(p, "Causa raíz y análisis").fill("Causa.");
  await campo(p, "Punto de la norma").selectOption("Punto de prueba 1");
  await campo(p, "Responsable de la implantación").selectOption("Persona Prueba03");
  await respuesta(p, REQUIERE_ACCIONES, "Sí").check();
  await respuesta(p, REQUIERE_CONTROL, "Sí").check();
  await p.route("**/api/auditorias/*/nc", (r) => r.abort());
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText("No ha llegado la respuesta del servidor.");
  await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
  await captura(p, "AE13", "-f-sin-respuesta");
  await p.unroute("**/api/auditorias/*/nc");
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toHaveText("Creada: observación 1 de 2022_Interna");
});
