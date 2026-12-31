import { expect, type Locator, type Page } from "@playwright/test";
import { captura, constancia, respuestaDeMe, test, titulo } from "./ayudas.js";
import type { Puerta } from "./puerta.js";

const RESTRINGIDA = "Solo Calidad y administradores";

const PASES = {
  administrador: { permisos: { EsUsuarioAdministrador: true } },
  calidad: { permisos: { EsUsuarioCalidad: true } },
  tecnico: { permisos: { EsUsuarioTecnico: true } },
  general: { permisos: {}, cambios: { admin_general: true } },
};

const BUSCAR = "Buscar no conformidad";
const NUEVA = "Nueva no conformidad";
/** Los de «Proyectos» que un técnico no puede usar: su caso, su dirección y el título de su página. */
const PROYECTOS = [
  ["MU04", "Tipos", "tipos", "Tipos de no conformidad"],
  ["MU05", "Informe indicador", "indicadores", "Indicadores de proyecto"],
] as const;
/** Las de «Auditorías», con su caso: su dirección y el título de su página o de la ventana que abre. */
const BUSCAR_AUDITORIAS = [
  ["MU06", "Buscar auditorías", "auditorias", "Auditorías"],
  ["MU07", "Buscar NC auditorías", "nc-auditoria", "No conformidades de auditoría"],
] as const;
const NUEVAS_AUDITORIAS = [
  ["MU09", "Nueva auditoría", "nueva-auditoria", "Nueva auditoría"],
  ["MU10", "Nueva NC de auditoría", "nueva-nc-auditoria", "Alta de no conformidad de auditoría"],
] as const;
const SEGUIMIENTO = "Seguimiento";
const MENU_COMPLETO = [
  "Inicio",
  BUSCAR,
  NUEVA,
  SEGUIMIENTO,
  ...PROYECTOS.map(([, nombre]) => nombre),
  ...BUSCAR_AUDITORIAS.map(([, nombre]) => nombre),
  SEGUIMIENTO,
  ...NUEVAS_AUDITORIAS.map(([, nombre]) => nombre),
  "Ayuda",
  "Catálogo de funciones",
  "Mejoras y propuestas",
];

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
const grupo = (p: Page, nombre: string) => menu(p).getByRole("list", { name: nombre, exact: true });
/** Alta, para que en la captura quepa el menú entero. */
const VENTANA_ALTA = { width: 1366, height: 860 };
const enlace = (p: Page, nombre: string) => menu(p).getByRole("link", { name: nombre });

