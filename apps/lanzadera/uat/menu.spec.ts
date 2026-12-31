import { join } from "node:path";
import { type Browser, expect, type Page, type Route, test } from "@playwright/test";
import { CASOS } from "./casos.js";

const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};
const captura = (p: Page, id: string) =>
  p.screenshot({
    path: join(import.meta.dirname, ".resultados", "capturas", `${id}.webp`),
    type: "webp",
    quality: 80,
  });

type Persona = { email: string; password: string; id: number };
const persona = (cual: "ADMIN" | "PERSONA"): Persona =>
  JSON.parse(process.env[`UAT_${cual}`] ?? "{}");

/** Lo que contestan los servicios comunes, que aquí no están: `me` y `catalogos`, como los da el servicio real. */
type Contesta = (pregunta: "me" | "catalogos", ruta: Route) => Promise<void> | void;
const json = (ruta: Route, cuerpo: unknown, status = 200) => ruta.fulfill({ status, json: cuerpo });
const tramita: Contesta = (pregunta, ruta) =>
  pregunta === "me"
    ? json(ruta, { name: "Persona", adminGeneral: false, aplicaciones: [{ clave: "nc" }] })
    : json(ruta, [{ clave: "nc" }]);
const soloCatalogo: Contesta = (pregunta, ruta) =>
  pregunta === "me" ? json(ruta, { error: "No" }, 403) : json(ruta, [{ clave: "nc" }]);

