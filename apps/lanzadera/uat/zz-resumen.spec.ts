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
 * se prueba aquí no tiene detrás ninguna aplicación: lo que contestan Expedientes y No Conformidades a su
 * `/api/resumen` lo contesta esta prueba. Expedientes cuenta lo mismo para todas las personas (33 pendientes, de ellos
 * 13 urgentes); No Conformidades, no: cada persona tiene su número, y aquí la respuesta depende de quién tiene la
 * sesión en ese momento, como en la aplicación de verdad. Que esas cifras sean las reales lo comprueban las pruebas de
 * cada aplicación; aquí se comprueba lo que hace la Lanzadera con ellas. Los textos son los que envía No Conformidades.
 */
const DETALLE = "Las listas son las del departamento, no las de cada persona.";
const REAL = { pendientes: 33, urgentes: 13, detalle: DETALLE };
const RUTA = "/expedientes/api/resumen";
const RUTA_NC = "/nc/api/resumen";
const URGENTES = "Son urgentes las tareas que vencen hoy o ya han vencido.";
const NC_CALIDAD = {
  pendientes: 14,
  urgentes: 5,
  detalle: `Lo que tiene a su cargo en proyecto y en auditorías. ${URGENTES}`,
};
const NC_TECNICO = {
  pendientes: 4,
  urgentes: 2,
  detalle: `Las tareas y no conformidades de proyecto a su cargo. ${URGENTES}`,
};
const NC_ADMIN = { pendientes: 3, urgentes: 0, detalle: NC_TECNICO.detalle };
/** Lo que contesta No Conformidades a cada persona, por su identificador. */
const NC_DE = new Map<number, typeof NC_CALIDAD>();

/** Una persona que abre las dos aplicaciones con datos reales y una de ejemplo (Condor). */
let conAmbas: Persona;
let calidad: Persona;
let soloExpedientes: Persona;
let soloNc: Persona;
let soloEjemplo: Persona;
let sinNada: Persona;

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  const exp = { idAplicacion: APLICACION.expedientes, permisos: marcar("EsUsuarioTecnico") };
  const nc = { idAplicacion: APLICACION.noConformidades, permisos: marcar("EsUsuarioTecnico") };
  const condor = { idAplicacion: APLICACION.condor, permisos: marcar("EsUsuarioCalidad") };
  conAmbas = await conAcceso(quien, "Persona Prueba71", [exp, nc, condor]);
  soloNc = await conAcceso(quien, "Persona Prueba72", [nc, condor]);
  sinNada = await conAcceso(quien, "Persona Prueba90");
  calidad = await conAcceso(quien, "Persona Prueba87", [
    exp,
    { idAplicacion: APLICACION.noConformidades, permisos: marcar("EsUsuarioCalidad") },
    condor,
  ]);
  soloExpedientes = await conAcceso(quien, "Persona Prueba88", [exp, condor]);
  soloEjemplo = await conAcceso(quien, "Persona Prueba89", [condor]);
  await quien.dispose();
  NC_DE.set(conAmbas.id, NC_TECNICO);
  NC_DE.set(soloNc.id, NC_TECNICO);
  NC_DE.set(calidad.id, NC_CALIDAD);
  NC_DE.set(admin().id, NC_ADMIN);
});

type Contesta = (ruta: Route) => Promise<void> | void;
const ok: Contesta = (ruta) => ruta.fulfill({ status: 200, json: REAL });
/** No Conformidades: la respuesta es la de quien tenga ahora la sesión, también en «Ver como». */
const ncDeLaPersona: Contesta = async (ruta) => {
  const yo = await (await ruta.request().frame().page().request.get("/api/me")).json();
  const suyo = NC_DE.get(yo.usuario.id);
  if (!suyo) return ruta.fulfill({ status: 403, json: { error: "No tiene acceso." } });
  return ruta.fulfill({ status: 200, json: suyo });
};
const error500: Contesta = (ruta) => ruta.fulfill({ status: 500, json: { error: "Fallo" } });
const otraForma: Contesta = (ruta) =>
  ruta.fulfill({ status: 200, json: { pendientes: -1, urgentes: 0, detalle: "x" } });
/** No contesta nunca: la tarjeta tiene que rendirse sola a los 3 segundos. */
const sinRespuesta: Contesta = () => undefined;

