import { join } from "node:path";
import { type Browser, expect, type Page, type Request, type Route, test } from "@playwright/test";
import {
  APLICACION,
  admin,
  caso,
  conAcceso,
  marcar,
  menu,
  type Persona,
  sesionAdmin,
} from "./comun.js";

/*
 * Los totales reales del inicio. Va después de `zz-aplicaciones.spec.ts` porque registra personas, y la Lanzadera que
 * se prueba aquí no tiene detrás ninguna aplicación: lo que contesta Expedientes a `/expedientes/api/resumen` lo
 * contesta esta prueba, con los números de su panel (33 pendientes, de ellos 13 urgentes). Que esa cifra sea la suma
 * del panel real lo comprueban las pruebas de Expedientes; aquí se comprueba lo que hace la Lanzadera con ella.
 */
const DETALLE = "Las listas son las del departamento, no las de cada persona.";
const REAL = { pendientes: 33, urgentes: 13, detalle: DETALLE };
const RUTA = "/expedientes/api/resumen";

let conExpedientes: Persona;
let sinExpedientes: Persona;
let sinNada: Persona;

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  const nc = { idAplicacion: APLICACION.noConformidades, permisos: marcar("EsUsuarioTecnico") };
  conExpedientes = await conAcceso(quien, "Persona Prueba71", [
    { idAplicacion: APLICACION.expedientes, permisos: marcar("EsUsuarioTecnico") },
    nc,
  ]);
  sinExpedientes = await conAcceso(quien, "Persona Prueba72", [nc]);
  sinNada = await conAcceso(quien, "Persona Prueba73");
  await quien.dispose();
});

type Contesta = (ruta: Route) => Promise<void> | void;
const ok: Contesta = (ruta) => ruta.fulfill({ status: 200, json: REAL });
const error500: Contesta = (ruta) => ruta.fulfill({ status: 500, json: { error: "Fallo" } });
const otraForma: Contesta = (ruta) =>
  ruta.fulfill({ status: 200, json: { pendientes: -1, urgentes: 0, detalle: "x" } });
/** No contesta nunca: la tarjeta tiene que rendirse sola a los 3 segundos. */
const sinRespuesta: Contesta = () => undefined;

/** Una página con la sesión abierta y Expedientes (y las demás aplicaciones con web) de mentira. */
async function abrir(
  navegador: Browser,
  quien: { email: string; password: string },
  contesta: Contesta | null = ok,
  ruta = "/",
) {
  const contexto = await navegador.newContext({
    baseURL: process.env.UAT_URL,
    viewport: { width: 1280, height: 900 },
  });
  const login = await contexto.request.post("/api/auth/login", {
    data: quien,
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(login.status()).toBe(204);
  const pagina = await contexto.newPage();
  const lecturas: Request[] = [];
  const resumenes: Request[] = [];
  pagina.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname === RUTA) lecturas.push(r);
    if (pathname === "/api/resumen") resumenes.push(r);
  });
  // Las páginas de las aplicaciones: aquí no hay nadie detrás.
  await pagina.route(/\/(expedientes|no-conformidades)\/(?!api\/)/, (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<title>Otra aplicación</title><h1>Otra aplicación</h1>",
    }),
  );
  let actual = contesta;
  const poner = async (nueva: Contesta | null) => {
    actual = nueva;
  };
  await pagina.route(`**${RUTA}`, (r) => (actual ? actual(r) : r.abort()));
  await pagina.goto(ruta);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  return { contexto, pagina, lecturas, resumenes, contestar: poner };
}

const tarjeta = (p: Page, nombre: string) =>
  p
    .locator("article.tile")
    .filter({ has: p.getByRole("heading", { level: 3, name: nombre, exact: true }) });
const entrada = (p: Page, nombre: RegExp | string) => menu(p).getByRole("link", { name: nombre });
const frase = (p: Page) => p.locator("p.frase");
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const sinPeticiones = async (p: Page, lecturas: Request[]) => {
  // La página ya está pintada: si fuese a preguntar, lo habría hecho.
  await expect(p.locator("article.tile").first()).toBeVisible();
  await p.waitForTimeout(1_500);
  expect(lecturas.map((r) => r.url())).toEqual([]);
};

const ruta = (id: string) => join(import.meta.dirname, ".resultados", "capturas", `${id}.png`);
/** Una captura completa de la página, en la carpeta de las capturas del informe. */
const foto = (p: Page, id: string) => p.screenshot({ path: ruta(id), fullPage: true });
/** Una captura del menú lateral. */
const fotoMenu = (p: Page, id: string) => menu(p).screenshot({ path: ruta(id) });

