import { connect } from "node:net";
import { expect, type Page } from "@playwright/test";
import { captura, constancia, guardarSalida, respuestaDeMe, test, titulo } from "./ayudas.js";

const NOMBRE = "Persona Prueba01";

const inicio = (p: Page) => p.getByRole("heading", { name: "Inicio", level: 1 });
/** El nombre, en la cabecera. */
const entrado = (p: Page, nombre = NOMBRE) =>
  p.locator(".me-datos").getByText(nombre, { exact: true });
const lanzadera = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });

/** Rechazada: ni en la respuesta ni en la página hay nada de la persona, y no hay menú. */
async function sinDatos(p: Page, cuerpo: string, campos = ["error"]): Promise<void> {
  expect(Object.keys(JSON.parse(cuerpo))).toEqual(campos);
  await expect(menu(p)).toHaveCount(0);
  await expect(p.locator(".me")).toHaveCount(0);
  await expect(p.locator("body")).not.toContainText(NOMBRE);
}

test(`${titulo("EU01")} [NC-004/persona-y-perfil]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
    200,
    { nombre: NOMBRE, rol: "tecnico", tablero: false },
  ]);
  await expect(inicio(p)).toBeVisible();
  await expect(entrado(p)).toBeVisible();
  await expect(menu(p)).toBeVisible();
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p, "EU01");
  constancia("EU01", p, puerta, me);
});

for (const [id, pase] of [
  ["EU02", "sin pase"],
  ["EU05", { cambios: { aud: "expedientes" } }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir(pase);
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
    expect(me.estado).toBe(401);
    await expect(p.getByRole("alert")).toHaveText(
      "No ha iniciado sesión. Entre desde la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  });
}

for (const [id, permisos] of [
  ["EU03", {}],
  ["EU04", { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir({ permisos });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await expect(lanzadera(p)).toBeVisible();
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
  });
}

test(titulo("EU06"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.clock.install();
  await p.goto(`${puerta.url}/nc/`);
  await expect(entrado(p)).toBeVisible();
  puerta.sesionCerrada = true;
  // Los datos se consideran recientes 15 s: hasta entonces, volver a la pestaña no los recarga.
  await p.clock.fastForward(16_000);
  const me = await respuestaDeMe(p, () =>
    p.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))),
  );
  expect(me.estado).toBe(401);
  await expect(p.getByRole("alert")).toContainText("Su sesión ha caducado.");
  await expect(entrado(p)).toBeVisible();
  const volver = p.getByRole("link", { name: "Volver a entrar" });
  await expect(volver).toBeVisible();
  await captura(p.locator("main"), "EU06");
  await volver.click();
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}/?volver=/nc/`);
});

test(titulo("EU07"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  puerta.apiCaida = true;
  const caida = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
  expect(caida.estado).toBe(502);
  await expect(p.getByRole("alert")).toContainText("No se ha podido conectar con el servidor.");
  await expect(p.locator("body")).not.toContainText(/sesión|acceso/);
  await captura(p.locator("main"), "EU07", "-a-sin-servidor");
  puerta.apiCaida = false;
  const vuelta = await respuestaDeMe(p, () =>
    p.getByRole("button", { name: "Reintentar" }).click(),
  );
  expect(vuelta.estado).toBe(200);
  await expect(entrado(p)).toBeVisible();
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p.locator("main"), "EU07", "-b-tras-reintentar");
});

test(titulo("EU08"), async ({ page: p, abrir }) => {
  const nombre = "Persona Prueba02";
  const puerta = await abrir({ permisos: {}, cambios: { admin_general: true, nombre } });
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
  expect(me.estado).toBe(200);
  await expect(entrado(p, nombre)).toBeVisible();
  await captura(p.locator("main"), "EU08");
  constancia("EU08", p, puerta, me);
});

test(titulo("EU09"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const interior = `${puerta.url}/nc/interior/123`;
  await p.goto(interior);
  await expect(entrado(p)).toBeVisible();
  const me = await respuestaDeMe(p, () => p.reload());
  expect(me.estado).toBe(200);
  await expect(inicio(p)).toBeVisible();
  await expect(entrado(p)).toBeVisible();
  expect(p.url()).toBe(interior);
  await captura(p.locator("main"), "EU09");
  constancia("EU09", p, puerta, me);
});

test(titulo("EU10"), async ({ page: p, abrir }) => {
  const nombre = "persona.prueba01.".repeat(12).slice(0, 200);
  const { url } = await abrir({ cambios: { nombre } });
  for (const [sufijo, width] of [
    ["-a-ordenador", 1366],
    ["-b-estrecha", 360],
  ] as const) {
    await p.setViewportSize({ width, height: 768 });
    await p.goto(`${url}/nc/`);
    // En estrecho la cabecera solo enseña las iniciales.
    if (width > 760) await expect(entrado(p, nombre)).toBeVisible();
    await expect(inicio(p)).toBeVisible();
    await captura(p, "EU10", sufijo);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test(titulo("EU11"), async ({ page: p, abrir }) => {
  for (const [sufijo, modo] of [
    ["-a-viendo", "ver"],
    ["-b-actuando", "actuar"],
  ] as const) {
    const suplantacion = { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo };
    const puerta = await abrir({ cambios: { suplantacion } });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No se puede entrar en No Conformidades con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo, ["error", "codigo"]);
    expect(me.cuerpo).not.toContain("Persona");
    await captura(p.locator("main"), "EU11", sufijo);
    constancia(`EU11${sufijo}`, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  }
});

test(titulo("EU12"), async ({ page: p, abrirConBase }) => {
  const actor = "Persona Prueba05";
  const suplantacion = { actor_id_lanzadera: "5", actor_nombre: actor, modo: "actuar" };
  const puerta = await abrirConBase({ cambios: { sub: "1", suplantacion } });
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
    200,
    { nombre: NOMBRE, rol: "tecnico", tablero: false, suplantacion: { actor, modo: "actuar" } },
  ]);
  await expect(menu(p)).toBeVisible();
  const aviso = p.locator(".vtop");
  await expect(aviso).toContainText(`Actuando como ${NOMBRE}`);
  await expect(aviso).toContainText(
    `Cada cambio se registra como «hecho por ${actor} actuando como ${NOMBRE}»`,
  );
  await expect(aviso).not.toContainText("Solo lectura");
  await captura(p, "EU12");
  constancia("EU12", p, puerta, me);
  await p.getByRole("link", { name: "Salir desde la Lanzadera" }).click();
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
});

test(titulo("ED01"), async ({ servidor }) => {
  const peticion =
    "GET http://web.invalid/api/me HTTP/1.1\r\nHost: web.invalid\r\nConnection: close\r\n\r\n";
  const respuesta = await new Promise<string>((resolve, reject) => {
    const socket = connect(servidor.puerto, "127.0.0.1", () => socket.write(peticion));
    let texto = "";
    socket.setEncoding("utf8");
    socket.on("data", (trozo) => {
      texto += trozo;
    });
    socket.on("end", () => resolve(texto));
    socket.on("error", reject);
  });
  guardarSalida("ED01", `${peticion}${respuesta}\n`);
  const [cabeceras = "", cuerpo = ""] = respuesta.split("\r\n\r\n");
  expect(cabeceras.split("\r\n")[0]).toBe("HTTP/1.1 401 Unauthorized");
  expect(JSON.parse(cuerpo)).toEqual({ error: "Sesión no iniciada." });
});
