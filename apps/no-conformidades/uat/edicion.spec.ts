import { expect, type Page, type Request } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import {
  boton,
  buscar,
  campo,
  dialogo,
  elegido,
  recorrerHastaGrabar,
  resumen,
  sinDesplazamiento,
} from "./formulario.js";

// Las no conformidades son las de la semilla; cada caso cambia las suyas.
const test = conBasePropia();
const de = (sub: string, permiso = "EsUsuarioCalidad") => ({
  permisos: { [permiso]: true },
  cambios: { sub, nombre: `Persona Prueba0${sub}` },
});
const CALIDAD = de("3");
const OTRA = de("4");

const formulario = (p: Page) => p.getByRole("form", { name: /^Datos generales de / });
const codigo = (p: Page, texto: string) => p.getByRole("heading", { level: 1, name: texto });
const esEdicion = (r: Request) => r.method() === "PUT";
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
/** Otra persona la cambia en medio, por la API. */
async function cambiarPor(p: Page, url: string, id: number, cambios: object) {
  const ruta = `${url}/nc/api/nc-proyecto/${id}`;
  const { valores } = await (await p.request.get(`${ruta}/edicion`)).json();
  const respuesta = await p.request.put(ruta, {
    headers: { "sec-fetch-site": "same-origin" },
    data: { base: valores, valores: { ...valores, ...cambios } },
  });
  expect(respuesta.status()).toBe(200);
}

