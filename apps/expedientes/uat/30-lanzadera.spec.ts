import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { permisos } from "../scripts/cert/pases";
import { expect, foto, test, titulo } from "./ayudas";
import { psql, Registro } from "./desarrollo";
import { abrirPuerta, type Puerta } from "./puerta";

/* UAT de la entrada por la Lanzadera (uat/datos/casos-lanzadera.json, casos L*), detrás de `puerta.ts`. */

const TECNICO = {
  sub: "2100000101",
  correo: "tecnico.pase@ejemplo.invalid",
  usuario_red: "tecnico.pase",
  nombre: "Tecla Técnico",
  permisos: permisos("EsUsuarioTecnico"),
};
const TRAMITADORA = {
  sub: "2100000102",
  correo: "tramitadora.pase@ejemplo.invalid",
  usuario_red: "tramitadora.pase",
  nombre: "Trini Tramitadora",
  permisos: permisos("EsUsuarioAdministrador"),
};
const ADMINISTRADORA = {
  sub: "2100000103",
  correo: "administradora.pase@ejemplo.invalid",
  usuario_red: "administradora.pase",
  nombre: "Ada Administradora",
  admin_general: true,
  permisos: permisos(),
};
const vista = (modo: "ver" | "actuar") => ({
  ...TRAMITADORA,
  suplantacion: {
    actor_id_lanzadera: ADMINISTRADORA.sub,
    actor_nombre: ADMINISTRADORA.nombre,
    modo,
  },
});

let puerta: Puerta;
test.beforeAll(async () => {
  test.setTimeout(240_000);
  puerta = await abrirPuerta();
});
test.afterAll(async () => {
  await puerta?.cerrar();
});

test.beforeEach(() => puerta.marco("contesta"));

const cambio = (page: Page, nombre = "Expedientes") =>
  page.getByRole("button", { name: `Cambiar de aplicación. Está en ${nombre}` });
const panel = (page: Page) => page.locator("#panel-aplicaciones");
const volver = (page: Page) => page.getByRole("link", { name: "Volver a la Lanzadera" });
const abrir = (page: Page, ruta = "/") => page.goto(`${puerta.url}/expedientes${ruta}`);
const campo = (page: Page, etiqueta: string) => page.getByLabel(etiqueta, { exact: true });
const registrar = (page: Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const aviso = (page: Page) => page.locator(".aviso-sesion");

/** Un acuerdo marco escrito y sin registrar. */
async function formularioAMedias(page: Page, tituloAm: string) {
  await abrir(page, "/expedientes/nuevo?tipo=am");
  await campo(page, "Ámbito").selectOption({ label: "DEFENSA" });
  await campo(page, "Aplica estado").selectOption({ label: "Sí" });
  await campo(page, "AGEDYS").selectOption({ label: "No" });
  await campo(page, "Código").fill("UAT-LU");
  await campo(page, "Título").fill(tituloAm);
}

/** Falla si la página se recarga: se perdería lo escrito. */
async function vigilarRecarga(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { sinRecargar?: boolean }).sinRecargar = true;
  });
  return () =>
    page.evaluate(() => (window as unknown as { sinRecargar?: boolean }).sinRecargar === true);
}

