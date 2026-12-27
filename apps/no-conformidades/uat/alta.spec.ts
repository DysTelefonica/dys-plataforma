import { expect, type Page, type Request } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";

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
const DOS = "PRUEBA DOS (EXP-PRUEBA-02)";

/** Por su etiqueta, con el asterisco o sin él; una sección puede llamarse igual. */
const campo = (p: Page, etiqueta: string) =>
  p
    .locator("input, select, textarea")
    .and(p.getByLabel(new RegExp(`^\\s*${etiqueta}\\s*\\*?\\s*$`)));
const boton = (p: Page, nombre: string) => p.getByRole("button", { name: nombre, exact: true });
const cabecera = (p: Page) => p.getByRole("heading", { level: 1, name: TITULO });
const dialogo = (p: Page) => p.getByRole("dialog");
const elegido = (p: Page) => p.locator("main dl.datos");
const resumen = (p: Page) => p.getByRole("region", { name: /^No se ha grabado/ });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
const esAlta = (r: Request) => r.method() === "POST" && r.url().endsWith("/api/nc-proyecto");
const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

async function abrirAlta(p: Page, url: string) {
  await p.goto(`${url}/nc/nueva`);
  await expect(cabecera(p)).toBeVisible();
  await expect(campo(p, "Buscar expediente")).toBeVisible();
}
async function buscar(p: Page, texto: string) {
  await campo(p, "Buscar expediente").fill(texto);
  await campo(p, "Buscar expediente").press("Enter");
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

test(titulo("AL01"), async ({ page: p, abrirConBase }) => {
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
  await expect(p.getByText("Riesgos asociados: Próximamente")).toBeVisible();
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
  await expect(p.getByRole("tabpanel")).toContainText("Se revisará el siguiente envío.");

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

test(titulo("AL02"), async ({ page: p, abrirConBase }) => {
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

test(titulo("AL03"), async ({ page: p, abrirConBase }) => {
  await abrirAlta(p, (await abrirConBase(CALIDAD)).url);
  let enviadas = 0;
  p.on("request", (r) => {
    if (esAlta(r)) enviadas++;
  });
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("No se ha grabado. Faltan 8 datos:");
  await expect(p.locator(":focus")).toContainText("Faltan 8 datos");
  await expect(resumen(p)).toBeInViewport();
  await captura(p.locator("main"), "AL03", "-a-falta-todo");
  for (const [mensaje, etiqueta] of [
    ["Elija un expediente", "Buscar expediente"],
    ["Escriba la descripción", "Descripción"],
    ["Escriba la causa raíz", "Causa raíz y análisis"],
    ["Elija la tipología", "Tipología"],
    ["Diga quién la ha detectado", "Detectado por"],
    ["Elija la entidad responsable", "Entidad responsable"],
    ["Elija el responsable de Calidad", "Responsable de Calidad"],
  ] as const) {
    await resumen(p).getByRole("link", { name: mensaje }).click();
    await expect(campo(p, etiqueta)).toBeFocused();
    await expect(campo(p, etiqueta)).toHaveAttribute("aria-invalid", "true");
    await expect(campo(p, etiqueta)).toHaveAccessibleDescription(new RegExp(mensaje));
  }
  await resumen(p).getByRole("link", { name: "Diga si requiere control de eficacia" }).click();
  await expect(campo(p, "Sí")).toBeFocused();
  await expect(p.getByRole("radiogroup")).toHaveAccessibleDescription(
    "Diga si requiere control de eficacia",
  );

  await campo(p, "Descripción").fill("Ya está.");
  await expect(campo(p, "Descripción")).not.toHaveAttribute("aria-invalid");
  await expect(resumen(p)).toContainText("Faltan 7 datos");
  await campo(p, "No").check();
  await expect(resumen(p)).toContainText("Faltan 6 datos");
  await rellenar(p, "Ya está.");
  await expect(resumen(p)).toHaveCount(0);
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Falta un dato:");
  await expect(resumen(p)).toContainText(
    "Escriba el motivo de que no requiera control de eficacia",
  );
  expect(enviadas).toBe(0);

  // Lo que solo sabe el servidor se dice igual.
  await campo(p, "Motivo de que no lo requiera").fill("Motivo.");
  await p.route("**/api/nc-proyecto", (r) =>
    r.fulfill({
      status: 400,
      json: {
        error: "Faltan datos o hay alguno que no es válido.",
        campos: { idExpediente: "Este expediente no tiene código. Elija otro" },
      },
    }),
  );
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Hay que corregir un dato:");
  await expect(p.locator(":focus")).toContainText("Hay que corregir un dato");
  await expect(campo(p, "Descripción")).toHaveValue("Ya está.");
  await captura(p, "AL03", "-b-del-servidor");
});

test(titulo("AL04"), async ({ page: p, abrirConBase }) => {
  await abrirAlta(p, (await abrirConBase(CALIDAD)).url);
  const seccion = p.getByRole("region", { name: "Expediente" });
  const filas = seccion.locator("tbody tr");
  await buscar(p, "");
  await expect(seccion.getByRole("status")).toHaveText("2 expedientes. Elija uno.");
  await expect(filas).toHaveText([
    /EXP-PRUEBA-02PRUEBA DOSExpediente de prueba 2/,
    /EXP-PRUEBA-01PRUEBA UNOExpediente de prueba 1/,
  ]);
  await captura(p, "AL04", "-a-todos");
  await filas.getByRole("button", { name: `Elegir ${DOS}` }).click();
  await expect(filas).toHaveCount(0);
  await expect(elegido(p)).toBeFocused();
  await expect(elegido(p)).toContainText(DOS);
  await expect(elegido(p)).toContainText("Expediente de prueba 2");
  await expect(elegido(p)).toContainText("Jurídica Prueba A, Jurídica Prueba B");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba04");
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba02");
  await captura(p, "AL04", "-b-elegido");

  // Con un solo resultado por texto, queda elegido; el foco sigue donde se escribe.
  await buscar(p, "uno");
  await expect(elegido(p)).toContainText(UNO);
  await expect(seccion.getByRole("status")).toHaveText(`Expediente elegido: ${UNO}`);
  await expect(campo(p, "Buscar expediente")).toBeFocused();
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba03");
  await campo(p, "Responsable de Calidad").selectOption("Persona Prueba04");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba04");

  // Por responsable de Calidad, aunque solo haya uno, se elige a mano.
  await campo(p, "Buscar expediente").fill("");
  await campo(p, "Responsable de Calidad del expediente").selectOption("Persona Prueba04");
  await boton(p, "Buscar").click();
  await expect(seccion.getByRole("status")).toHaveText("1 expediente. Elíjalo.");
  await expect(filas).toHaveText([/PRUEBA DOS/]);
  await captura(p, "AL04", "-c-por-responsable");
  await buscar(p, "nada parecido");
  await expect(seccion.getByRole("status")).toHaveText(
    "Ningún expediente coincide. Pruebe con otra palabra.",
  );
  await p.route("**/api/expedientes?*", (r) => r.abort());
  await buscar(p, "uno");
  await expect(seccion.getByRole("alert")).toContainText(
    "No se han podido buscar los expedientes.",
  );
  await expect(elegido(p)).toContainText(UNO);
});

test(titulo("AL05"), async ({ page: p, abrirConBase }) => {
  // Nadie de la semilla tiene ese identificador, así que no tiene usuario de red.
  await abrirAlta(
    p,
    (await abrirConBase({ ...CALIDAD, cambios: { sub: "99", nombre: "Persona Prueba99" } })).url,
  );
  await rellenar(p, "No se pierde.");
  await campo(p, "No").check();
  await campo(p, "Motivo de que no lo requiera").fill("Tampoco se pierde.");
  const intacto = async () => {
    await expect(cabecera(p)).toBeVisible();
    await expect(elegido(p)).toContainText(UNO);
    await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
    await expect(campo(p, "Tipología")).toHaveValue("2");
    await expect(campo(p, "Motivo de que no lo requiera")).toHaveValue("Tampoco se pierde.");
    await expect(boton(p, "Grabar")).toBeEnabled();
  };
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toHaveText(
    "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.",
  );
  await expect(p.getByRole("alert")).toBeInViewport();
  await intacto();
  await captura(p, "AL05", "-a-sin-usuario-de-red");

  await p.route("**/api/nc-proyecto", (r) => r.abort());
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText("No ha llegado la respuesta del servidor.");
  await intacto();
  await captura(p, "AL05", "-b-sin-red");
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

test(titulo("AL08"), async ({ page: p, abrirConBase }) => {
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
    const foco = p.locator(":focus");
    const barra = p.locator(".barra");
    for (let paso = 0; ; paso++) {
      expect(paso).toBeLessThan(60);
      await p.keyboard.press("Tab");
      // El botón del calendario lo pinta el navegador dentro del campo de fecha, y `:focus` no lo ve.
      if ((await foco.count()) === 0) {
        expect(await p.evaluate(() => document.activeElement?.getAttribute("type"))).toBe("date");
        continue;
      }
      const enBarra = (await barra.locator(":focus").count()) > 0;
      await expect(foco).toHaveCSS("outline-style", "solid");
      await expect(foco).toBeInViewport();
      if (!enBarra) {
        const control = await foco.boundingBox();
        const tapa = await barra.boundingBox();
        expect((control?.y ?? 0) + (control?.height ?? 0)).toBeLessThanOrEqual(tapa?.y ?? 0);
      }
      if (await boton(p, "Grabar").evaluate((b) => b === document.activeElement)) break;
    }
    await captura(p, "AL09", `-${ancho}-c-barra`);
  }
});

test(titulo("AL10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // Desde la búsqueda, para que «Atrás» tenga adónde volver.
  await p.goto(`${url}/nc/proyecto`);
  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await expect(campo(p, "Buscar expediente")).toBeVisible();
  await rellenar(p, "Una sola vez.");
  await campo(p, "Sí").check();
  let enviadas = 0;
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route("**/api/nc-proyecto", async (r) => {
    enviadas++;
    await espera;
    await r.continue();
  });
  // Los dos clics seguidos, antes de que la pantalla se vuelva a pintar.
  await boton(p, "Grabar").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(boton(p, "Grabando…")).toBeDisabled();
  await captura(p, "AL10", "-a-grabando");

  // Mientras graba no se sale por ningún lado, ni se dice que se pierde.
  await expect(boton(p, "Cancelar")).toBeDisabled();
  await menu(p).getByRole("link", { name: "Seguimiento" }).first().click();
  await p.goBack();
  await expect(p).toHaveURL(/\/nc\/nueva$/);
  await expect(dialogo(p)).toHaveCount(0);
  await expect(campo(p, "Descripción")).toHaveValue("Una sola vez.");
  seguir();
  await expect(p.getByText(/^Registro correcto de la NC de Proyecto NC\d{4}$/)).toBeVisible();
  expect(enviadas).toBe(1);
  await captura(p, "AL10", "-b-ficha");
});
