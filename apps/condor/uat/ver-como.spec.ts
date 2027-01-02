import { expect, type Page } from "@playwright/test";
import { firmarPase } from "../tests/ayudas.js";
import {
  ADMIN,
  CALIDAD,
  captura,
  constancia,
  respuestaDeMe,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const ACTOR = "Persona Prueba09";
const SUJETO = "Persona Prueba03";

const franja = (p: Page) => p.locator(".vtop");
const salida = (p: Page) => franja(p).getByRole("link", { name: "Salir desde la Lanzadera" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const recuento = (p: Page) => p.getByRole("region", { name: "Resultados" }).getByRole("status");
const persona = (p: Page) => p.locator(".me-datos");
const lanzadera = (p: Page) => p.getByRole("heading", { name: "Lanzadera de prueba" });

const como = (
  modo: "ver" | "actuar",
  pase: typeof ADMIN | typeof CALIDAD | typeof TECNICO = TECNICO,
  nombre = SUJETO,
  actor = ACTOR,
) => ({
  ...pase,
  cambios: {
    ...pase.cambios,
    nombre,
    suplantacion: { actor_id_lanzadera: "7", actor_nombre: actor, modo },
  },
});

/** Where the banner ends: what is above is covered by it. */
const finDeFranja = (p: Page) =>
  franja(p).evaluate((franja) => Math.floor(franja.getBoundingClientRect().bottom));

/** WCAG contrast between the text of the link and its background, both opaque. */
const contrasteDeSalida = (p: Page) =>
  salida(p).evaluate((enlace) => {
    const { color, backgroundColor } = getComputedStyle(enlace);
    const luz = (rgb: string) => {
      const [r = 0, g = 0, b = 0] = (rgb.match(/[\d.]+/g) ?? []).map((n) => {
        const c = Number(n) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [clara = 0, oscura = 0] = [luz(color), luz(backgroundColor)].sort((a, b) => b - a);
    return (clara + 0.05) / (oscura + 0.05);
  });

test(`${titulo("VC01")} [CON-004/administrador-ve-como-tecnico]`, async ({ page: p, abrir }) => {
  for (const { sufijo, pase, nombre, rol, perfil, lista, total } of [
    {
      sufijo: "-a-tecnico",
      pase: TECNICO,
      nombre: SUJETO,
      rol: "tecnico",
      perfil: "Técnico",
      lista: "Mis solicitudes",
      total: 4,
    },
    {
      sufijo: "-b-calidad",
      pase: CALIDAD,
      nombre: "Persona Prueba02",
      rol: "calidad",
      perfil: "Calidad",
      lista: "Solicitudes",
      total: 6,
    },
    {
      sufijo: "-c-admin",
      pase: ADMIN,
      nombre: "Persona Prueba01",
      rol: "administrador",
      perfil: "Administrador",
      lista: "Solicitudes",
      total: 6,
    },
  ]) {
    const puerta = await abrir(como("ver", pase, nombre));
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
    expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
      200,
      { nombre, rol, tablero: true, suplantacion: { actor: ACTOR, modo: "ver" } },
    ]);
    await expect(franja(p)).toContainText(`Está viendo como ${nombre} · Solo lectura`);
    await expect(franja(p)).toContainText(`Quien mira es ${ACTOR}`);
    await expect(persona(p)).toContainText(nombre);
    await expect(persona(p)).toContainText(perfil);
    await expect(menu(p).getByText("Administración", { exact: true })).toHaveCount(
      rol === "administrador" ? 1 : 0,
    );
    await captura(p, "VC01", `${sufijo}-inicio`);
    constancia(`VC01${sufijo}`, p, puerta, me);

    await menu(p).getByRole("link", { name: lista, exact: true }).click();
    await expect(recuento(p)).toHaveText(`${total} solicitudes`);
    await captura(p, "VC01", `${sufijo}-lista`);
  }
});

test(titulo("VC02"), async ({ page: p, abrir }) => {
  const puerta = await abrir(como("actuar"));
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
    200,
    {
      nombre: SUJETO,
      rol: "tecnico",
      tablero: true,
      suplantacion: { actor: ACTOR, modo: "actuar" },
    },
  ]);
  await expect(franja(p)).toContainText(`Actuando como ${SUJETO}`);
  await expect(franja(p)).toContainText(
    `Cada cambio se registra como «hecho por ${ACTOR} actuando como ${SUJETO}»`,
  );
  await expect(franja(p)).not.toContainText("Solo lectura");
  await captura(p, "VC02");
  constancia("VC02", p, puerta, me);
});

test(`${titulo("VC03")} [CON-114/volver-a-la-sesion-propia]`, async ({
  page: p,
  context,
  abrir,
  servidorConBase: { claves },
}) => {
  const puerta = await abrir(como("ver"));
  await p.clock.install();
  await p.goto(`${puerta.url}/condor/`);
  await expect(franja(p)).toBeVisible();

  const otra = await context.newPage();
  await otra.goto(`${puerta.url}/condor/solicitudes`);
  await captura(otra, "VC03", "-a-antes");
  await salida(otra).click();
  await expect(lanzadera(otra)).toBeVisible();
  expect(new URL(otra.url()).pathname).toBe("/");

  // What the Lanzadera does when it ends: from then on, the pass is the one of the own session.
  puerta.pase = () => firmarPase(claves, {}, { sub: "7", nombre: ACTOR, admin_general: true });
  const me = await respuestaDeMe(otra, () => otra.goto(`${puerta.url}/condor/`));
  const propia = { nombre: ACTOR, rol: "administrador", tablero: true };
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([200, propia]);
  await expect(persona(otra)).toContainText(ACTOR);
  await expect(persona(otra)).toContainText("Administrador");
  await expect(franja(otra)).toHaveCount(0);
  await captura(otra, "VC03", "-b-sesion-propia");
  constancia("VC03", otra, puerta, me);

  await p.clock.fastForward(16_000);
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await expect(persona(p)).toContainText(ACTOR);
  await expect(franja(p)).toHaveCount(0);
  await captura(p, "VC03", "-c-pestana-abierta");
});

test(titulo("VC04"), async ({ page: p, abrir }) => {
  const { url } = await abrir(como("ver", ADMIN, "Persona Prueba01"));
  await p.setViewportSize({ width: 1366, height: 500 });
  for (const [nombre, ruta, listo] of [
    ["inicio", "", "Gestión de Condor"],
    ["solicitudes", "solicitudes", "6 solicitudes"],
    ["solicitud", "solicitudes/1001", "(en curso)"],
    ["peticiones", "peticiones", "3 peticiones"],
    ["peticion", "peticiones/1", "Ver expediente"],
    ["expediente", "expedientes/412", "Ir a las peticiones"],
    ["cambios", "registros/cambios", "4 cambios"],
    ["errores", "registros/errores", "Registro de errores"],
    ["ayuda", "ayuda", "Perfiles y acceso en Condor"],
  ] as const) {
    await p.goto(`${url}/condor/${ruta}`);
    await expect(p.getByRole("main").getByText(listo).first()).toBeVisible();
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(franja(p)).toBeInViewport({ ratio: 1 });
    await expect(franja(p)).toContainText("Está viendo como Persona Prueba01");
    const ficha = p.locator(".con-ficha .sol-ficha");
    if (await ficha.count()) {
      const caja = await ficha.evaluate((e) => e.getBoundingClientRect().toJSON());
      // One pixel of margin: at the end of a page with a fractional height, the scroll is rounded.
      expect(caja.top + 1).toBeGreaterThanOrEqual(await finDeFranja(p));
      expect(caja.bottom).toBeLessThanOrEqual(500);
    }
    await captura(p, "VC04", `-${nombre}`);
  }

  await p.setViewportSize({ width: 390, height: 600 });
  await p.goto(`${url}/condor/`);
  // The pending actions also take the focus, between the cards.
  const enlaces = p.getByRole("main").locator("a[href], button");
  await enlaces.last().focus();
  for (let i = (await enlaces.count()) - 2; i >= 0; i--) {
    await p.keyboard.press("Shift+Tab");
    await expect(enlaces.nth(i)).toBeFocused();
    const arriba = await enlaces.nth(i).evaluate((e) => e.getBoundingClientRect().top);
    expect(arriba).toBeGreaterThanOrEqual(await finDeFranja(p));
  }
  await captura(p, "VC04", "-foco-390");
});

test(titulo("VC05"), async ({ page: p, abrir }) => {
  const { url } = await abrir(como("ver"));
  await p.goto(`${url}/condor/`);
  await expect(franja(p)).toBeVisible();
  await p.keyboard.press("Tab");
  await expect(p.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  await p.keyboard.press("Tab");
  await expect(salida(p)).toBeFocused();
  await expect(salida(p)).toHaveCSS("outline-style", "solid");
  await captura(p, "VC05");
  await p.keyboard.press("Enter");
  await expect(lanzadera(p)).toBeVisible();
});

test(titulo("VC06"), async ({ page: p, abrir }) => {
  const largo = (n: string) => `persona.prueba${n}.`.repeat(5);
  for (const modo of ["ver", "actuar"] as const) {
    const corta = await abrir(como(modo));
    const larga = await abrir(como(modo, TECNICO, largo("03"), largo("09")));
    for (const [nombres, { url }] of [
      ["", corta],
      ["-largos", larga],
    ] as const) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.goto(`${url}/condor/`);
      for (const tema of ["Claro", "Oscuro"]) {
        await p.setViewportSize({ width: 1366, height: 768 });
        await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
        await p.getByRole("menuitemradio", { name: tema }).click();
        for (const [width, height] of [
          [1366, 768],
          [390, 844],
        ] as const) {
          await p.setViewportSize({ width, height });
          await p.reload();
          await expect(franja(p)).toBeInViewport({ ratio: 1 });
          await expect(salida(p)).toBeInViewport({ ratio: 1 });
          await sinDesplazamiento(p, width);
          expect(await contrasteDeSalida(p)).toBeGreaterThanOrEqual(4.5);
          await salida(p).hover();
          expect(await contrasteDeSalida(p)).toBeGreaterThanOrEqual(4.5);
          await p.mouse.move(0, height - 1);
          await captura(p, "VC06", `-${modo}-${tema.toLowerCase()}-${width}${nombres}`);
        }
      }
    }
  }
});
