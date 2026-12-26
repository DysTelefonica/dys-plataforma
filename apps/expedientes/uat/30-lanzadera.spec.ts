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

  await page.getByRole("link", { name: "Volver a la Lanzadera" }).click();
  await expect(page).toHaveURL(`${puerta.url}/`);
  await expect(page.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
});

test(titulo("LU02"), async ({ page }) => {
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
    page.getByRole("heading", { name: "No has podido entrar en Expedientes" }),
  ).toBeVisible();
  await expect(page.getByText("No tienes acceso a Expedientes.")).toBeVisible();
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
    `Ahora estás en Expedientes como ${ADMINISTRADORA.nombre}. Copia lo que no hayas guardado y recarga la página.`,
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
    "La sesión ha caducado. Copia lo que no hayas guardado y recarga la página.",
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
  const responsables = page.getByRole("button", { name: "Añadir responsable" });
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
  const cierres = () =>
    psql(
      reg,
      `SELECT count(*) FROM expedientes.catalogo_cierres c
         JOIN expedientes.usuarios u ON u.id = c.usuario_id WHERE u.id_lanzadera = ${TRAMITADORA.sub};`,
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
  expect(cierres()).toBe("0");
  await abrir(page);
  const estado = await page.evaluate(async () => {
    const res = await fetch("/expedientes/api/catalogo/terminado", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ terminado: true }),
    });
    return res.status;
  });
  expect(estado).toBeLessThan(300);
  expect(cierres()).toBe("1");
});