async function entrar(p: Page, puerta: Puerta): Promise<{ estado: number; cuerpo: string }> {
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/nc/`));
  expect(me.estado).toBe(200);
  await expect(menu(p)).toBeVisible();
  return me;
}

/** La entrada está, dice por qué no se puede usar y pulsarla no lleva a ningún sitio. */
async function noDisponible(p: Page, lista: string, nombre: string, nota: string) {
  const entrada = grupo(p, lista).getByRole("button", { name: `${nombre} ${nota}`, exact: true });
  await expect(entrada).toBeVisible();
  await expect(entrada).toHaveAttribute("aria-disabled", "true");
  await expect(grupo(p, lista).getByRole("link", { name: nombre })).toHaveCount(0);
  const antes = p.url();
  await entrada.click({ force: true });
  await expect(menu(p)).toBeVisible();
  expect(p.url()).toBe(antes);
  return entrada;
}

test(titulo("MU01"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "tecnico"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    const entrada = grupo(p, "Proyectos").getByRole("link", { name: BUSCAR, exact: true });
    await expect(entrada).not.toHaveAttribute("aria-current");
    await entrada.click();
    await expect(p.getByRole("heading", { name: "No conformidades de proyecto" })).toBeVisible();
    expect(p.url()).toBe(`${puerta.url}/nc/proyecto`);
    await expect(entrada).toHaveAttribute("aria-current", "page");
    await captura(menu(p), "MU01", `-${papel}`);
  }
});

test(titulo("MU02"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    const entrada = grupo(p, "Proyectos").getByRole("link", { name: NUEVA, exact: true });
    await entrada.click();
    await expect(
      p.getByRole("heading", { name: "Alta de no conformidad de proyecto" }),
    ).toBeVisible();
    expect(p.url()).toBe(`${puerta.url}/nc/nueva`);
    await expect(entrada).toHaveAttribute("aria-current", "page");
    await captura(menu(p), "MU02", `-${papel}`);
  }
  await entrar(p, await abrir(PASES.tecnico));
  await captura(await noDisponible(p, "Proyectos", NUEVA, RESTRINGIDA), "MU02", "-tecnico");
});

test(titulo("MU03"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "tecnico"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    const entrada = grupo(p, "Proyectos").getByRole("link", { name: SEGUIMIENTO });
    await entrada.click();
    await expect(p.getByRole("heading", { name: "Seguimiento de proyecto" })).toBeVisible();
    expect(p.url()).toBe(`${puerta.url}/nc/seguimiento`);
    await expect(entrada).toHaveAttribute("aria-current", "page");
    await captura(menu(p), "MU03", `-${papel}`);
  }
});

for (const [id, nombre, ruta, cabecera] of PROYECTOS) {
  test(titulo(id), async ({ page: p, abrir }) => {
    for (const papel of ["administrador", "calidad"] as const) {
      const puerta = await abrir(PASES[papel]);
      await entrar(p, puerta);
      const entrada = grupo(p, "Proyectos").getByRole("link", { name: nombre, exact: true });
      await entrada.click();
      await expect(p.getByRole("heading", { name: cabecera })).toBeVisible();
      expect(p.url()).toBe(`${puerta.url}/nc/${ruta}`);
      await expect(entrada).toHaveAttribute("aria-current", "page");
      await captura(menu(p), id, `-${papel}`);
    }
    await entrar(p, await abrir(PASES.tecnico));
    await captura(await noDisponible(p, "Proyectos", nombre, RESTRINGIDA), id, "-tecnico");
  });
}

for (const [id, nombre, ruta, cabecera] of [...BUSCAR_AUDITORIAS, ...NUEVAS_AUDITORIAS]) {
  test(titulo(id), async ({ page: p, abrir }) => {
    for (const papel of ["administrador", "calidad"] as const) {
      const puerta = await abrir(PASES[papel]);
      await entrar(p, puerta);
      const entrada = grupo(p, "Auditorías").getByRole("link", { name: nombre, exact: true });
      await entrada.click();
      await expect(p.getByRole("heading", { name: cabecera, exact: true })).toBeVisible();
      expect(p.url()).toBe(`${puerta.url}/nc/${ruta}`);
      await expect(entrada).toHaveAttribute("aria-current", "page");
      await captura(menu(p), id, `-${papel}`);
    }
    await entrar(p, await abrir(PASES.tecnico));
    await expect(menu(p)).not.toContainText(/auditoría/i);
    await captura(menu(p), id, "-tecnico");
  });
}

test(titulo("MU08"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    const entrada = grupo(p, "Auditorías").getByRole("link", { name: SEGUIMIENTO });
    await entrada.click();
    await expect(p.getByRole("heading", { name: "Seguimiento de auditorías" })).toBeVisible();
    expect(p.url()).toBe(`${puerta.url}/nc/seguimiento-auditorias`);
    await expect(entrada).toHaveAttribute("aria-current", "page");
    await captura(menu(p), "MU08", `-${papel}`);
  }
  await entrar(p, await abrir(PASES.tecnico));
  await expect(menu(p)).not.toContainText(/auditoría/i);
  await captura(menu(p), "MU08", "-tecnico");
});

test(titulo("MU11"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "tecnico"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    const entrada = grupo(p, "Ayuda").getByRole("link", { name: "Ayuda", exact: true });
    await entrada.click();
    await expect(p.getByRole("heading", { name: "Ayuda de No Conformidades" })).toBeVisible();
    expect(p.url()).toBe(`${puerta.url}/nc/ayuda`);
    await expect(entrada).toHaveAttribute("aria-current", "page");
    await captura(menu(p), "MU11", `-${papel}`);
  }
});

/** Pulsa el enlace y comprueba a qué dirección exacta llega, en la misma pestaña. */
async function llegaA(p: Page, origen: Locator, puerta: Puerta, direccion: string) {
  await origen.click();
  await expect(p.getByRole("heading", { name: "Servicios comunes de prueba" })).toBeVisible();
  await expect(p.getByText(`Dirección: ${direccion}`, { exact: true })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}${direccion}`);
  expect(p.context().pages()).toHaveLength(1);
}

test(titulo("MU12"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "tecnico"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    await captura(enlace(p, "Catálogo de funciones"), "MU12", `-${papel}-a-menu`);
    await llegaA(p, enlace(p, "Catálogo de funciones"), puerta, "/desarrollo/catalogo/nc");
    await captura(p, "MU12", `-${papel}-b-destino`);
  }
});