/** Una página con la sesión abierta y las aplicaciones con web (y las demás) de mentira. */
async function abrir(
  navegador: Browser,
  quien: { email: string; password: string },
  contesta: Contesta | null = ok,
  ruta = "/",
  contestaNc: Contesta | null = ncDeLaPersona,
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
  const lecturasNc: Request[] = [];
  const resumenes: Request[] = [];
  pagina.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname === RUTA) lecturas.push(r);
    if (pathname === RUTA_NC) lecturasNc.push(r);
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
  let actualNc = contestaNc;
  const poner = async (nueva: Contesta | null) => {
    actual = nueva;
  };
  const ponerNc = async (nueva: Contesta | null) => {
    actualNc = nueva;
  };
  await pagina.route(`**${RUTA}`, (r) => (actual ? actual(r) : r.abort()));
  await pagina.route(`**${RUTA_NC}`, (r) => (actualNc ? actualNc(r) : r.abort()));
  await pagina.goto(ruta);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  return {
    contexto,
    pagina,
    lecturas,
    lecturasNc,
    resumenes,
    contestar: poner,
    contestarNc: ponerNc,
  };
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

const ruta = (id: string) => join(import.meta.dirname, ".resultados", "capturas", `${id}.webp`);
/** Una captura completa de la página, en la carpeta de las capturas del informe. */
const foto = (p: Page, id: string) =>
  p.screenshot({ path: ruta(id), type: "webp", quality: 80, fullPage: true });
/** Una captura del menú lateral. */
const fotoMenu = (p: Page, id: string) =>
  menu(p).screenshot({ path: ruta(id), type: "webp", quality: 80 });

caso("UAT-71", async ({ browser }) => {
  const { pagina, lecturas } = await abrir(browser, soloExpedientes);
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
  const { pagina } = await abrir(browser, conAmbas);
  // Condor aún no entrega datos reales: su número es de ejemplo. Los de las otras dos, no.
  const condor = tarjeta(pagina, "Condor");
  await expect(condor.locator(".big")).toHaveText("4");
  await expect(condor.locator(".cnt")).toContainText("Ejemplo");
  for (const nombre of ["Expedientes", "No Conformidades"]) {
    await expect(tarjeta(pagina, nombre).locator(".cnt"), nombre).not.toContainText("Ejemplo");
  }
  // El ejemplo que aún manda el servidor para No Conformidades (6) no sale mientras se lee de verdad.
  const nc = tarjeta(pagina, "No Conformidades");
  await expect(nc.locator(".big")).toHaveText("4");
  await expect(nc.locator(".dst")).toHaveCount(0);
  await expect(nc).not.toContainText("NC-2026-0093");

  // En el menú, con texto visible y para quien lee en voz alta.
  // Condor solo está en Access: su entrada del menú no es un enlace.
  const enMenu = menu(pagina).locator("li").filter({ hasText: "Condor" });
  await expect(enMenu).toContainText("Ej. 4");
  await expect(enMenu).toContainText("Ejemplo: 4 pendientes, 1 urgentes");
  await expect(entrada(pagina, /Expedientes/)).not.toContainText("Ej.");
  await expect(entrada(pagina, /No Conformidades/)).not.toContainText("Ej.");
  await expect(entrada(pagina, /No Conformidades/)).toHaveAccessibleName(
    /No Conformidades.*4 pendientes, 2 urgentes/,
  );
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
  // Con Expedientes real y Condor de ejemplo (4 pendientes): la suma es solo la de Expedientes.
  const una = await abrir(browser, soloExpedientes);
  await expect(frase(una.pagina)).toContainText(
    "Hay 33 pendientes en 1 aplicación con datos reales, 13 urgentes.",
  );
  await expect(entrada(una.pagina, /^Inicio/)).toContainText("33");
  await expect(entrada(una.pagina, /^Inicio/)).not.toContainText("37");
  await una.contexto.close();

  // Con las dos reales, la suma es la de las dos: 33 + 4 pendientes y 13 + 2 urgentes, sin el ejemplo de Condor.
  const dos = await abrir(browser, conAmbas);
  await expect(frase(dos.pagina)).toHaveText(
    "Hay 37 pendientes en 2 aplicaciones con datos reales, 15 urgentes.",
  );
  await expect(entrada(dos.pagina, /^Inicio/)).toContainText("37");
  await expect(entrada(dos.pagina, /^Inicio/)).not.toContainText("41");
  await dos.contexto.close();

  // Sin ninguna real, nada que sumar: ni frase ni cifra ni ceros.
  const otra = await abrir(browser, soloEjemplo);
  await expect(otra.pagina.locator("article.tile").first()).toBeVisible();
  await expect(frase(otra.pagina)).toHaveCount(0);
  await expect(otra.pagina.getByText(/Hay \d/)).toHaveCount(0);
  await expect(entrada(otra.pagina, /^Inicio/)).not.toContainText(/\d/);
  await otra.contexto.close();

  // Con un fallo, tampoco.
  const falla = await abrir(browser, soloExpedientes, error500);
  await expect(tarjeta(falla.pagina, "Expedientes")).toContainText("No se ha podido leer");
  await expect(falla.pagina.getByText(/Hay \d/)).toHaveCount(0);
  await expect(frase(falla.pagina)).toHaveText("No se han podido leer los datos reales.");
  await expect(entrada(falla.pagina, /^Inicio/)).not.toContainText(/\d/);
  await foto(falla.pagina, "UAT-73");
  await falla.contexto.close();

  // Con las dos caídas, lo mismo.
  const caidas = await abrir(browser, conAmbas, error500, "/", error500);
  await expect(frase(caidas.pagina)).toHaveText("No se han podido leer los datos reales.");
  await expect(entrada(caidas.pagina, /^Inicio/)).not.toContainText(/\d/);
});