test(titulo("LU01"), async ({ page }) => {
  puerta.entrar(TECNICO);
  await abrir(page);
  await expect(page.locator(".me-datos")).toContainText(TECNICO.nombre);
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Personas" })).toHaveCount(0);
  await foto(page, "LU01", "entrada");

  // Un enlace directo a una ficha, y recargarla, siguen dentro de /expedientes/.
  await abrir(page, "/expedientes/21");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("EXP-");
  await expect(page).toHaveURL(`${puerta.url}/expedientes/expedientes/21`);
  await foto(page, "LU01", "ficha-tras-recargar");

  // La Lanzadera contesta con las aplicaciones de la persona: el botón sustituye a «Volver a la Lanzadera».
  await expect(cambio(page)).toBeVisible();
  await expect(volver(page)).toHaveCount(0);
  await cambio(page).click();
  await panel(page).getByRole("link", { name: "Inicio de la Lanzadera" }).click();
  await expect(page).toHaveURL(`${puerta.url}/`);
  await expect(page.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
});

test(`${titulo("LU02")} [EXP-181/tramitador-y-tecnico]`, async ({ page }) => {
  puerta.entrar(TECNICO);
  await abrir(page, "/expedientes/nuevo");
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  await foto(page, "LU02", "tecnico-solo-consulta");
});

test(titulo("LU03"), async ({ page }) => {
  puerta.entrar(TRAMITADORA);
  await formularioAMedias(page, "Acuerdo Marco UAT LU03");
  await registrar(page);
  await expect(page).toHaveURL(/\/expedientes\/expedientes\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("UAT-LU");
  await foto(page, "LU03", "registrado");
});

test(titulo("LU04"), async ({ page }) => {
  puerta.entrar({ ...TECNICO, sub: "2100000104", permisos: permisos() });
  await abrir(page);
  await expect(
    page.getByRole("heading", { name: "No ha podido entrar en Expedientes" }),
  ).toBeVisible();
  await expect(page.getByText("No tiene acceso a Expedientes.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Volver a la Lanzadera" })).toHaveAttribute(
    "href",
    "/",
  );
  await foto(page, "LU04", "sin-permiso");
});

test(titulo("LU05"), async ({ page }) => {
  puerta.entrar(TRAMITADORA);
  await formularioAMedias(page, "Acuerdo Marco UAT LU05");
  const sinRecargar = await vigilarRecarga(page);
  puerta.entrar({ ...TRAMITADORA, permisos: permisos("EsUsuarioTecnico") });
  puerta.peticiones();
  const rechazo = page.waitForResponse((r) => r.request().method() === "POST");
  await registrar(page);
  expect((await rechazo).status()).toBe(403);
  await expect(page.getByText("Solo para personas tramitadoras")).toBeVisible();
  // Tiempo de sobra para que un bucle se note.
  await page.waitForTimeout(3_000);
  expect(puerta.peticiones().filter((p) => p === "GET /api/me")).toHaveLength(1);
  expect(await sinRecargar()).toBe(true);
  await foto(page, "LU05", "permiso-retirado");
});

test(titulo("LU06"), async ({ page }) => {
  // La página solo vuelve a preguntar quién es pasado un minuto: se adelanta su reloj.
  await page.clock.install();
  puerta.entrar(vista("actuar"));
  await formularioAMedias(page, "Acuerdo Marco UAT LU06");
  const sinRecargar = await vigilarRecarga(page);
  await foto(page, "LU06", "actuando-a-medias");
  puerta.entrar(ADMINISTRADORA);
  await page.clock.fastForward(61_000);
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(aviso(page)).toContainText(
    `Ahora está en Expedientes como ${ADMINISTRADORA.nombre}. Copie lo que no haya guardado y recargue la página.`,
  );
  await expect(campo(page, "Título")).toHaveValue("Acuerdo Marco UAT LU06");
  expect(await sinRecargar()).toBe(true);
  await foto(page, "LU06", "suplantacion-terminada");
  await aviso(page).getByRole("button", { name: "Recargar" }).click();
  await expect(page.locator(".me-datos")).toContainText(ADMINISTRADORA.nombre);
  await expect(aviso(page)).toHaveCount(0);
});

test(titulo("LU07"), async ({ page }) => {
  puerta.entrar(TRAMITADORA);
  await formularioAMedias(page, "Acuerdo Marco UAT LU07");
  const sinRecargar = await vigilarRecarga(page);
  puerta.entrar(null);
  await registrar(page);
  await expect(aviso(page)).toContainText(
    "La sesión ha caducado. Copie lo que no haya guardado y recargue la página.",
  );
  await expect(campo(page, "Título")).toHaveValue("Acuerdo Marco UAT LU07");
  expect(await sinRecargar()).toBe(true);
  await foto(page, "LU07", "sesion-caducada");
});

test(titulo("LU08"), async ({ page }) => {
  puerta.entrar(vista("ver"));
  await abrir(page);
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  const salida = page.getByRole("link", { name: "Salir o actuar desde la Lanzadera" });
  await expect(salida).toHaveAttribute("href", "/");
  await foto(page, "LU08", "ver-como");
  puerta.entrar(vista("actuar"));
  await page.reload();
  await expect(page.getByRole("link", { name: "Salir desde la Lanzadera" })).toHaveAttribute(
    "href",
    "/",
  );
  await foto(page, "LU08", "actuar-como");
});

test(titulo("LU09"), async ({ page }) => {
  const enlace = page.getByRole("link", { name: "Mejoras y propuestas" });
  puerta.entrar(TRAMITADORA);
  // Sin servicios comunes contesta la Lanzadera, con una página: no hay entrada ni aviso.
  for (const tramita of [null, [], ["nc"]]) {
    puerta.tramitar(tramita);
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/desarrollo/api/me"));
    await abrir(page);
    await (await respuesta).finished();
    await expect(page.getByRole("link", { name: "Catálogo de funciones" })).toBeVisible();
    await expect(enlace).toHaveCount(0);
    await expect(aviso(page)).toHaveCount(0);
  }
  puerta.tramitar(["nc", "expedientes"]);
  await abrir(page);
  await expect(enlace).toBeVisible();
  await foto(page, "LU09", "menu");
  await enlace.click();
  await expect(page).toHaveURL(`${puerta.url}/desarrollo/tareas/expedientes`);
  puerta.tramitar(null);
});

test(titulo("LU10"), async ({ page }) => {
  const alta = page.getByRole("button", { name: "Nuevo técnico" });
  const responsables = page.getByRole("button", { name: "Añadir responsable", exact: true });
  const entidades = async () => {
    await abrir(page, "/expedientes/21");
    await page.getByRole("tab", { name: "Entidades" }).click();
    await expect(responsables).toBeVisible();
  };
  puerta.entrar(TRAMITADORA);
  await entidades();
  await expect(alta).toBeVisible();
  puerta.entrar(vista("actuar"));
  await entidades();
  await expect(alta).toHaveCount(0);
  await foto(page, "LU10", "actuando");
});

test(titulo("LD01"), async ({ page }) => {
  const reg = new Registro("LD01");
  const preferencias = () =>
    psql(
      reg,
      "SELECT count(*) FROM expedientes_legacy.tbconfmostrarestado WHERE lower(usuariored) = 'tramitadora.pase';",
    ).filas[0]?.[0];
  puerta.entrar(TRAMITADORA);
  await abrir(page);
  await expect(page.locator(".me-datos")).toContainText(TRAMITADORA.nombre);

  reg.nota("Paso 1: otra web envía un formulario a Expedientes con la persona dentro");
  const otraWeb = createServer((_peticion, respuesta) => {
    respuesta.setHeader("content-type", "text/html; charset=utf-8");
    respuesta.end(
      `<form method="post" action="${puerta.url}/expedientes/api/expedientes"><button>Enviar</button></form>`,
    );
  });
  await new Promise<void>((listo) => otraWeb.listen(0, "127.0.0.1", listo));
  try {
    // `localhost` y `127.0.0.1` son sitios distintos para el navegador.
    await page.goto(`http://localhost:${(otraWeb.address() as AddressInfo).port}/`);
    const llegada = page.waitForResponse((r) => r.url().endsWith("/api/expedientes"));
    await page.getByRole("button", { name: "Enviar" }).click();
    const rechazo = await llegada;
    reg.literal(
      `POST /api/expedientes desde otra web -> ${rechazo.status()}`,
      await rechazo.text(),
    );
    expect(rechazo.status()).toBe(403);
    expect(await rechazo.json()).toEqual({ error: "Petición rechazada: viene de otro sitio." });
  } finally {
    otraWeb.closeAllConnections();
    otraWeb.close();
  }

  reg.nota("Paso 2: la misma persona escribe desde la propia web");
  expect(preferencias()).toBe("0");
  await abrir(page);
  const estado = await page.evaluate(async () => {
    const res = await fetch("/expedientes/api/preferencias/mostrar-estado", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mostrarEstado: false }),
    });
    return res.status;
  });
  expect(estado).toBeLessThan(300);
  expect(preferencias()).toBe("1");
});