test(titulo("MU13"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "general"] as const) {
    const puerta = await abrir(PASES[papel]);
    await entrar(p, puerta);
    await captura(enlace(p, "Mejoras y propuestas"), "MU13", `-${papel}-a-menu`);
    await llegaA(p, enlace(p, "Mejoras y propuestas"), puerta, "/desarrollo/tareas/nc");
    await captura(p, "MU13", `-${papel}-b-destino`);
  }
  const puerta = await abrir(PASES.tecnico);
  const me = await entrar(p, puerta);
  expect(JSON.parse(me.cuerpo).tablero).toBe(false);
  await expect(p.getByText("Mejoras y propuestas")).toHaveCount(0);
  await expect(p.locator('a[href*="tareas"]')).toHaveCount(0);
  await captura(menu(p), "MU13", "-tecnico");
  constancia("MU13", p, puerta, me);
});

test(titulo("MU14"), async ({ page: p, abrir }) => {
  await p.setViewportSize(VENTANA_ALTA);
  const calidad = await abrir(PASES.calidad);
  const meCalidad = await entrar(p, calidad);
  await expect(menu(p).getByRole("listitem")).toHaveText(MENU_COMPLETO);
  await expect(enlace(p, "Mejoras y propuestas")).toBeInViewport({ ratio: 1 });
  await captura(p, "MU14", "-a-calidad");
  constancia("MU14-a-calidad", p, calidad, meCalidad);

  const tecnico = await abrir(PASES.tecnico);
  const meTecnico = await entrar(p, tecnico);
  await expect(menu(p).getByRole("listitem")).toHaveText([
    "Inicio",
    BUSCAR,
    `Nueva no conformidad${RESTRINGIDA}`,
    SEGUIMIENTO,
    `Tipos${RESTRINGIDA}`,
    `Informe indicador${RESTRINGIDA}`,
    "Ayuda",
    "Catálogo de funciones",
  ]);
  await captura(p, "MU14", "-b-tecnico");
  constancia("MU14-b-tecnico", p, tecnico, meTecnico);
});

test(titulo("MU15"), async ({ page: p, abrir }) => {
  await p.setViewportSize(VENTANA_ALTA);
  for (const papel of ["administrador", "general"] as const) {
    const puerta = await abrir(PASES[papel]);
    const me = await entrar(p, puerta);
    await expect(menu(p).getByRole("listitem")).toHaveText(MENU_COMPLETO);
    await expect(enlace(p, "Mejoras y propuestas")).toBeInViewport({ ratio: 1 });
    await captura(p, "MU15", `-${papel}`);
    constancia(`MU15-${papel}`, p, puerta, me);
  }
});

/**
 * La cabecera cabe en `ancho`: la página no se ensancha y cada control se ve entero, sin pisar a otro y, los botones, con
 * 40 px o más de lado.
 */
async function cabeceraCabe(p: Page, ancho: number) {
  const cajas: { nombre: string; x: number; y: number; w: number; h: number; boton: boolean }[] =
    [];
  for (const c of await p.locator("header.top").locator("button:visible, a:visible").all()) {
    const caja = await c.boundingBox();
    const nombre = ((await c.getAttribute("title")) ?? (await c.textContent()) ?? "")
      .trim()
      .slice(0, 30);
    if (!caja) throw new Error(`Sin caja: ${nombre}`);
    cajas.push({
      nombre,
      x: Math.round(caja.x),
      y: Math.round(caja.y),
      w: Math.round(caja.width),
      h: Math.round(caja.height),
      boton: (await c.evaluate((e) => e.tagName)) === "BUTTON",
    });
  }
  const detalle = JSON.stringify(
    cajas.map((c) => `${c.nombre} x=${c.x}..${c.x + c.w} y=${c.y} h=${c.h}`),
  );
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
    `página a ${ancho}: ${detalle}`,
  ).toBeLessThanOrEqual(ancho);
  for (const [i, c] of cajas.entries()) {
    expect(c.x, `${c.nombre} a ${ancho}: ${detalle}`).toBeGreaterThanOrEqual(0);
    expect(c.x + c.w, `${c.nombre} a ${ancho}: ${detalle}`).toBeLessThanOrEqual(ancho);
    if (c.boton) expect(Math.min(c.w, c.h), `${c.nombre} a ${ancho}`).toBeGreaterThanOrEqual(40);
    for (const otro of cajas.slice(i + 1)) {
      const separados =
        c.x + c.w <= otro.x ||
        otro.x + otro.w <= c.x ||
        c.y + c.h <= otro.y ||
        otro.y + otro.h <= c.y;
      expect(separados, `${c.nombre} pisa a ${otro.nombre} a ${ancho}: ${detalle}`).toBe(true);
    }
  }
}