caso("UAT-71", async ({ browser }) => {
  const { pagina, lecturas } = await abrir(browser, conExpedientes);
  const exp = tarjeta(pagina, "Expedientes");
  await expect(exp.locator(".big")).toHaveText("33");
  await expect(exp).toContainText("tareas");
  await expect(exp).toContainText("13 urgentes");
  // Visible, no solo un título emergente.
  await expect(exp.getByText(DETALLE)).toBeVisible();
  await expect(exp).not.toContainText("Ejemplo");
  await expect(exp.locator(".dst")).toHaveCount(0);
  await expect(exp).not.toContainText(/EXP-\d{4}-\d+/);
  await expect(exp.locator("[title]")).toHaveCount(0);

  // Una sola pregunta, a la dirección exacta, de fondo y con GET.
  await expect.poll(() => lecturas.length).toBe(1);
  const pregunta = lecturas[0] as Request;
  expect(pregunta.method()).toBe("GET");
  expect(new URL(pregunta.url()).pathname + new URL(pregunta.url()).search).toBe(RUTA);
  expect(pregunta.headers()["x-peticion-de-fondo"]).toBe("1");

  // El menú dice lo mismo, y «Inicio» suma lo leído.
  await expect(entrada(pagina, /Expedientes/)).toHaveAccessibleName(
    /Expedientes.*33 pendientes, 13 urgentes/,
  );
  await expect(entrada(pagina, /^Inicio/)).toContainText("33");
  await foto(pagina, "UAT-71");
});

caso("UAT-72", async ({ browser }) => {
  const { pagina } = await abrir(browser, conExpedientes);
  const nc = tarjeta(pagina, "No Conformidades");
  await expect(nc.locator(".big")).toHaveText("6");
  await expect(nc.locator(".cnt")).toContainText("Ejemplo");
  await expect(tarjeta(pagina, "Expedientes").locator(".cnt")).not.toContainText("Ejemplo");

  // En el menú, con texto visible y para quien lee en voz alta.
  const enMenu = entrada(pagina, /No Conformidades/);
  await expect(enMenu).toContainText("Ej. 6");
  await expect(enMenu).toHaveAccessibleName(/No Conformidades.*Ejemplo: 6 pendientes, 2 urgentes/);
  await expect(entrada(pagina, /Expedientes/)).not.toContainText("Ej.");
  await expect(menu(pagina).getByText("Número de ejemplo")).toBeVisible();

  // El aviso del entorno y el pie ya no dicen que todo es de demostración.
  await expect(pagina.getByRole("note")).toContainText(
    "Los datos de las tarjetas marcadas «Ejemplo» son de demostración.",
  );
  await expect(pagina.locator("p.foot")).toContainText(
    "Los datos marcados «Ejemplo» son de demostración",
  );
  await expect(pagina.getByText("Los datos de las tarjetas son de demostración")).toHaveCount(0);
  await foto(pagina, "UAT-72");
});

caso("UAT-73", async ({ browser }) => {
  // Con Expedientes real y No Conformidades de ejemplo (6 pendientes): la suma es solo la de Expedientes.
  const una = await abrir(browser, conExpedientes);
  await expect(frase(una.pagina)).toContainText(
    "Hay 33 pendientes en 1 aplicación con datos reales, 13 urgentes.",
  );
  await expect(entrada(una.pagina, /^Inicio/)).toContainText("33");
  await expect(entrada(una.pagina, /^Inicio/)).not.toContainText("39");
  await una.contexto.close();

  // Sin Expedientes, nada que sumar: ni frase ni cifra ni ceros.
  const otra = await abrir(browser, sinExpedientes);
  await expect(otra.pagina.locator("article.tile").first()).toBeVisible();
  await expect(frase(otra.pagina)).toHaveCount(0);
  await expect(otra.pagina.getByText(/Hay \d/)).toHaveCount(0);
  await expect(entrada(otra.pagina, /^Inicio/)).not.toContainText(/\d/);
  await otra.contexto.close();

  // Con un fallo, tampoco.
  const falla = await abrir(browser, conExpedientes, error500);
  await expect(tarjeta(falla.pagina, "Expedientes")).toContainText("No se ha podido leer");
  await expect(falla.pagina.getByText(/Hay \d/)).toHaveCount(0);
  await expect(frase(falla.pagina)).toHaveText("No se han podido leer los datos reales.");
  await expect(entrada(falla.pagina, /^Inicio/)).not.toContainText(/\d/);
  await foto(falla.pagina, "UAT-73");
});