async function entrar(navegador: Browser, quien: "ADMIN" | "PERSONA", contesta: Contesta) {
  const contexto = await navegador.newContext({ baseURL: process.env.UAT_URL });
  const pagina = await contexto.newPage();
  const preguntas: string[] = [];
  await pagina.route("**/desarrollo/**", (ruta) => {
    const pregunta = /\/desarrollo\/api\/(me|catalogos)$/.exec(ruta.request().url())?.[1];
    if (!pregunta) return ruta.fulfill({ contentType: "text/html", body: "<h1>Servicio</h1>" });
    preguntas.push(pregunta);
    return contesta(pregunta as "me" | "catalogos", ruta);
  });
  const { email, password } = persona(quien);
  const r = await contexto.request.post("/api/auth/login", {
    data: { email, password },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.status()).toBe(204);
  await pagina.goto("/");
  // Menos que los 3 segundos que se espera a los servicios comunes: el menú no depende de ellos.
  await expect(menu(pagina).getByText("Inicio")).toBeVisible({ timeout: 2_000 });
  return { pagina, preguntas };
}
const menu = (p: Page) => p.getByRole("navigation", { name: "Lanzadera" });
const tablero = (p: Page) => menu(p).getByRole("link", { name: "Mejoras y propuestas" });
const catalogo = (p: Page) => menu(p).getByRole("link", { name: "Catálogo de funciones" });
async function sinEntradas(p: Page) {
  await expect(tablero(p)).toHaveCount(0);
  await expect(catalogo(p)).toHaveCount(0);
  await expect(menu(p).getByText("Mejoras y propuestas")).toHaveCount(0);
  await expect(p.getByRole("alert")).toHaveCount(0);
  await expect(p.locator('input[type="password"]')).toHaveCount(0);
}

caso("UAT-01", async ({ browser }) => {
  const { pagina } = await entrar(browser, "PERSONA", tramita);
  await expect(tablero(pagina)).toBeVisible();
  await catalogo(pagina).scrollIntoViewIfNeeded();
  await captura(pagina, "UAT-01");
  await catalogo(pagina).click();
  await expect(pagina).toHaveURL(/\/desarrollo\/catalogo$/);
  await pagina.goBack();
  await tablero(pagina).click();
  await expect(pagina).toHaveURL(/\/desarrollo\/$/);
});

caso("UAT-02", async ({ browser }) => {
  const { pagina } = await entrar(browser, "PERSONA", soloCatalogo);
  await expect(catalogo(pagina)).toBeVisible();
  await expect(menu(pagina).getByText("Mejoras y propuestas")).toHaveCount(0);
  await captura(pagina, "UAT-02");
});

caso("UAT-03", async ({ browser }) => {
  const { pagina, preguntas } = await entrar(browser, "PERSONA", (pregunta, ruta) =>
    pregunta === "me" ? json(ruta, { error: "No" }, 403) : json(ruta, []),
  );
  await expect.poll(() => preguntas.length).toBe(2);
  await sinEntradas(pagina);
  await captura(pagina, "UAT-03");
});

caso("UAT-04", async ({ browser }) => {
  const { pagina, preguntas } = await entrar(browser, "PERSONA", (_pregunta, ruta) =>
    json(ruta, { error: "Not Found" }, 404),
  );
  await expect.poll(() => preguntas.length).toBe(2);
  // Si reintentara, lo haría en este rato.
  await pagina.waitForTimeout(3_000);
  expect(preguntas.sort()).toEqual(["catalogos", "me"]);
  await sinEntradas(pagina);
  await captura(pagina, "UAT-04");
});

caso("UAT-05", async ({ browser }) => {
  for (const [nombre, contesta] of [
    ["caído", (_p, ruta) => json(ruta, "Bad Gateway", 502)],
    ["401", (_p, ruta) => json(ruta, { error: "Sesión no iniciada." }, 401)],
    // No contesta nunca: el menú ya está pintado cuando `entrar` termina.
    ["lento", () => undefined],
  ] satisfies [string, Contesta][]) {
    const { pagina, preguntas } = await entrar(browser, "PERSONA", contesta);
    await expect.poll(() => preguntas.length, nombre).toBe(2);
    await pagina.waitForTimeout(3_500);
    expect(preguntas, nombre).toHaveLength(2);
    await sinEntradas(pagina);
    expect((await pagina.request.get("/api/me")).status(), nombre).toBe(200);
    await captura(pagina, `UAT-05-${nombre}`);
  }
});

caso("UAT-06", async ({ browser }) => {
  // Como el servicio real, contesta según quién dice la Lanzadera que es.
  const { pagina, preguntas } = await entrar(browser, "ADMIN", async (pregunta, ruta) => {
    const yo = await (await ruta.request().frame().page().request.get("/api/me")).json();
    return (yo.usuario.id === persona("PERSONA").id ? soloCatalogo : tramita)(pregunta, ruta);
  });
  await expect(tablero(pagina)).toBeVisible();
  const inicio = { sujetoId: persona("PERSONA").id, motivo: "Comprobar su menú", minutos: 15 };
  const r = await pagina.request.post("/api/suplantacion", {
    data: inicio,
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  await pagina.reload();
  await expect(catalogo(pagina)).toBeVisible();
  await expect(tablero(pagina)).toHaveCount(0);
  await captura(pagina, "UAT-06");
  preguntas.length = 0;
  await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
  await expect(tablero(pagina)).toBeVisible();
  expect(preguntas.sort()).toEqual(["catalogos", "me"]);
});

caso("UAT-07", async ({ browser }) => {
  const bombilla = (p: Page) =>
    p.getByRole("banner").getByRole("link", { name: "Mejoras y propuestas" });
  const sin = await entrar(browser, "PERSONA", soloCatalogo);
  await expect(catalogo(sin.pagina)).toBeVisible();
  await expect(bombilla(sin.pagina)).toHaveCount(0);
  const { pagina, preguntas } = await entrar(browser, "PERSONA", tramita);
  await expect(bombilla(pagina)).toBeVisible();
  expect(preguntas.sort()).toEqual(["catalogos", "me"]);
  await captura(pagina, "UAT-07");
  await bombilla(pagina).click();
  await expect(pagina).toHaveURL(/\/desarrollo\/$/);
  await pagina.goBack();
  await pagina.setViewportSize({ width: 390, height: 844 });
  await expect(bombilla(pagina)).toBeHidden();
  const sobra = await pagina.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBe(0);
  await tablero(pagina).click();
  await expect(pagina).toHaveURL(/\/desarrollo\/$/);
});

const cambio = (p: Page) =>
  p.getByRole("button", { name: "Cambiar de aplicación. Está en Lanzadera" });
const panel = (p: Page) => p.locator("#panel-aplicaciones");
/** Las aplicaciones con web llevan a otra página: aquí no hay nadie detrás, se contesta con una de mentira. */
const otrasPaginas = (p: Page) =>
  p.route(/\/(expedientes|no-conformidades)\//, (ruta) =>
    ruta.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<title>Otra aplicación</title><h1>Otra aplicación</h1>",
    }),
  );

caso("UAT-08", async ({ browser }) => {
  const { pagina } = await entrar(browser, "ADMIN", tramita);
  await otrasPaginas(pagina);
  await expect(cambio(pagina)).toHaveAttribute("aria-expanded", "false");
  await expect(panel(pagina)).toHaveCount(0);
  await captura(pagina, "UAT-08-cerrado");

  await cambio(pagina).click();
  await expect(cambio(pagina)).toHaveAttribute("aria-expanded", "true");
  const elementos = panel(pagina).locator(".apps-item");
  await expect(elementos.first()).toContainText("Inicio de la Lanzadera");
  await expect(elementos.first()).toHaveAttribute("href", "/");
  await expect(panel(pagina).getByText("Tus aplicaciones", { exact: true })).toBeVisible();
  // Primero las que tienen web, como enlaces; después las de Access, como texto con su nota y sin enlace.
  const enlaces = panel(pagina).locator("ul a.apps-item");
  await expect(enlaces).toHaveCount(2);
  await expect(enlaces.nth(0)).toHaveAttribute("href", "/expedientes/");
  await expect(enlaces.nth(1)).toHaveAttribute("href", "/no-conformidades/");
  const access = panel(pagina).locator("ul span.apps-item");
  expect(await access.count()).toBeGreaterThan(0);
  await expect(access.first()).toContainText("En Access");
  await captura(pagina, "UAT-08-abierto");

  // Cambiar de aplicación es abrir otra página, no moverse por dentro de esta.
  await pagina.evaluate(() => {
    (window as unknown as { estaPagina?: boolean }).estaPagina = true;
  });
  await enlaces.nth(0).click();
  await expect(pagina).toHaveURL(/\/expedientes\/$/);
  await expect(pagina.getByRole("heading", { name: "Otra aplicación" })).toBeVisible();
  expect(
    await pagina.evaluate(() => (window as unknown as { estaPagina?: boolean }).estaPagina),
  ).toBeUndefined();

  // El menú lateral no cambia: sus secciones siguen siendo las aplicaciones.
  await pagina.goBack();
  await expect(menu(pagina).getByText("Tus aplicaciones")).toBeVisible();
  await expect(menu(pagina).getByRole("link", { name: /Expedientes/ })).toBeVisible();
  await expect(menu(pagina).locator(".apps-item")).toHaveCount(0);
});

caso("UAT-09", async ({ browser }) => {
  const { pagina } = await entrar(browser, "ADMIN", tramita);
  const abierto = () => expect(cambio(pagina)).toHaveAttribute("aria-expanded", "true");
  const cerrado = () => expect(cambio(pagina)).toHaveAttribute("aria-expanded", "false");

  // Intro abre, Tab recorre los enlaces del panel y Escape cierra devolviendo el foco al botón.
  await cambio(pagina).focus();
  await pagina.keyboard.press("Enter");
  await abierto();
  await pagina.keyboard.press("Tab");
  await expect(panel(pagina).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeFocused();
  await pagina.keyboard.press("Tab");
  await expect(panel(pagina).locator('a[href="/expedientes/"]')).toBeFocused();
  await captura(pagina, "UAT-09-foco-en-el-panel");
  await pagina.keyboard.press("Escape");
  await cerrado();
  await expect(cambio(pagina)).toBeFocused();

  // Tab desde el último enlace saca el foco del panel y lo cierra.
  await pagina.keyboard.press("Enter");
  await abierto();
  for (let i = 0; i < 3; i++) await pagina.keyboard.press("Tab");
  await expect(panel(pagina).locator('a[href="/no-conformidades/"]')).toBeFocused();
  await pagina.keyboard.press("Tab");
  await cerrado();
  await expect(panel(pagina)).toHaveCount(0);

  // Pulsar fuera lo cierra; pulsar el botón de nuevo, lo abre y lo cierra.
  await cambio(pagina).click();
  await abierto();
  await pagina.getByRole("heading", { level: 1 }).click();
  await cerrado();
  await cambio(pagina).click();
  await abierto();
  await cambio(pagina).click();
  await cerrado();
});

caso("UAT-10", async ({ browser }) => {
  const { pagina } = await entrar(browser, "ADMIN", tramita);
  for (const [nombre, ancho, alto] of [
    ["ancho", 1366, 900],
    ["estrecho", 390, 844],
  ] as const) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    if ((await cambio(pagina).getAttribute("aria-expanded")) !== "true")
      await cambio(pagina).click();
    await expect(panel(pagina)).toBeVisible();
    const caja = await panel(pagina).boundingBox();
    expect(caja, nombre).not.toBeNull();
    expect(caja?.x, nombre).toBeGreaterThanOrEqual(0);
    expect((caja?.x ?? 0) + (caja?.width ?? 0), nombre).toBeLessThanOrEqual(ancho);
    const sobra = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sobra, nombre).toBe(0);
    // Nada de la cabecera queda debajo de otra cosa ni fuera de la pantalla. Cuenta el contenido, que puede salirse
    // de su caja cuando no cabe; no el panel, que va por encima a propósito.
    const huecos = await pagina.locator(".top > *").evaluateAll((elementos) => {
      const cajas = elementos
        .map((e) => {
          const dentro = [e, ...e.querySelectorAll("*")].filter(
            (d) => !d.closest(".apps-panel, .sr, svg *"),
          );
          const rectas = dentro.map((d) => d.getBoundingClientRect()).filter((c) => c.width > 0);
          return {
            izquierda: Math.min(...rectas.map((c) => c.left)),
            derecha: Math.max(...rectas.map((c) => c.right)),
          };
        })
        .filter((c) => c.derecha > c.izquierda);
      return cajas.map((c, i) => (cajas[i + 1]?.izquierda ?? window.innerWidth) - c.derecha);
    });
    expect(Math.min(...huecos), nombre).toBeGreaterThanOrEqual(0);
    await expect(panel(pagina).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeVisible();
    await captura(pagina, `UAT-10-${nombre}`);
  }
});

caso("UAT-11", async ({ browser }) => {
  const { pagina } = await entrar(browser, "ADMIN", tramita);
  await cambio(pagina).click();
  await expect(panel(pagina).getByText("Tus aplicaciones", { exact: true })).toBeVisible();
  await pagina.keyboard.press("Escape");

  const inicio = { sujetoId: persona("PERSONA").id, motivo: "Comprobar su botón", minutos: 15 };
  const r = await pagina.request.post("/api/suplantacion", {
    data: inicio,
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  await pagina.reload();
  await cambio(pagina).click();
  await expect(panel(pagina).getByRole("link", { name: "Inicio de la Lanzadera" })).toBeVisible();
  await expect(panel(pagina).getByText("Tus aplicaciones")).toHaveCount(0);
  await expect(panel(pagina).locator("ul")).toHaveCount(0);
  await captura(pagina, "UAT-11");

  await pagina.keyboard.press("Escape");
  await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
  await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
  // El resumen de la salida tapa la página hasta que se cierra.
  await expect(pagina.getByRole("dialog")).toBeVisible();
  await pagina.keyboard.press("Escape");
  await expect(pagina.getByRole("dialog")).toHaveCount(0);
  await cambio(pagina).click();
  await expect(panel(pagina).getByText("Tus aplicaciones", { exact: true })).toBeVisible();
});