/** El botón de ayuda y su panel, con la ayuda cerrada y abierta, a cada ancho. */
async function ayudaCabe(p: Page, anchos: readonly number[]) {
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  for (const ancho of anchos) {
    await p.setViewportSize({ width: ancho, height: 740 });
    await expect(boton).toHaveAttribute("aria-expanded", "false");
    await cabeceraCabe(p, ancho);
    await captura(p, "MU16", `-c-ayuda-${ancho}-cerrada`);
    // Con el teclado: se abre desde el botón y Escape, con el foco dentro, lo devuelve al botón.
    await boton.focus();
    await p.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await cabeceraCabe(p, ancho);
    const caja = await panel.boundingBox();
    expect(caja?.x, `panel a ${ancho}`).toBeGreaterThanOrEqual(0);
    expect((caja?.x ?? 0) + (caja?.width ?? 0), `panel a ${ancho}`).toBeLessThanOrEqual(ancho);
    for (const c of await panel.locator("button:visible").all()) {
      const b = await c.boundingBox();
      expect(b?.x, `${await c.textContent()} a ${ancho}`).toBeGreaterThanOrEqual(0);
      expect(
        (b?.x ?? 0) + (b?.width ?? 0),
        `${await c.textContent()} a ${ancho}`,
      ).toBeLessThanOrEqual(ancho);
      expect(
        Math.min(b?.width ?? 0, b?.height ?? 0),
        `${await c.textContent()} a ${ancho}`,
      ).toBeGreaterThanOrEqual(40);
    }
    // Letra blanca sobre azul: la cabecera da su color a los enlaces que lleva dentro, y el panel cuelga de ella.
    await expect(panel.getByRole("link", { name: "Abrir Centro de Ayuda completo" })).toHaveCSS(
      "color",
      "rgb(255, 255, 255)",
    );
    await captura(p, "MU16", `-c-ayuda-${ancho}-abierta`);
    await p.keyboard.press("Tab");
    await expect(panel.locator(":focus")).toHaveCount(1);
    await p.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(boton).toBeFocused();
  }
}

/** Con un diálogo modal abierto, «?» no abre la ayuda y Escape lo cierra a él sin tocar el panel. */
async function ayudaConDialogo(p: Page) {
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const dialogo = p.locator("dialog#dialogo-prueba");
  // Ninguna pantalla de esta aplicación abre un diálogo sin la base de datos: se abre uno modal en la página.
  const abrirDialogo = () =>
    p.evaluate(() => {
      document.querySelector("dialog#dialogo-prueba")?.remove();
      const d = document.createElement("dialog");
      d.id = "dialogo-prueba";
      d.innerHTML = '<button type="button">Aceptar</button>';
      document.body.append(d);
      d.showModal();
    });
  await abrirDialogo();
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(dialogo).not.toHaveAttribute("open", "");
  await expect(panel).toHaveCount(0);
  await p.keyboard.press("?");
  await expect(panel).toBeVisible();
  await abrirDialogo();
  await p.keyboard.press("Escape");
  await expect(dialogo).not.toHaveAttribute("open", "");
  await expect(panel).toBeVisible();
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await p.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
}

/** Con la franja de suplantación encima de la cabecera, el panel nace debajo y pulsar «?» lo cierra. */
async function ayudaConFranja(p: Page, puerta: Puerta) {
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const cabecera = p.locator("header.top");
  await p.route("**/api/me", async (route) => {
    const resp = await route.fetch();
    const datos = (await resp.json()) as Record<string, unknown>;
    await route.fulfill({
      response: resp,
      json: { ...datos, suplantacion: { actor: "Persona Prueba05", modo: "ver" } },
    });
  });
  try {
    await entrar(p, puerta);
    await expect(p.getByText(/Estás viendo como/)).toBeVisible();
    for (const tamano of [
      { width: 1366, height: 720 },
      { width: 390, height: 844 },
    ]) {
      await p.setViewportSize(tamano);
      // Nace en su sitio: se mide en cuanto está en la página, antes de que se pinte.
      const alNacer = await boton.evaluate(async (b: HTMLElement) => {
        b.click();
        for (let i = 0; i < 10; i++) await Promise.resolve();
        const abajo = b.closest("header")?.getBoundingClientRect().bottom ?? 0;
        const nacido = document.getElementById("panel-ayuda-contextual");
        return nacido && nacido.getBoundingClientRect().top - abajo;
      });
      expect(alNacer, `al abrirse a ${tamano.width}x${tamano.height}`).toBeGreaterThanOrEqual(-1);
      await expect(panel).toBeVisible();
      const [headerBox, drawerBox] = await Promise.all([
        cabecera.boundingBox(),
        panel.boundingBox(),
      ]);
      expect(headerBox, `cabecera a ${tamano.width}x${tamano.height}`).not.toBeNull();
      expect(drawerBox, `panel a ${tamano.width}x${tamano.height}`).not.toBeNull();
      if (!headerBox || !drawerBox) continue;
      expect(
        drawerBox.y,
        `panel tapa la cabecera a ${tamano.width}x${tamano.height}`,
      ).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
      await boton.click();
      await expect(panel).toHaveCount(0);
    }
  } finally {
    await p.unroute("**/api/me");
  }
}