caso("UAT-74", async ({ browser }) => {
  for (const [nombre, contesta, espera] of [
    ["500", error500, 8_000],
    ["otra forma", otraForma, 8_000],
    ["sin respuesta", sinRespuesta, 8_000],
  ] as const) {
    const { pagina, lecturas, resumenes, contestar } = await abrir(
      browser,
      soloExpedientes,
      contesta,
    );
    const inicio = Date.now();
    const exp = tarjeta(pagina, "Expedientes");
    const nc = tarjeta(pagina, "Condor");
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
  // Con permiso en No Conformidades pero no en Expedientes (que sale como «Sin acceso»): solo se pregunta a la que abre.
  const una = await abrir(browser, soloNc);
  await expect.poll(() => una.lecturasNc.length).toBe(1);
  await sinPeticiones(una.pagina, una.lecturas);
  await expect(menu(una.pagina).getByText("Sin acceso").first()).toBeVisible();
  await expect(tarjeta(una.pagina, "Expedientes")).toHaveCount(0);
  await expect(tarjeta(una.pagina, "No Conformidades").locator(".big")).toHaveText("4");
  await expect(tarjeta(una.pagina, "Condor").locator(".cnt")).toContainText("Ejemplo");
  await foto(una.pagina, "UAT-75");
  await una.contexto.close();

  // Con Expedientes pero sin No Conformidades: al revés.
  const otra = await abrir(browser, soloExpedientes);
  await expect.poll(() => otra.lecturas.length).toBe(1);
  await sinPeticiones(otra.pagina, otra.lecturasNc);
  await expect(tarjeta(otra.pagina, "No Conformidades")).toHaveCount(0);
  await otra.contexto.close();

  // Sin ninguna aplicación.
  const nada = await abrir(browser, sinNada);
  await expect(nada.pagina.getByRole("heading", { level: 1 })).toBeVisible();
  await nada.pagina.waitForTimeout(1_500);
  expect(nada.lecturas).toHaveLength(0);
  expect(nada.lecturasNc).toHaveLength(0);
  await nada.contexto.close();

  // Quien las tiene, las lee: una sola vez cada una.
  const con = await abrir(browser, conAmbas);
  await expect.poll(() => con.lecturas.length).toBe(1);
  await expect.poll(() => con.lecturasNc.length).toBe(1);
});

caso("UAT-76", async ({ browser }) => {
  const { pagina, lecturas, lecturasNc, resumenes } = await abrir(browser, conAmbas);
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  await expect(tarjeta(pagina, "No Conformidades").locator(".big")).toHaveText("4");
  // Sin sondeo ni al volver a la ventana.
  await pagina.waitForTimeout(4_500);
  await pagina.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await pagina.waitForTimeout(500);
  expect(lecturas).toHaveLength(1);
  expect(lecturasNc).toHaveLength(1);
  expect(resumenes).toHaveLength(1);
  // De fondo: no cuenta como actividad de la persona.
  expect(lecturas[0]?.headers()["x-peticion-de-fondo"]).toBe("1");
  expect(lecturasNc[0]?.headers()["x-peticion-de-fondo"]).toBe("1");
  expect(resumenes[0]?.headers()["x-peticion-de-fondo"]).toBe("1");
  expect(new URL(lecturasNc[0]?.url() ?? "").search).toBe("");
  expect(lecturasNc[0]?.method()).toBe("GET");

  // Al volver de la aplicación, se lee de nuevo, las dos.
  await tarjeta(pagina, "Expedientes").getByRole("link", { name: "Expedientes" }).click();
  await expect(pagina).toHaveURL(/\/expedientes\/$/);
  await pagina.goBack();
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  await expect.poll(() => lecturas.length).toBe(2);
  await expect.poll(() => lecturasNc.length).toBe(2);
  await pagina.waitForTimeout(1_000);
  expect(lecturas).toHaveLength(2);
  expect(lecturasNc).toHaveLength(2);
});

caso("UAT-77", async ({ browser }) => {
  const { contexto, pagina, lecturas, lecturasNc } = await abrir(browser, admin());
  // La administradora ve todas las aplicaciones: lee Expedientes y No Conformidades.
  await expect.poll(() => lecturas.length).toBe(1);
  await expect.poll(() => lecturasNc.length).toBe(1);
  await expect(tarjeta(pagina, "No Conformidades").locator(".big")).toHaveText("3");

  const ver = async (sujeto: Persona) => {
    const r = await pagina.request.post("/api/suplantacion", {
      data: { sujetoId: sujeto.id, motivo: "Comprobar los totales", minutos: 15 },
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(r.ok(), await r.text()).toBe(true);
    lecturas.length = 0;
    lecturasNc.length = 0;
    await pagina.reload();
    await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  };
  const salir = async () => {
    await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
    await expect(pagina.getByRole("dialog")).toBeVisible();
    await pagina.keyboard.press("Escape");
    await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
  };

  // Persona vista con las dos: se leen, con los datos de esa persona (el de No Conformidades es el suyo, no el de la administradora).
  await ver(conAmbas);
  await expect.poll(() => lecturas.length).toBe(1);
  await expect.poll(() => lecturasNc.length).toBe(1);
  await expect(tarjeta(pagina, "Expedientes").locator(".big")).toHaveText("33");
  await expect(tarjeta(pagina, "No Conformidades").locator(".big")).toHaveText("4");
  await expect(tarjeta(pagina, "Expedientes")).toBeVisible();
  await foto(pagina, "UAT-77");
  lecturas.length = 0;
  lecturasNc.length = 0;
  await salir();
  // Al volver a la vista propia se vuelve a leer, y sale su número.
  await expect.poll(() => lecturas.length).toBe(1);
  await expect.poll(() => lecturasNc.length).toBe(1);
  await expect(tarjeta(pagina, "No Conformidades").locator(".big")).toHaveText("3");

  // Persona vista sin ninguna de las dos: no se pregunta a nadie.
  await ver(soloEjemplo);
  await sinPeticiones(pagina, [...lecturas, ...lecturasNc]);
  await expect(tarjeta(pagina, "No Conformidades")).toHaveCount(0);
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
    const { pagina, contexto } = await abrir(browser, soloExpedientes, async (r) => {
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
    await expect(tarjeta(pagina, "Condor").locator(".big")).toBeVisible();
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
    ["normal", soloExpedientes, ok],
    ["con-fallo", soloExpedientes, error500],
    ["sin-datos-reales", soloEjemplo, ok],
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

/** Las capturas de una persona con los dos números reales: el inicio y el menú, a dos anchos. */
async function fotos(p: Page, id: string) {
  for (const ancho of [1280, 390]) {
    await p.setViewportSize({ width: ancho, height: ancho === 1280 ? 900 : 844 });
    await expect(p.locator("article.tile").first()).toBeVisible();
    expect(await sobra(p), `${id} ${ancho}`).toBe(0);
    await foto(p, `${id}-${ancho}-inicio`);
    await fotoMenu(p, `${id}-${ancho}-menu`);
  }
}

caso("UAT-95", async ({ browser }) => {
  const URGENTES_AMBAS = "Hay 37 pendientes en 2 aplicaciones con datos reales, 15 urgentes.";
  for (const [fallida, tipo, contesta] of [
    ["Expedientes", "500", error500],
    ["Expedientes", "otra forma", otraForma],
    ["Expedientes", "sin respuesta", sinRespuesta],
    ["No Conformidades", "500", error500],
    ["No Conformidades", "sin respuesta", sinRespuesta],
  ] as const) {
    const caso = `${fallida}, ${tipo}`;
    const falla = fallida === "Expedientes";
    const { pagina, lecturas, lecturasNc, contestar, contestarNc } = await abrir(
      browser,
      conAmbas,
      falla ? contesta : ok,
      "/",
      falla ? undefined : contesta,
    );
    const inicio = Date.now();
    const sana = tarjeta(pagina, falla ? "No Conformidades" : "Expedientes");
    const mala = tarjeta(pagina, fallida);
    const numeroSana = falla ? "4" : "33";
    const fraseSana = falla
      ? "Hay 4 pendientes en 1 aplicación con datos reales, 2 urgentes."
      : "Hay 33 pendientes en 1 aplicación con datos reales, 13 urgentes.";

    // La que contesta sale sin esperar a la que no lo hace.
    await expect(sana.locator(".big"), caso).toHaveText(numeroSana);
    if (tipo === "sin respuesta") {
      expect(Date.now() - inicio, `${caso}: no espera a la otra`).toBeLessThan(2_500);
      await expect(mala, caso).toContainText("Leyendo…");
      await expect(frase(pagina), caso).toContainText(fraseSana);
    }
    await expect(mala, caso).toContainText("No se ha podido leer el número.", { timeout: 8_000 });
    if (tipo === "sin respuesta") {
      expect(Date.now() - inicio, `${caso}: se rinde a los 3 segundos`).toBeGreaterThanOrEqual(
        1_500,
      );
    }
    // La que falla no enseña ningún número, ni el real ni el de ejemplo; la otra no cambia.
    await expect(mala, caso).not.toContainText(/\b(23|33|13|9|6|4|2)\b/);
    await expect(mala, caso).not.toContainText("Ejemplo");
    await expect(sana.locator(".big"), caso).toHaveText(numeroSana);
    await expect(sana, caso).not.toContainText("No se ha podido");
    await expect(frase(pagina), caso).toHaveText(
      `${fraseSana} Sin contar ${fallida} (no se ha podido leer).`,
    );
    await expect(entrada(pagina, new RegExp(fallida)), caso).toHaveAccessibleName(
      /Contadores no disponibles/,
    );
    await expect(
      entrada(pagina, new RegExp(falla ? "No Conformidades" : "Expedientes")),
      caso,
    ).toHaveAccessibleName(falla ? /4 pendientes, 2 urgentes/ : /33 pendientes, 13 urgentes/);
    await expect(entrada(pagina, /^Inicio/), caso).toContainText(numeroSana);
    // Solo la que falla ofrece reintentar.
    await expect(pagina.getByRole("button", { name: "Reintentar" }), caso).toHaveCount(1);
    await expect(
      mala.getByRole("button", { name: `Reintentar la lectura de ${fallida}` }),
    ).toBeVisible();
    if (tipo === "500") {
      await fotos(pagina, `UAT-95-${falla ? "expedientes" : "nc"}`);
      await pagina.setViewportSize({ width: 1280, height: 900 });
    }

    // Reintentar pregunta solo a esa; la otra ni se mueve.
    const [antesExp, antesNc] = [lecturas.length, lecturasNc.length];
    const antesSana = await sana.textContent();
    let soltar: () => void = () => undefined;
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await (falla ? contestar : contestarNc)(async (ruta) => {
      await retenida;
      await (falla ? ok : ncDeLaPersona)(ruta);
    });
    await mala.getByRole("button", { name: `Reintentar la lectura de ${fallida}` }).click();
    await expect(mala, caso).toContainText("Leyendo…");
    expect(await sana.textContent(), caso).toBe(antesSana);
    soltar();
    await expect(mala.locator(".big"), caso).toHaveText(falla ? "33" : "4");
    expect(lecturas.length - antesExp, caso).toBe(falla ? 1 : 0);
    expect(lecturasNc.length - antesNc, caso).toBe(falla ? 0 : 1);
    await expect(frase(pagina), caso).toHaveText(URGENTES_AMBAS);
    await expect(pagina.getByRole("button", { name: "Reintentar" }), caso).toHaveCount(0);
    await pagina.context().close();
  }
});

/** Cada vez que cambia el número de la tarjeta de No Conformidades, se apunta: así se ve todo lo que se llegó a mostrar. */
const vigilarNc = (p: Page) =>
  p.evaluate(() => {
    const visto: string[] = [];
    (window as unknown as { ncVisto: string[] }).ncVisto = visto;
    const mirar = () => {
      const tarjeta = [...document.querySelectorAll("article.tile")].find((t) =>
        t.querySelector("h3")?.textContent?.includes("No Conformidades"),
      );
      const numero = tarjeta?.querySelector(".big")?.textContent ?? "";
      if (numero && visto.at(-1) !== numero) visto.push(numero);
    };
    new MutationObserver(mirar).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    mirar();
  });
const ncVisto = (p: Page) =>
  p.evaluate(() => (window as unknown as { ncVisto?: string[] }).ncVisto ?? []);

caso("UAT-96", async ({ browser }) => {
  // Una persona de Calidad y un técnico, cada una con su número y su frase, a dos anchos.
  for (const [nombre, quien, numero, urgentes, detalle] of [
    ["calidad", calidad, "14", 5, NC_CALIDAD.detalle],
    ["tecnica", conAmbas, "4", 2, NC_TECNICO.detalle],
  ] as const) {
    const propia = await abrir(browser, quien);
    const nc = tarjeta(propia.pagina, "No Conformidades");
    await expect(nc.locator(".big"), nombre).toHaveText(numero);
    await expect(nc, nombre).toContainText(`${urgentes} urgentes`);
    await expect(nc.getByText(detalle), nombre).toBeVisible();
    await expect(tarjeta(propia.pagina, "Expedientes").locator(".big"), nombre).toHaveText("33");
    await expect(tarjeta(propia.pagina, "Expedientes").getByText(DETALLE), nombre).toBeVisible();
    await fotos(propia.pagina, `UAT-96-${nombre}`);
    await propia.contexto.close();
  }

  const { contexto, pagina, lecturasNc, contestarNc } = await abrir(browser, admin());
  const numero = () => tarjeta(pagina, "No Conformidades").locator(".big");
  await expect(numero()).toHaveText("3");
  await vigilarNc(pagina);

  /** Cambia de persona sin recargar y comprueba que, hasta que contesta la aplicación, no se ve ningún número. */
  const sinVerElAnterior = async (
    cambiar: () => Promise<void>,
    anterior: string,
    nuevo: string,
  ) => {
    const desde = (await ncVisto(pagina)).length;
    let soltar: () => void = () => undefined;
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await contestarNc(async (ruta) => {
      await retenida;
      await ncDeLaPersona(ruta);
    });
    await cambiar();
    await expect(tarjeta(pagina, "No Conformidades")).toContainText("Leyendo…");
    await expect(numero()).toHaveText("—");
    soltar();
    await expect(numero()).toHaveText(nuevo);
    await contestarNc(ncDeLaPersona);
    const vistos = (await ncVisto(pagina)).slice(desde);
    expect(vistos, `de ${anterior} a ${nuevo}`).not.toContain(anterior);
    expect(vistos.at(-1)).toBe(nuevo);
  };
  const verComo = (p: Persona) => async () => {
    await menu(pagina)
      .getByRole("link", { name: /Personas/ })
      .click();
    await pagina.getByLabel("Buscar por nombre").fill(p.nombre);
    await pagina
      .getByRole("button", { name: `Ver como ${p.nombre}`, exact: true })
      .first()
      .click();
    await pagina.getByLabel("Motivo", { exact: false }).first().fill("Comprobar los números");
    await pagina.getByRole("button", { name: /^Empezar a ver como/ }).click();
    await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  };
  const salir = async () => {
    await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
    await expect(pagina.getByRole("dialog")).toBeVisible();
    await pagina.keyboard.press("Escape");
    await expect(pagina.getByRole("dialog")).toHaveCount(0);
  };
  await pagina.evaluate(() => {
    (window as unknown as { marca: boolean }).marca = true;
  });
  const sigueLaPagina = () =>
    pagina
      .evaluate(() => (window as unknown as { marca?: boolean }).marca === true)
      // Mientras se recarga, la página de antes ya no está.
      .catch(() => false);

  // «Ver como» una persona de Calidad, y salir: sin recargar, cada una con su número.
  await sinVerElAnterior(verComo(calidad), "3", "14");
  await expect(tarjeta(pagina, "No Conformidades")).toContainText("5 urgentes");
  await expect(tarjeta(pagina, "No Conformidades").getByText(NC_CALIDAD.detalle)).toBeVisible();
  await sinVerElAnterior(salir, "14", "3");
  // Al volver a la vista propia, vuelve a verse el suyo.
  await expect(tarjeta(pagina, "No Conformidades")).not.toContainText(/\d+ urgentes/);

  // «Ver como» un técnico, y de ahí «Actuar como»: es la misma persona, así que su número no cambia ni se pierde.
  await sinVerElAnterior(verComo(conAmbas), "3", "4");
  const desdeActuar = (await ncVisto(pagina)).length;
  await pagina.getByRole("button", { name: /^Actuar como/ }).click();
  await pagina.getByLabel("Motivo para actuar").fill("Corregir lo que me ha pedido");
  await pagina.getByRole("button", { name: /^Empezar a actuar como/ }).click();
  await expect(pagina.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
  await expect(numero()).toHaveText("4");
  await pagina.waitForTimeout(1_000);
  // Es la misma persona: el número no desaparece ni cambia por el camino.
  expect((await ncVisto(pagina)).slice(desdeActuar)).toEqual([]);
  await sinVerElAnterior(salir, "4", "3");
  expect(await sigueLaPagina(), "no se ha recargado").toBe(true);

  // La sesión caduca y entra otra persona: la página se recarga y no queda ni un número de la anterior.
  await contexto.clearCookies();
  await menu(pagina)
    .getByRole("link", { name: /Mi perfil/ })
    .first()
    .click();
  const caducada = pagina.getByRole("dialog", { name: "La sesión ha caducado" });
  await expect(caducada).toBeVisible();
  await caducada.getByLabel("Correo electrónico").fill(calidad.email);
  await caducada.getByLabel("Contraseña", { exact: true }).fill(calidad.password);
  await caducada.getByRole("button", { name: "Entrar" }).click();
  await expect.poll(sigueLaPagina).toBe(false);
  // El menú ya ha leído; el inicio lee otra vez al abrirse, con el número a la vista. Hasta que esa lectura acaba,
  // volver a la página no lanza otra.
  await expect(entrada(pagina, /No Conformidades/)).toContainText("14");
  const leidaPorElInicio = pagina.waitForResponse((r) => new URL(r.url()).pathname === RUTA_NC);
  await menu(pagina)
    .getByRole("link", { name: /^Inicio/ })
    .click();
  await (await leidaPorElInicio).finished();
  await expect(numero()).toHaveText("14");
  await expect(tarjeta(pagina, "No Conformidades")).not.toContainText(NC_ADMIN.detalle);
  await vigilarNc(pagina);
  await pagina.evaluate(() => {
    (window as unknown as { marca: boolean }).marca = true;
  });

  // Volver con «Atrás» a la página tal como estaba, con la misma persona: se lee de nuevo y no se recarga.
  const alVolver = () =>
    pagina.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
  const previas = lecturasNc.length;
  await alVolver();
  await expect.poll(() => lecturasNc.length).toBe(previas + 1);
  expect(await sigueLaPagina()).toBe(true);
  await expect(numero()).toHaveText("14");

  // Y si mientras tanto ha entrado otra persona en el navegador: se recarga, no se lee con la identidad de la página.
  const entra = await contexto.request.post("/api/auth/login", {
    data: { email: conAmbas.email, password: conAmbas.password },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(entra.status()).toBe(204);
  await alVolver();
  await expect.poll(sigueLaPagina).toBe(false);
  await expect(numero()).toHaveText("4");
  expect(await ncVisto(pagina)).not.toContain("14");
  await contexto.close();
});