test(titulo("EA01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await p.getByRole("link", { name: "NC0004", exact: true }).click();
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(formulario(p)).toBeFocused();
  await expect(p.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await expect(elegido(p)).toContainText("PRUEBA UNO (EXP-PRUEBA-01)");
  await expect(campo(p, "Descripción")).toHaveValue("Descripción de prueba de la NC 4.");
  let enviadas = 0;
  p.on("request", (r) => {
    if (esEdicion(r)) enviadas++;
  });
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toHaveText("No hay cambios que guardar.");
  expect(enviadas).toBe(0);
  await captura(p, "EA01", "-a-sin-cambios");

  await buscar(p, "dos");
  await expect(elegido(p)).toContainText("PRUEBA DOS (EXP-PRUEBA-02)");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba04");
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba02");
  await campo(p, "Descripción").fill("Descripción editada.");
  await campo(p, "Vehículo").fill("Vehículo de prueba");
  await captura(p.locator("main"), "EA01", "-b-relleno");
  await boton(p, "Grabar").click();
  await guardada(p, 4, "NC0004");
  expect(enviadas).toBe(1);
  for (const texto of ["PRUEBA DOS (EXP-PRUEBA-02)", "Persona Prueba04", "Vehículo de prueba"]) {
    await expect(p.getByRole("tabpanel")).toContainText(texto);
  }
  await expect(p.locator("main")).toContainText("Descripción editada.");
  await captura(p, "EA01", "-c-ficha");
  await p.getByRole("link", { name: "Volver a los resultados" }).click();
  await expect(p).toHaveURL(/estado=todos/);
  await expect(p.getByRole("row", { name: /NC0004/ })).toContainText("Descripción editada.");
});

test(titulo("EA02"), async ({ page: p, abrirConBase, enLaBase }) => {
  await enLaBase(`UPDATE noconformidades_legacy.tbnoconformidades
    SET responsablecalidad = NULL, motivonorequierecontroleficacia = NULL,
      entidadresponsable = 'Entidad antigua', responsabletelefonica = 'antiguo09'
    WHERE idnoconformidad = 8`);
  const { url } = await abrirConBase(CALIDAD);
  await abrir(p, url, 8);
  const aviso = p.getByRole("region", {
    name: "A esta no conformidad le faltan datos que ahora son obligatorios:",
  });
  const mensaje = "Escriba el motivo de que no requiera control de eficacia";
  await expect(aviso.getByRole("listitem")).toHaveText([mensaje]);
  await expect(p.locator("main .note.red, main .err")).toHaveCount(0);
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba03");
  await expect(campo(p, "Responsable de Calidad")).toHaveAccessibleDescription(/se propone el del/);
  await expect(campo(p, "Entidad responsable")).toHaveValue("Entidad antigua");
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("antiguo09");
  await captura(p.locator("main"), "EA02", "-a-en-calma");
  // El responsable propuesto no lo ha escrito nadie: no hay nada que perder.
  await boton(p, "Cancelar").click();
  await expect(codigo(p, "NC0008")).toBeVisible();
  await expect(p).toHaveURL(/\/nc\/proyecto\/8$/);

  await abrir(p, url, 8);
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Falta un dato:");
  await expect(aviso).toHaveCount(0);
  const motivo = campo(p, "Motivo de que no lo requiera");
  await expect(motivo).toHaveAccessibleDescription(mensaje);
  await captura(p, "EA02", "-b-al-grabar");
  await resumen(p).getByRole("link", { name: mensaje }).click();
  await expect(motivo).toBeFocused();
  await motivo.fill("Motivo de la UAT.");
  await boton(p, "Grabar").click();
  await guardada(p, 8, "NC0008");
  await captura(p, "EA02", "-c-ficha");
  expect(
    await enLaBase(`SELECT responsablecalidad, entidadresponsable, responsabletelefonica,
        motivonorequierecontroleficacia
      FROM noconformidades_legacy.tbnoconformidades WHERE idnoconformidad = 8`),
  ).toEqual([
    {
      responsablecalidad: "Persona Prueba03",
      entidadresponsable: "Entidad antigua",
      responsabletelefonica: "antiguo09",
      motivonorequierecontroleficacia: "Motivo de la UAT.",
    },
  ]);

  // Sin jefe de proyecto: también se propone el del expediente, y tampoco lo ha escrito nadie.
  await enLaBase(`UPDATE noconformidades_legacy.tbnoconformidades
    SET responsabletelefonica = NULL WHERE idnoconformidad = 8`);
  await abrir(p, url, 8);
  const jefe = campo(p, "Jefe de proyecto");
  await expect(jefe).toHaveValue("prueba01");
  await expect(jefe).toHaveAccessibleDescription(/No tenía: se propone el del expediente/);
  await captura(p.locator("main"), "EA02", "-d-jefe-propuesto");
  await boton(p, "Cancelar").click();
  await expect(codigo(p, "NC0008")).toBeVisible();
  await abrir(p, url, 8);
  await campo(p, "Vehículo").fill("Vehículo de la UAT");
  await boton(p, "Grabar").click();
  await guardada(p, 8, "NC0008");
  expect(
    await enLaBase(`SELECT responsabletelefonica, vehiculo
      FROM noconformidades_legacy.tbnoconformidades WHERE idnoconformidad = 8`),
  ).toEqual([{ responsabletelefonica: "prueba01", vehiculo: "Vehículo de la UAT" }]);
});

test(titulo("EA03"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const otra = (await abrirConBase(OTRA)).url;
  await abrir(p, url, 5);
  await campo(p, "Descripción").fill("Lo que escribo yo.");
  await cambiarPor(p, otra, 5, { descripcion: "Lo que escribe la otra persona.", idTipo: 2 });
  await boton(p, "Grabar").click();
  const conflicto = p.getByRole("alert");
  await expect(conflicto).toContainText(
    /No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad a las \d{2}:\d{2}\./,
  );
  await expect(p.locator(":focus")).toContainText("No se ha grabado");
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribo yo.");
  await captura(p, "EA03", "-a-conflicto");

  const traer = boton(p, "Traer los cambios y conservar lo mío");
  await traer.click();
  await expect(p.locator(":focus")).toContainText("Ya tiene los cambios de Persona Prueba04.");
  await expect(p.locator(":focus")).toContainText(
    "Tipología: lo ha cambiado a «Tipo de prueba 2». Usted no lo había tocado",
  );
  await expect(p.locator(":focus")).toContainText("Descripción: lo han cambiado las dos personas.");
  await expect(campo(p, "Tipología")).toHaveValue("2");
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribo yo.");
  await expect(p.getByText("Lo que ha escrito Persona Prueba04:")).toBeVisible();
  await expect(p.getByText("Lo que escribe la otra persona.")).toBeVisible();
  await captura(p.locator("main"), "EA03", "-b-traidos");

  // Otro conflicto, con el anterior sin resolver.
  await cambiarPor(p, otra, 5, { vehiculo: "Vehículo de la otra" });
  await boton(p, "Grabar").click();
  await traer.click();
  await expect(p.locator(":focus")).toContainText("Vehículo: lo ha cambiado a «Vehículo de la");
  await expect(campo(p, "Vehículo")).toHaveValue("Vehículo de la otra");
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribo yo.");
  await boton(p, "Usar este texto").click();
  await expect(campo(p, "Descripción")).toBeFocused();
  await expect(campo(p, "Descripción")).toHaveValue("Lo que escribe la otra persona.");
  await expect(p.getByText("Lo que ha escrito Persona Prueba04:")).toHaveCount(0);
  await captura(p, "EA03", "-c-segundo");
  await campo(p, "Descripción").fill("Lo de las dos.");
  await boton(p, "Grabar").click();
  await guardada(p, 5, "NC0005");
  for (const texto of ["Tipo de prueba 2", "Vehículo de la otra"]) {
    await expect(p.getByRole("tabpanel")).toContainText(texto);
  }
  await expect(p.locator("main")).toContainText("Lo de las dos.");
  await captura(p, "EA03", "-d-ficha");
});

test(titulo("EA04"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/16`);
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(formulario(p)).toContainText("Está vinculada a NC0007.");
  for (const etiqueta of [
    "Causa raíz y análisis",
    "Tipología",
    "Entidad responsable",
    "Jefe de proyecto",
    "Sí",
    "No",
    "Vehículo",
  ]) {
    await expect(campo(p, etiqueta)).toBeDisabled();
  }
  await expect(campo(p, "Jefe de proyecto")).toHaveAccessibleDescription(
    "Sale del expediente: cambia al elegir otro.",
  );
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba02");
  await buscar(p, "uno");
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba01");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba03");
  await campo(p, "Descripción").fill("Descripción de la vinculada.");
  await captura(p.locator("main"), "EA04", "-a-formulario");
  await boton(p, "Grabar").click();
  await guardada(p, 16, "NC0016");
  await expect(p.getByRole("tabpanel")).toContainText("PRUEBA UNO (EXP-PRUEBA-01)");
  await captura(p, "EA04", "-b-ficha");

  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await formulario(p).getByRole("link", { name: "NC0007" }).click();
  await expect(codigo(p, "NC0007")).toBeVisible();
});

test(titulo("EA05"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const texto = "Está borrada. Para cambiarla, primero hay que habilitarla.";
  await p.goto(`${url}/nc/proyecto/15`);
  await expect(p.getByText(texto)).toBeVisible();
  await expect(p.getByRole("link", { name: "Editar", exact: true })).toHaveCount(0);
  await expect(p.getByRole("link", { name: "Alta NC vinculada" })).toHaveCount(1);
  await captura(p, "EA05", "-a-ficha");
  await p.goto(`${url}/nc/proyecto/15/editar`);
  await expect(p.getByText(texto)).toBeVisible();
  await expect(p.locator("main form")).toHaveCount(0);
  await captura(p, "EA05", "-b-edicion");
});

test(titulo("EA06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(de("1", "EsUsuarioTecnico"));
  await p.goto(`${url}/nc/proyecto/4`);
  await expect(codigo(p, "NC0004")).toBeVisible();
  await expect(p.getByRole("link", { name: "Editar", exact: true })).toHaveCount(0);
  await expect(p.getByRole("link", { name: "Alta NC vinculada" })).toHaveCount(0);
  await captura(p, "EA06", "-a-ficha");
  await p.goto(`${url}/nc/proyecto/4/editar`);
  await expect(p.getByRole("alert")).toHaveText(
    "Solo Calidad y los administradores cambian no conformidades.",
  );
  await captura(p, "EA06", "-b-edicion");
  await p.goto(`${url}/nc/proyecto/4/vinculada`);
  await expect(p.getByRole("alert")).toHaveText(
    "Solo Calidad y los administradores dan de alta no conformidades.",
  );
  await expect(p.locator("main form")).toHaveCount(0);
});

test(titulo("EA07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(de("5", "EsUsuarioAdministrador"));
  const motivo = campo(p, "Motivo de que no lo requiera");
  const plan = campo(p, "Control de eficacia");
  await abrir(p, url, 9);
  // Al cambiar no se pregunta: el plan solo se oculta.
  await campo(p, "No").check();
  await expect(dialogo(p)).toHaveCount(0);
  await campo(p, "Sí").check();
  await expect(plan).toHaveValue("Control de eficacia de prueba.");
  await campo(p, "No").check();
  await motivo.fill("Ya no hace falta.");
  await boton(p, "Grabar").click();
  await expect(dialogo(p)).toHaveAccessibleName("Había un control de eficacia ya descrito");
  await expect(dialogo(p)).toContainText("¿Desea guardar y perder ese dato?");
  await expect(dialogo(p).getByRole("button", { name: "No guardar" })).toBeFocused();
  await captura(p, "EA07", "-a-pregunta");
  await p.keyboard.press("Enter");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(motivo).toHaveValue("Ya no hace falta.");
  await boton(p, "Grabar").click();
  await dialogo(p).getByRole("button", { name: "Guardar y perderlo" }).click();
  await guardada(p, 9, "NC0009");
  await expect(p.getByRole("tabpanel")).toContainText("Ya no hace falta.");
  await expect(p.getByRole("tab", { name: "Control de eficacia" })).toHaveCount(0);
  await captura(p, "EA07", "-b-sin-control");

  // Sin nada descrito no se pregunta, y al dejar de estar pendiente del control se cierra.
  await abrir(p, url, 12);
  await campo(p, "No").check();
  await motivo.fill("Motivo de la UAT.");
  await boton(p, "Grabar").click();
  await guardada(p, 12, "NC0012");
  await expect(p.getByText("La NC de proyecto pasa a estar cerrada")).toBeVisible();
  await captura(p, "EA07", "-c-cerrada");
  await p.getByRole("link", { name: "Editar", exact: true }).click();
  await campo(p, "Sí").click();
  await expect(dialogo(p)).toContainText("Ya existen motivos de No Requiere Control de Eficacia.");
  await dialogo(p).getByRole("button", { name: "Continuar" }).click();
  await boton(p, "Grabar").click();
  await guardada(p, 12, "NC0012");
  await expect(p.getByText("La NC de proyecto ha dejado de estar cerrada")).toBeVisible();
  await captura(p, "EA07", "-d-reabierta");
});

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

test(titulo("EA09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const otra = (await abrirConBase(OTRA)).url;
  for (const [ancho, alto] of [
    [390, 844],
    [768, 1024],
    [1366, 768],
  ] as const) {
    await p.setViewportSize({ width: ancho, height: alto });
    await abrir(p, url, 10);
    await sinDesplazamiento(p, ancho);
    await recorrerHastaGrabar(p);
    await captura(p, "EA09", `-${ancho}-a-barra`);
    await campo(p, "Causa raíz y análisis").fill("");
    await p.keyboard.press("Tab");
    await boton(p, "Grabar").press("Enter");
    await expect(resumen(p)).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await campo(p, "Causa raíz y análisis").fill(`Causa a ${ancho}.`);
    await cambiarPor(p, otra, 10, { causa: `Causa de la otra a ${ancho}.` });
    await boton(p, "Grabar").press("Enter");
    await boton(p, "Traer los cambios y conservar lo mío").press("Enter");
    await expect(boton(p, "Usar este texto")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p.locator("main"), "EA09", `-${ancho}-b-conflicto`);
    await recorrerHastaGrabar(p);
  }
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

test(titulo("EA11"), async ({ page: p, context, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await abrir(p, url, 11);
  const enviadas: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("informe.docx")) enviadas.push(r.url());
  });
  await campo(p, "Descripción").fill("Escrita sin conexión.");
  await context.setOffline(true);
  await boton(p, "Grabar").click();
  // `soft`: si no lo dice, interesa ver también si se envía solo.
  await expect
    .soft(p.getByRole("alert"))
    .toHaveText("No hay conexión. No se ha guardado ni enviado nada en este intento.");
  await captura(p, "EA11", "-a-sin-conexion");
  enviadas.length = 0;
  await context.setOffline(false);
  await p.waitForTimeout(2_000);
  expect.soft(enviadas).toEqual([]);
  await expect(campo(p, "Descripción")).toHaveValue("Escrita sin conexión.");
  await captura(p, "EA11", "-b-vuelve-la-conexion");
  await boton(p, "Grabar").click();
  await guardada(p, 11, "NC0011");
  expect(enviadas).toHaveLength(1);

  await context.setOffline(true);
  await boton(p, "Informe Word").click();
  await expect
    .soft(p.getByRole("alert"))
    .toHaveText("No se ha podido preparar el informe. Vuelva a intentarlo.");
  enviadas.length = 0;
  await context.setOffline(false);
  await p.waitForTimeout(2_000);
  expect(enviadas).toEqual([]);
});