/** Ciclo completo del atajo «?» (WCAG 2.1.4): desactivar, persistir tras recarga y reactivar sin mover foco. */
async function ayudaAtajoTeclado(p: Page) {
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const casilla = panel.getByRole("checkbox", { name: "Activar atajo de teclado «?»" });

  // a. Pulsar «?» abre el panel.
  await p.keyboard.press("?");
  await expect(panel).toBeVisible();
  await expect(casilla).toBeChecked();

  // b. Desmarcar la casilla, cerrar con Escape y pulsar «?» no vuelve a abrir el panel.
  await casilla.uncheck();
  await expect(casilla).not.toBeChecked();
  await p.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);

  // c. Tras recargar la página, la preferencia en localStorage sigue desactivando «?».
  await p.reload();
  await expect(menu(p)).toBeVisible();
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);

  // d. Abrir desde el botón de cabecera, marcar la casilla sin mover el foco y pulsar «?» cierra el panel.
  await boton.click();
  await expect(panel).toBeVisible();
  await expect(casilla).not.toBeChecked();
  await casilla.check();
  await expect(casilla).toBeChecked();
  await expect(casilla).toBeFocused();
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);
}

test(titulo("MU16"), async ({ page: p, abrir }) => {
  await p.setViewportSize({ width: 360, height: 740 });
  const puerta = await abrir(PASES.calidad);
  await entrar(p, puerta);
  await captura(p, "MU16", "-a-al-abrir");
  const entradas = menu(p).getByRole("listitem");
  await expect(entradas).toHaveText(MENU_COMPLETO);
  for (const entrada of await entradas.all()) {
    await entrada.scrollIntoViewIfNeeded();
    await expect(entrada).toBeInViewport({ ratio: 0.99 });
  }
  await captura(p, "MU16", "-b-listas-desplazadas");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // Y la ayuda de la cabecera, a 360 y 390 (y a ordenador, para la captura).
  await ayudaCabe(p, [360, 390, 1280]);
  await ayudaConDialogo(p);
  await ayudaAtajoTeclado(p);
  await ayudaConFranja(p, puerta);
  await p.setViewportSize({ width: 360, height: 740 });
  await llegaA(p, enlace(p, "Mejoras y propuestas"), puerta, "/desarrollo/tareas/nc");
});

test(titulo("MU17"), async ({ page: p, abrir }) => {
  const puerta = await abrir(PASES.tecnico);
  await entrar(p, puerta);
  const foco = p.locator(":focus");
  const recorrido = [
    "Saltar al contenido",
    "Cambiar de aplicación. Está en No Conformidades",
    "Ayuda de esta pantalla",
    "Tema: Como el equipo",
    "Notificaciones",
    "Inicio",
    BUSCAR,
    `Nueva no conformidad${RESTRINGIDA}`,
    SEGUIMIENTO,
    `Tipos${RESTRINGIDA}`,
    `Informe indicador${RESTRINGIDA}`,
    "Ayuda",
    "Catálogo de funciones",
  ];
  for (const texto of recorrido) {
    await p.keyboard.press("Tab");
    await expect(foco).toHaveText(texto);
    await expect(foco).toBeInViewport();
    await expect(foco).toHaveCSS("outline-style", "solid");
    await expect(foco).toHaveCSS("outline-width", "3px");
    if (texto === "Saltar al contenido") await captura(p, "MU17", "-a-saltar");
    if (texto.startsWith("Tipos")) {
      await p.keyboard.press("Enter");
      await p.keyboard.press("Space");
      await expect(foco).toHaveText(texto);
      expect(p.url()).toBe(`${puerta.url}/nc/`);
      await captura(p, "MU17", "-b-no-disponible");
    }
  }
  await captura(p, "MU17", "-c-enlace");
  await p.keyboard.press("Enter");
  await expect(p.getByText("Dirección: /desarrollo/catalogo/nc", { exact: true })).toBeVisible();

  await entrar(p, puerta);
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  expect(p.url()).toBe(`${puerta.url}/nc/#main`);
  // Desde el contenido ya no se vuelve a pasar por el menú.
  await p.keyboard.press("Tab");
  await expect(menu(p).locator(":focus")).toHaveCount(0);
});
