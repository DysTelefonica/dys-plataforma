import { connect } from "node:net";
import { expect, type Page } from "@playwright/test";
import { captura, constancia, guardarSalida, respuestaDeMe, test, titulo } from "./ayudas.js";

const NOMBRE = "Persona Prueba01";

const inicio = (p: Page) => p.getByRole("heading", { name: "Inicio", level: 1 });
const entrado = (p: Page, nombre = NOMBRE) =>
  p.locator(".me-datos").getByText(nombre, { exact: true });
const lanzadera = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });

async function sinDatos(p: Page, cuerpo: string, campos = ["error"]): Promise<void> {
  expect(Object.keys(JSON.parse(cuerpo))).toEqual(campos);
  await expect(menu(p)).toHaveCount(0);
  await expect(p.locator(".me")).toHaveCount(0);
  await expect(p.locator("body")).not.toContainText(NOMBRE);
}

test(titulo("EU01"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
    200,
    { nombre: NOMBRE, rol: "tecnico", tablero: true },
  ]);
  await expect(inicio(p)).toBeVisible();
  await expect(entrado(p)).toBeVisible();
  await expect(p.locator(".me-datos")).toContainText("Técnico");
  await expect(menu(p)).toBeVisible();
  await expect(p.getByRole("alert")).toHaveCount(0);
  await captura(p, "EU01");
  constancia("EU01", p, puerta, me);
});

for (const [id, pase] of [
  ["EU02", "sin pase"],
  ["EU05", { cambios: { aud: "nc" } }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir(pase);
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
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
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No tiene acceso a Condor. Pídalo a quien administra la Lanzadera.",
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
  await p.goto(`${puerta.url}/condor/`);
  await expect(entrado(p)).toBeVisible();
  puerta.sesionCerrada = true;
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
  expect(p.url()).toBe(`${puerta.url}/?volver=/condor/`);
});

test(titulo("EU07"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  puerta.apiCaida = true;
  const caida = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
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
  const nombreAdmin = "Persona Prueba02";
  const puertaAdmin = await abrir({
    permisos: {},
    cambios: { admin_general: true, nombre: nombreAdmin },
  });
  const meAdmin = await respuestaDeMe(p, () => p.goto(`${puertaAdmin.url}/condor/`));
  expect([meAdmin.estado, JSON.parse(meAdmin.cuerpo)]).toEqual([
    200,
    { nombre: nombreAdmin, rol: "administrador", tablero: true },
  ]);
  await expect(entrado(p, nombreAdmin)).toBeVisible();
  await expect(p.locator(".me-datos")).toContainText("Administrador");
  await captura(p.locator("main"), "EU08", "-a-admin");
  constancia("EU08-a-admin", p, puertaAdmin, meAdmin);

  const nombreCalidad = "Persona Prueba03";
  const puertaCalidad = await abrir({
    permisos: { EsUsuarioCalidad: true },
    cambios: { nombre: nombreCalidad },
  });
  const meCalidad = await respuestaDeMe(p, () => p.goto(`${puertaCalidad.url}/condor/`));
  expect([meCalidad.estado, JSON.parse(meCalidad.cuerpo)]).toEqual([
    200,
    { nombre: nombreCalidad, rol: "calidad", tablero: true },
  ]);
  await expect(entrado(p, nombreCalidad)).toBeVisible();
  await expect(p.locator(".me-datos")).toContainText("Calidad");
  await captura(p.locator("main"), "EU08", "-b-calidad");
  constancia("EU08-b-calidad", p, puertaCalidad, meCalidad);
});

test(titulo("EU09"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const interior = `${puerta.url}/condor/interior/123`;
  await p.goto(interior);
  await expect(entrado(p)).toBeVisible();
  const me = await respuestaDeMe(p, () => p.reload());
  expect(me.estado).toBe(200);
  await expect(inicio(p)).toBeVisible();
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
    await p.goto(`${url}/condor/`);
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
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No se puede entrar en Condor con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo, ["error", "codigo"]);
    await captura(p.locator("main"), "EU11", sufijo);
    constancia(`EU11${sufijo}`, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  }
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