test(titulo("LD02"), async ({ page }) => {
  const reg = new Registro("LD02");
  const tablas = () =>
    psql(
      reg,
      `SELECT (SELECT count(*) FROM expedientes.catalogo_respuestas) AS respuestas,
              (SELECT count(*) FROM expedientes.catalogo_cierres) AS cierres,
              (SELECT count(*) FROM expedientes.catalogo_respuestas_anteriores) AS anteriores;`,
    ).filas[0];
  const contenido = () =>
    psql(
      reg,
      `SELECT usuario_id, funcion_id, decision, comentario, version, actualizada_en
         FROM expedientes.catalogo_respuestas ORDER BY usuario_id, funcion_id;`,
    ).texto;
  const aviso = page.getByRole("region", { name: "Cuestionario cerrado" });
  const enlace = aviso.getByRole("link", { name: "Ir al catálogo de Expedientes en Desarrollo" });

  reg.nota("Paso 1: una persona con respuestas guardadas abre el cuestionario");
  puerta.entrar(TRAMITADORA);
  await abrir(page);
  await expect(page.locator(".me-datos")).toContainText(TRAMITADORA.nombre);
  const persona = `(SELECT id FROM expedientes.usuarios WHERE id_lanzadera = ${TRAMITADORA.sub})`;
  psql(
    reg,
    `INSERT INTO expedientes.catalogo_respuestas (usuario_id, funcion_id, decision, comentario, version, actualizada_en)
       VALUES (${persona}, 'EXP-008', 'queda', 'Comentario de prueba LD02', '2026-011', now()),
              (${persona}, 'EXP-014', 'depreca', '', '2026-011', now()),
              (${persona}, 'EXP-083', 'nose', '', '2026-011', now());`,
  );
  psql(
    reg,
    `INSERT INTO expedientes.catalogo_cierres (usuario_id, version, terminado_en)
       VALUES (${persona}, '2026-011', now());`,
  );
  const antes = { tablas: tablas(), contenido: contenido() };
  await abrir(page, "/catalogo");
  await expect(aviso).toContainText("Este cuestionario está cerrado.");
  await expect(enlace).toHaveAttribute("href", "/desarrollo/catalogo/expedientes");
  await expect(page.getByText("Comentario de prueba LD02")).toBeVisible();
  await expect(page.getByText("Se queda", { exact: true })).toBeVisible();
  await expect(page.getByText("Se depreca", { exact: true })).toBeVisible();
  await expect(page.getByText("Marcó el cuestionario como terminado")).toBeVisible();
  await expect(page.getByText("Respondió 3 de 143 funciones (2 %).")).toBeVisible();
  const retirada = "Ya no existe en el Access 2026-013";
  await expect(page.locator("#u-EXP-083")).toContainText(retirada);
  await expect(page.getByText(retirada)).toHaveCount(1);
  const cambiada = "La descripción ha cambiado desde que se preguntó";
  const textoDeAntes = page.getByText("cuyo código corto o nemotécnico la contienen.");
  await expect(page.getByText(cambiada)).toHaveCount(1);
  await expect(textoDeAntes).toBeHidden();
  await page.locator("#u-EXP-014").getByText(cambiada).press("Enter");
  await expect(textoDeAntes).toBeVisible();
  for (const control of [
    page.locator("textarea"),
    page.locator('input[type="radio"]'),
    page.getByRole("button", { name: /He terminado|Seguir respondiendo|Quitar respuesta/ }),
  ]) {
    await expect(control).toHaveCount(0);
  }
  await foto(page, "LD02", "cerrado-con-respuestas");

  reg.nota("Paso 2: llamar a la API directamente tampoco guarda nada");
  const llamadas = await page.evaluate(async () => {
    const pedir = async (url: string, cuerpo: unknown) => {
      const res = await fetch(`/expedientes${url}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      return { estado: res.status, cuerpo: await res.json() };
    };
    return [
      await pedir("/api/catalogo/respuestas/EXP-008", { decision: "nose", comentario: "Otro" }),
      await pedir("/api/catalogo/respuestas/EXP-999", {}),
      await pedir("/api/catalogo/terminado", { terminado: false }),
    ];
  });
  reg.literal("PUT /api/catalogo/...", JSON.stringify(llamadas, null, 2));
  expect(llamadas.map((l) => l.estado)).toEqual([410, 410, 410]);
  for (const { cuerpo } of llamadas) {
    expect(cuerpo.error).toContain("ahora se contesta en «Desarrollo»");
  }
  expect({ tablas: tablas(), contenido: contenido() }).toEqual(antes);

  reg.nota("Paso 3: el enlace lleva al sitio nuevo con una navegación completa");
  await enlace.click();
  await expect(page).toHaveURL(`${puerta.url}/desarrollo/catalogo/expedientes`);
  await expect(page.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();

  reg.nota("Paso 4: quien no tiene respuestas ve el aviso y el enlace");
  puerta.entrar({
    ...TECNICO,
    sub: "2100000105",
    correo: "sinrespuestas.pase@ejemplo.invalid",
    usuario_red: "sinrespuestas.pase",
    nombre: "Sira Sinrespuestas",
  });
  await abrir(page, "/catalogo");
  await expect(aviso).toContainText("Este cuestionario está cerrado.");
  await expect(enlace).toHaveAttribute("href", "/desarrollo/catalogo/expedientes");
  await expect(page.getByText("No hay respuestas guardadas a su nombre.")).toBeVisible();
  await foto(page, "LD02", "cerrado-sin-respuestas");

  reg.nota("Paso 5: la pantalla de resultados de las administradoras sigue funcionando");
  puerta.entrar(ADMINISTRADORA);
  await abrir(page, "/catalogo/resultados");
  await expect(page.getByText("Administración · Catálogo de funciones")).toBeVisible();
  await expect(page.getByRole("button", { name: "Exportar a Excel" })).toBeVisible();
  // El nombre sale también en el comentario de EXP-008, en la otra tabla.
  const progreso = page.getByRole("region", { name: "Progreso por persona" });
  await expect(progreso.getByRole("row", { name: TRAMITADORA.nombre })).toContainText("3 de 143");
  await expect(page.getByText("143 de 143 funciones.")).toBeVisible();
  const vieja = page.getByRole("row", { name: "EXP-083" });
  const nueva = page.getByRole("row", { name: "EXP-186" });
  await expect(vieja).toContainText(retirada);
  await expect(nueva).toContainText("Añadida después del cierre");
  await expect(nueva).toContainText("No se preguntó");
  await expect(page.getByText("Añadida después del cierre")).toHaveCount(15);
  await expect(page.getByText(cambiada)).toHaveCount(12);
  await expect(page.getByText("El nombre ha cambiado desde que se preguntó")).toHaveCount(1);
  await foto(page, "LD02", "resultados");
  await page.setViewportSize({ width: 360, height: 844 });
  for (const fila of [vieja, nueva]) {
    const caja = await fila.locator(".badge").boundingBox();
    expect(caja && caja.x >= 0 && caja.x + caja.width <= 360).toBe(true);
  }
  await nueva.scrollIntoViewIfNeeded();
  await foto(page, "LD02", "resultados-360");
  const renombrada = page.getByRole("row", { name: "EXP-175" });
  await renombrada.getByText(cambiada).press("Enter");
  const deAntes = renombrada.getByText("responsables obligatorios y no quitar AGEDYS. Para");
  await expect(deAntes).toBeVisible();
  const caja = await deAntes.boundingBox();
  expect(caja && caja.x >= 0 && caja.x + caja.width <= 360).toBe(true);
  await foto(page, "LD02", "texto-preguntado-360");
});

test(titulo("LU11"), async ({ page }) => {
  puerta.entrar(TECNICO);
  await abrir(page);
  await expect(cambio(page)).toHaveAttribute("aria-expanded", "false");
  await expect(volver(page)).toHaveCount(0);
  await expect(page.locator(".brand")).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await foto(page, "LU11", "cerrado");

  await cambio(page).click();
  await expect(cambio(page)).toHaveAttribute("aria-expanded", "true");
  await expect(panel(page).locator(".apps-item").first()).toContainText("Inicio de la Lanzadera");
  await expect(panel(page).locator(".apps-item").first()).toHaveAttribute("href", "/");
  await expect(panel(page).getByText("Sus aplicaciones", { exact: true })).toBeVisible();
  // La abierta lleva su marca; la que solo está en Access no es un enlace.
  const abierta = panel(page).locator('a[href="/expedientes/"]');
  await expect(abierta).toHaveAttribute("aria-current", "true");
  await expect(abierta).toContainText("Abierta");
  await expect(panel(page).locator('a[href="/no-conformidades/"]')).toContainText(
    "No Conformidades",
  );
  const access = panel(page).locator("span.apps-item");
  await expect(access).toContainText("Riesgos");
  await expect(access).toContainText("En Access");
  // Su menú lateral es el de siempre.
  const lateral = page.getByRole("navigation", { name: "Menú principal de Expedientes" });
  await expect(lateral.getByRole("link", { name: "Búsqueda de expedientes" })).toBeVisible();
  await expect(lateral.locator(".apps-item")).toHaveCount(0);
  await foto(page, "LU11", "abierto");

  // Cambiar de aplicación es abrir otra página: no se mueve el enrutador de esta.
  await page.evaluate(() => {
    (window as unknown as { estaPagina?: boolean }).estaPagina = true;
  });
  await panel(page).locator('a[href="/no-conformidades/"]').click();
  await expect(page).toHaveURL(`${puerta.url}/no-conformidades/`);
  await expect(page.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { estaPagina?: boolean }).estaPagina),
  ).toBeUndefined();
});

test(titulo("LU12"), async ({ page }) => {
  puerta.entrar(TECNICO);
  await abrir(page);
  const abierto = () => expect(cambio(page)).toHaveAttribute("aria-expanded", "true");
  const cerrado = () => expect(cambio(page)).toHaveAttribute("aria-expanded", "false");

  await cambio(page).focus();
  await page.keyboard.press("Enter");
  await abierto();
  await page.keyboard.press("Tab");
  await expect(panel(page).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel(page).locator('a[href="/expedientes/"]')).toBeFocused();
  await foto(page, "LU12", "foco-en-el-panel");
  await page.keyboard.press("Escape");
  await cerrado();
  await expect(cambio(page)).toBeFocused();

  // Tab desde el último enlace saca el foco del panel y lo cierra.
  await page.keyboard.press("Enter");
  await abierto();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(panel(page).locator('a[href="/no-conformidades/"]')).toBeFocused();
  await page.keyboard.press("Tab");
  await cerrado();

  // Pulsar fuera lo cierra.
  await cambio(page).click();
  await abierto();
  await page.getByRole("main").click({ position: { x: 5, y: 300 } });
  await cerrado();
});

test(titulo("LU13"), async ({ page }) => {
  puerta.entrar(TECNICO);
  await abrir(page);
  for (const [nombre, ancho, alto] of [
    ["ancho", 1366, 900],
    ["estrecho", 390, 844],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    if ((await cambio(page).getAttribute("aria-expanded")) !== "true") await cambio(page).click();
    await expect(panel(page)).toBeVisible();
    const caja = await panel(page).boundingBox();
    expect(caja, nombre).not.toBeNull();
    expect(caja?.x, nombre).toBeGreaterThanOrEqual(0);
    expect((caja?.x ?? 0) + (caja?.width ?? 0), nombre).toBeLessThanOrEqual(ancho);
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sobra, nombre).toBe(0);
    await expect(panel(page).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeVisible();
    await foto(page, "LU13", nombre);
  }
});

test(titulo("LU14"), async ({ page }) => {
  for (const modo of ["ver", "actuar"] as const) {
    puerta.entrar(vista(modo));
    await abrir(page);
    await expect(page.getByLabel(/^Suplantación activa/)).toBeVisible();
    await expect(cambio(page)).toBeVisible();
    await expect(volver(page)).toHaveCount(0);
    await cambio(page).click();
    // Las aplicaciones son las de la persona vista, no las de quien la mira.
    await expect(panel(page).getByText("Solicitudes HPS")).toBeVisible();
    await expect(panel(page).getByText("En Access")).toBeVisible();
    await expect(panel(page).getByText("No Conformidades")).toHaveCount(0);
    await expect(panel(page).getByText("Riesgos")).toHaveCount(0);
    await foto(page, "LU14", modo === "ver" ? "ver-como" : "actuar-como");
    await page.keyboard.press("Escape");
    // La franja sigue llevando a la Lanzadera para salir.
    await expect(
      page.getByRole("link", {
        name: modo === "ver" ? "Salir o actuar desde la Lanzadera" : "Salir desde la Lanzadera",
      }),
    ).toHaveAttribute("href", "/");
  }
  // Al terminar la suplantación y recargar, vuelven las aplicaciones de la propia persona.
  puerta.entrar(ADMINISTRADORA);
  await page.reload();
  await cambio(page).click();
  await expect(panel(page).getByText("No Conformidades")).toBeVisible();
  await expect(panel(page).getByText("Solicitudes HPS")).toHaveCount(0);
});

test(titulo("LU15"), async ({ page }) => {
  puerta.entrar(TECNICO);
  for (const modo of ["no-esta", "falla", "lento"] as const) {
    puerta.marco(modo);
    await abrir(page);
    // La cabecera es la de siempre desde el primer momento: no espera a la Lanzadera.
    await expect(volver(page)).toBeVisible({ timeout: 2_000 });
    await expect(page.getByRole("link", { name: "Expedientes, inicio" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Tareas" })).toBeVisible();
    // Más que el plazo de la consulta (3 s): no llega nada, y nada cambia ni se avisa.
    await page.waitForTimeout(3_500);
    await expect(cambio(page)).toHaveCount(0);
    await expect(volver(page)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(aviso(page)).toHaveCount(0);
    await foto(page, "LU15", modo);
  }
  // Cuando la Lanzadera vuelve a contestar, aparece el botón y desaparece el enlace.
  puerta.marco("contesta");
  await abrir(page);
  await expect(cambio(page)).toBeVisible();
  await expect(volver(page)).toHaveCount(0);
});