caso("UAT-74", async ({ browser }) => {
  for (const [nombre, contesta, espera] of [
    ["500", error500, 8_000],
    ["otra forma", otraForma, 8_000],
    ["sin respuesta", sinRespuesta, 8_000],
  ] as const) {
    const { pagina, lecturas, resumenes, contestar } = await abrir(
      browser,
      conExpedientes,
      contesta,
    );
    const inicio = Date.now();
    const exp = tarjeta(pagina, "Expedientes");
    const nc = tarjeta(pagina, "No Conformidades");
    await expect(nc.locator(".big")).toBeVisible();
    const ncAntes = await nc.textContent();
    await expect(exp, nombre).toContainText("No se ha podido leer el número.", { timeout: espera });
    if (nombre === "sin respuesta") {
      const tardo = Date.now() - inicio;
      expect(tardo, "espera sus 3 segundos").toBeGreaterThanOrEqual(1_500);
      expect(tardo, "y no mucho después").toBeLessThan(7_000);
    }
    // Nunca el número de ejemplo de Expedientes (23) ni el real en su lugar.
    await expect(exp, nombre).not.toContainText(/\b(23|33|9|13)\b/);
    await expect(exp, nombre).not.toContainText("Ejemplo");
    await expect(exp.locator(".dst")).toHaveCount(0);
    await expect(entrada(pagina, /Expedientes/), nombre).toHaveAccessibleName(
      /Contadores no disponibles/,
    );
    // La que falla conserva su sitio: el botón no se mueve de debajo del dedo.
    await expect(pagina.locator("article.tile h3").first(), nombre).toHaveText("Expedientes");
    // Solo esa tarjeta ofrece reintentar; las demás no han cambiado.
    const botones = pagina.getByRole("button", { name: "Reintentar" });
    await expect(botones, nombre).toHaveCount(1);
    await expect(
      exp.getByRole("button", { name: "Reintentar la lectura de Expedientes" }),
    ).toBeVisible();
    expect(await nc.textContent(), nombre).toBe(ncAntes);
    expect(await frase(pagina).textContent()).toBe("No se han podido leer los datos reales.");

    // Reintentar: solo se vuelve a preguntar a esa aplicación y mientras tanto lo demás sigue como estaba.
    const preguntas = lecturas.length;
    const pedidosAlServidor = resumenes.length;
    let soltar: () => void = () => undefined;
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await contestar(async (ruta) => {
      await retenida;
      await ok(ruta);
    });
    await exp.getByRole("button", { name: "Reintentar la lectura de Expedientes" }).click();
    await expect(exp, nombre).toContainText("Leyendo…");
    await expect(exp.getByRole("button")).toHaveCount(0);
    expect(await nc.textContent(), nombre).toBe(ncAntes);
    soltar();
    await expect(exp.locator(".big"), nombre).toHaveText("33");
    expect(lecturas.length, nombre).toBe(preguntas + 1);
    expect(resumenes.length, nombre).toBe(pedidosAlServidor);
    expect(await nc.textContent(), nombre).toBe(ncAntes);
    await expect(frase(pagina), nombre).toContainText("Hay 33 pendientes");
    await expect(pagina.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    if (nombre === "500") await foto(pagina, "UAT-74");
    await pagina.context().close();
  }
});

caso("UAT-75", async ({ browser }) => {
  // Con permiso en otra aplicación pero no en Expedientes (que sale como «Sin acceso»).
  const una = await abrir(browser, sinExpedientes);
  await sinPeticiones(una.pagina, una.lecturas);
  await expect(menu(una.pagina).getByText("Sin acceso").first()).toBeVisible();
  await expect(tarjeta(una.pagina, "Expedientes")).toHaveCount(0);
  await expect(tarjeta(una.pagina, "No Conformidades").locator(".cnt")).toContainText("Ejemplo");
  await foto(una.pagina, "UAT-75");
  await una.contexto.close();

  // Sin ninguna aplicación.
  const otra = await abrir(browser, sinNada);
  await expect(otra.pagina.getByRole("heading", { level: 1 })).toBeVisible();
  await otra.pagina.waitForTimeout(1_500);
  expect(otra.lecturas).toHaveLength(0);
  await otra.contexto.close();

  // Quien la tiene, sí la lee.
  const con = await abrir(browser, conExpedientes);
  await expect.poll(() => con.lecturas.length).toBe(1);
});

caso("UAT-76", async ({ browser }) => {
  const { pagina, lecturas, resumenes } = await abrir(browser, conExpedientes);
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  // Sin sondeo ni al volver a la ventana.
  await pagina.waitForTimeout(4_500);
  await pagina.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await pagina.waitForTimeout(500);
  expect(lecturas).toHaveLength(1);
  expect(resumenes).toHaveLength(1);
  // De fondo: no cuenta como actividad de la persona.
  expect(lecturas[0]?.headers()["x-peticion-de-fondo"]).toBe("1");
  expect(resumenes[0]?.headers()["x-peticion-de-fondo"]).toBe("1");

  // Al volver de la aplicación, se lee de nuevo.
  await tarjeta(pagina, "Expedientes").getByRole("link", { name: "Expedientes" }).click();
  await expect(pagina).toHaveURL(/\/expedientes\/$/);
  await pagina.goBack();
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  await expect.poll(() => lecturas.length).toBe(2);
  await pagina.waitForTimeout(1_000);
  expect(lecturas).toHaveLength(2);
});

caso("UAT-77", async ({ browser }) => {
  const { contexto, pagina, lecturas } = await abrir(browser, admin());
  // La administradora ve todas las aplicaciones: lee Expedientes.
  await expect.poll(() => lecturas.length).toBe(1);

  const ver = async (sujeto: Persona) => {
    const r = await pagina.request.post("/api/suplantacion", {
      data: { sujetoId: sujeto.id, motivo: "Comprobar los totales", minutos: 15 },
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(r.ok(), await r.text()).toBe(true);
    lecturas.length = 0;
    await pagina.reload();
    await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  };
  const salir = async () => {
    await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
    await expect(pagina.getByRole("dialog")).toBeVisible();
    await pagina.keyboard.press("Escape");
    await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
  };

  // Persona vista con Expedientes: se lee, con los datos de esa persona.
  await ver(conExpedientes);
  await expect.poll(() => lecturas.length).toBe(1);
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  await expect(tarjeta(pagina, "Expedientes")).toBeVisible();
  await foto(pagina, "UAT-77");
  lecturas.length = 0;
  await salir();
  // Al volver a la vista propia se vuelve a leer.
  await expect.poll(() => lecturas.length).toBe(1);

  // Persona vista sin Expedientes: no se pregunta a nadie.
  await ver(sinExpedientes);
  await sinPeticiones(pagina, lecturas);
  await expect(tarjeta(pagina, "Expedientes")).toHaveCount(0);
  await expect(frase(pagina)).toHaveCount(0);
  await salir();
  await contexto.close();
});

caso("UAT-78", async ({ browser }) => {
  for (const [ancho, alto] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    let soltar: () => void = () => undefined;
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    const { pagina, contexto } = await abrir(browser, conExpedientes, async (r) => {
      await retenida;
      await ok(r);
    });
    await pagina.setViewportSize({ width: ancho, height: alto });
    const medidas = () =>
      pagina.evaluate(() => {
        const caja = (e: Element | null) => {
          const r = e?.getBoundingClientRect();
          return r ? [Math.round(r.top), Math.round(r.height)] : null;
        };
        return {
          frase: caja(document.querySelector(".hello p")),
          tarjetas: [...document.querySelectorAll("article.tile")].map(caja),
        };
      });
    const exp = tarjeta(pagina, "Expedientes");
    await expect(tarjeta(pagina, "No Conformidades").locator(".big")).toBeVisible();
    await expect(exp).toContainText("Leyendo…");
    await expect(exp).toHaveAttribute("aria-busy", "true");
    // Se anuncia con cortesía, sin interrumpir.
    const aviso = pagina.locator('p[role="status"][aria-live="polite"]');
    await expect(aviso).toHaveText("Leyendo los datos reales de Expedientes…");
    expect(await sobra(pagina), `${ancho}: leyendo`).toBe(0);
    const antes = await medidas();
    await foto(pagina, `UAT-78-${ancho}-leyendo`);

    // El número llega con la página abierta: nada se mueve.
    soltar();
    await expect(exp.locator(".big")).toHaveText("33");
    await expect(aviso).toHaveText("Datos reales leídos.");
    expect(await medidas(), `${ancho}: al llegar`).toEqual(antes);
    expect(await sobra(pagina), `${ancho}: leído`).toBe(0);
    const lateral = await menu(pagina).boundingBox();
    expect((lateral?.x ?? 0) + (lateral?.width ?? 0), `${ancho}: menú`).toBeLessThanOrEqual(ancho);
    await contexto.close();
  }
});

/** Las tres situaciones, a dos anchos: imágenes completas de la página y de su menú. */
caso("UAT-79", async ({ browser }) => {
  const situaciones = [
    ["normal", conExpedientes, ok],
    ["con-fallo", conExpedientes, error500],
    ["sin-datos-reales", sinExpedientes, ok],
  ] as const;
  for (const [nombre, quien, contesta] of situaciones) {
    const { pagina, contexto } = await abrir(browser, quien, contesta);
    for (const ancho of [1280, 390]) {
      await pagina.setViewportSize({ width: ancho, height: ancho === 1280 ? 900 : 844 });
      await expect(pagina.locator("article.tile").first()).toBeVisible();
      if (nombre === "con-fallo") {
        await expect(tarjeta(pagina, "Expedientes")).toContainText(
          "No se ha podido leer el número.",
        );
      } else if (nombre === "normal") {
        await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
      }
      expect(await sobra(pagina), `${nombre} ${ancho}`).toBe(0);
      await foto(pagina, `UAT-79-${ancho}-${nombre}-inicio`);
      await fotoMenu(pagina, `UAT-79-${ancho}-${nombre}-menu`);
    }
    await contexto.close();
  }
});
