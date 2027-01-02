import { expect, type Page, type Request } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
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

// Los expedientes y las personas son los de la semilla. El código de cada alta se lee de la respuesta.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const ADMINISTRADOR = {
  permisos: { EsUsuarioAdministrador: true },
  cambios: { sub: "5", nombre: "Persona Prueba05" },
};
const TITULO = "Alta de no conformidad de proyecto";
const UNO = "PRUEBA UNO (EXP-PRUEBA-01)";
const _DOS = "PRUEBA DOS (EXP-PRUEBA-02)";

const cabecera = (p: Page) => p.getByRole("heading", { level: 1, name: TITULO });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
const esAlta = (r: Request) => r.method() === "POST" && r.url().endsWith("/api/nc-proyecto");

async function abrirAlta(p: Page, url: string) {
  await p.goto(`${url}/nc/nueva`);
  await expect(cabecera(p)).toBeVisible();
  await expect(campo(p, "Buscar expediente")).toBeVisible();
}
/** Lo obligatorio, con el primer expediente; falta decir si requiere control de eficacia. */
async function rellenar(p: Page, descripcion: string) {
  await buscar(p, "uno");
  await expect(elegido(p)).toContainText(UNO);
  await campo(p, "Descripción").fill(descripcion);
  await campo(p, "Causa raíz y análisis").fill("Causa de la UAT.");
  await campo(p, "Tipología").selectOption("Tipo de prueba 2");
  await campo(p, "Detectado por").selectOption("Proveedor");
  await campo(p, "Entidad responsable").selectOption("Subcontratista");
}
/** Graba y devuelve lo que se ha enviado y el código que ha dado el servidor. */
async function grabar(p: Page) {
  const [respuesta] = await Promise.all([
    p.waitForResponse((r) => esAlta(r.request())),
    boton(p, "Grabar").click(),
  ]);
  expect(respuesta.status()).toBe(201);
  const { id, codigo } = await respuesta.json();
  expect(codigo).toMatch(/^NC\d{4}$/);
  await expect(p).toHaveURL(new RegExp(`/nc/proyecto/${id}$`));
  await expect(p.getByRole("heading", { level: 1, name: codigo })).toBeVisible();
  return { codigo: codigo as string, peticion: respuesta.request() };
}
const registro = (p: Page, codigo: string) =>
  p.getByText(`Registro correcto de la NC de Proyecto ${codigo}`, { exact: true });

test(`${titulo("AL01")} [NC-038/dar-de-alta] [NC-053/elegir-el-expediente] [NC-211/generar-el-codigo]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await expect(p.getByRole("link", { name: "NC0016", exact: true })).toBeVisible();
  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await expect(cabecera(p)).toBeVisible();
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
  await expect(campo(p, "Fecha de apertura")).toHaveValue(hoy);
  await rellenar(p, "Alta con control de eficacia.");
  await campo(p, "Sí").check();
  await campo(p, "Fecha prevista del control de eficacia").fill("2099-01-10");
  await campo(p, "Control de eficacia").fill("Se revisará el siguiente envío.");
  await campo(p, "Vehículo").fill("Vehículo de prueba");
  await expect(p.getByText("Elegir o quitar riesgos asociados")).toBeVisible();
  await captura(p.locator("main"), "AL01", "-a-relleno");

  const { codigo, peticion } = await grabar(p);
  expect(peticion.postDataJSON()).toMatchObject({ detectadoPor: "Provedor", fechaApertura: hoy });
  expect(await peticion.headerValue("x-confirmar-actuar")).toBeNull();
  await expect(p.getByRole("status").filter({ has: registro(p, codigo) })).toBeFocused();
  await expect(p.locator("main")).toContainText("Alta con control de eficacia.");
  await expect(p.locator("main .badge").first()).toHaveText("Registrada");
  await captura(p, "AL01", "-b-ficha");
  await p.reload();
  await expect(p.getByRole("heading", { level: 1, name: codigo })).toBeVisible();
  await expect(registro(p, codigo)).toHaveCount(0);
  await p.getByRole("tab", { name: "Control de eficacia" }).click();
  await expect(p.getByLabel("En qué consiste")).toHaveValue("Se revisará el siguiente envío.");

  // La segunda, sin recargar: la lista ya cargada enseña la nueva al volver.
  await p.goto(`${url}/nc/proyecto?estado=todos`);
  await expect(p.getByRole("link", { name: codigo, exact: true })).toBeVisible();
  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await rellenar(p, "Segunda alta.");
  await campo(p, "Sí").check();
  const segunda = await grabar(p);
  await p.goBack();
  await expect(p.getByRole("link", { name: segunda.codigo, exact: true })).toBeVisible();
  await captura(p, "AL01", "-c-en-la-lista");
});

test(`${titulo("AL02")} [NC-055/indicar-si-requiere-control] [NC-064/escribir-el-motivo]`, async ({
  page: p,
  abrirConBase,
}) => {
  await abrirAlta(p, (await abrirConBase(ADMINISTRADOR)).url);
  await rellenar(p, "Alta sin control de eficacia.");
  const motivo = campo(p, "Motivo de que no lo requiera");
  await campo(p, "No").check();
  await motivo.fill("Se corrige en el momento.");
  await campo(p, "Sí").click();
  await expect(dialogo(p)).toContainText(
    "Ya existen motivos de No Requiere Control de Eficacia. Al cambiar a «Sí» se perderán. ¿Continuar?",
  );
  await captura(p, "AL02", "-a-pregunta-si");
  await dialogo(p).getByRole("button", { name: "Dejarlo como está" }).click();
  await expect(campo(p, "No")).toBeChecked();
  await expect(motivo).toHaveValue("Se corrige en el momento.");
  await campo(p, "Sí").click();
  await dialogo(p).getByRole("button", { name: "Continuar" }).click();
  await expect(campo(p, "Sí")).toBeChecked();
  await expect(motivo).toHaveCount(0);

  await campo(p, "Control de eficacia").fill("Un plan.");
  await campo(p, "No").click();
  await expect(dialogo(p)).toContainText("Al cambiar a «No» se perderán. ¿Continuar?");
  await captura(p, "AL02", "-b-pregunta-no");
  await p.keyboard.press("Escape");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(campo(p, "Control de eficacia")).toHaveValue("Un plan.");
  await campo(p, "No").click();
  await dialogo(p).getByRole("button", { name: "Continuar" }).click();
  await expect(motivo).toHaveValue("");
  await motivo.fill("No se repite.");

  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba01");
  await campo(p, "Jefe de proyecto").selectOption("");
  await expect(p.getByText("Falta, pero se puede grabar sin él.")).toBeVisible();
  await captura(p.locator("main"), "AL02", "-c-sin-jefe");
  const { peticion } = await grabar(p);
  expect(peticion.postDataJSON()).toMatchObject({
    requiereControlEficacia: "No",
    motivoNoRequiereControlEficacia: "No se repite.",
    controlEficacia: "",
  });
  await expect(p.getByRole("tabpanel")).toContainText("No se repite.");
  await captura(p, "AL02", "-d-ficha");
});

test(titulo("AL06"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const busqueda = p.getByRole("heading", { level: 1, name: "No conformidades de proyecto" });
  await p.goto(`${url}/nc/proyecto`);
  await expect(busqueda).toBeVisible();
  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await expect(campo(p, "Descripción")).toBeVisible();
  // Sin nada escrito, no pregunta.
  await boton(p, "Cancelar").click();
  await expect(busqueda).toBeVisible();

  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await campo(p, "Descripción").fill("Sin grabar.");
  await boton(p, "Cancelar").click();
  await expect(dialogo(p)).toHaveAccessibleName("Hay cambios sin grabar");
  await expect(dialogo(p)).toContainText("Si sale ahora, se pierde lo que ha escrito.");
  await expect(dialogo(p).getByRole("button", { name: "Seguir aquí" })).toBeFocused();
  await captura(p, "AL06", "-a-cancelar");
  await p.keyboard.press("Enter");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(boton(p, "Cancelar")).toBeFocused();
  await expect(campo(p, "Descripción")).toHaveValue("Sin grabar.");

  await p.goBack();
  await expect(dialogo(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(campo(p, "Descripción")).toHaveValue("Sin grabar.");
  await expect(p).toHaveURL(`${url}/nc/nueva`);

  // Al cerrar la pestaña pregunta el navegador.
  const [aviso] = await Promise.all([p.waitForEvent("dialog"), p.close({ runBeforeUnload: true })]);
  expect(aviso.type()).toBe("beforeunload");
  await aviso.dismiss();
  await expect(campo(p, "Descripción")).toHaveValue("Sin grabar.");

  await menu(p).getByRole("link", { name: "Seguimiento" }).first().click();
  await captura(p, "AL06", "-b-menu");
  await dialogo(p).getByRole("button", { name: "Salir sin grabar" }).click();
  await expect(p.getByRole("heading", { name: "Seguimiento de proyecto" })).toBeVisible();
});

test(titulo("AL07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase({
    permisos: { EsUsuarioTecnico: true },
    cambios: { sub: "1", nombre: "Persona Prueba01" },
  });
  await p.goto(`${url}/nc/nueva`);
  await expect(cabecera(p)).toBeVisible();
  await expect(p.getByRole("alert")).toHaveText(
    "Solo Calidad y los administradores dan de alta no conformidades.",
  );
  await expect(p.locator("main form")).toHaveCount(0);
  await captura(p, "AL07");
});

test(`${titulo("AL08")} [NC-214/anotar-los-cambios]`, async ({ page: p, abrirConBase }) => {
  const como = (modo: "ver" | "actuar") => ({
    ...CALIDAD,
    cambios: {
      ...CALIDAD.cambios,
      suplantacion: { actor_id_lanzadera: "5", actor_nombre: "Persona Prueba05", modo },
    },
  });
  await abrirAlta(p, (await abrirConBase(como("actuar"))).url);
  await rellenar(p, "Alta en nombre de otra persona.");
  await campo(p, "Sí").check();
  const { peticion, codigo } = await grabar(p);
  expect(await peticion.headerValue("x-confirmar-actuar")).toBe("1");
  await expect(registro(p, codigo)).toBeVisible();
  await expect(p.locator(".vtop")).toContainText("Persona Prueba05");
  await p.getByRole("button", { name: "Historial", exact: true }).click();
  const historial = p.getByRole("region", { name: "Historial de la no conformidad" });
  await expect(historial.getByRole("listitem").first()).toContainText("Persona Prueba05");
  await captura(p, "AL08", "-a-actuando");

  await abrirAlta(p, (await abrirConBase(como("ver"))).url);
  await rellenar(p, "No se puede grabar.");
  await campo(p, "Sí").check();
  let enviadas = 0;
  p.on("request", (r) => {
    if (esAlta(r)) enviadas++;
  });
  await expect(boton(p, "Grabar")).toHaveAttribute("aria-disabled", "true");
  await expect(boton(p, "Grabar")).toHaveAccessibleDescription(
    "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.",
  );
  await boton(p, "Grabar").click({ force: true });
  await expect(cabecera(p)).toBeVisible();
  expect(enviadas).toBe(0);
  await captura(p, "AL08", "-b-viendo");
});

test(titulo("AL09"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const [ancho, alto] of [
    [390, 844],
    [768, 1024],
    [1366, 768],
  ] as const) {
    await p.setViewportSize({ width: ancho, height: alto });
    await abrirAlta(p, url);
    await sinDesplazamiento(p, ancho);
    await buscar(p, "");
    await expect(p.getByText("2 expedientes. Elija uno.")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AL09", `-${ancho}-a-lista`);
    await boton(p, `Elegir ${UNO}`).click();
    await campo(p, "No").check();
    await boton(p, "Grabar").click();
    await expect(resumen(p)).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AL09", `-${ancho}-b-errores`);

    // Desde el resumen hasta «Grabar», con el tabulador.
    await recorrerHastaGrabar(p);
    await captura(p, "AL09", `-${ancho}-c-barra`);
  }
});
