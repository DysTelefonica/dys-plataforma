import { expect, type Locator, type Page } from "@playwright/test";
import { captura, constancia, respuestaDeMe, test, titulo } from "./ayudas.js";
import type { Puerta } from "./puerta.js";

const PROXIMAMENTE = "Próximamente";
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
/** Las de «Auditorías» que ya están: su dirección y el título de su página. */
const BUSCAR_AUDITORIAS = [
  ["Buscar auditorías", "auditorias", "Auditorías"],
  ["Buscar NC auditorías", "nc-auditoria", "No conformidades de auditoría"],
] as const;
const AUDITORIAS = ["Nueva auditoría", "Nueva NC de auditoría"];
const SEGUIMIENTO = "Seguimiento";
const conNota = (nombres: string[], nota = PROXIMAMENTE) => nombres.map((n) => `${n}${nota}`);
const MENU_COMPLETO = [
  "Inicio",
  BUSCAR,
  NUEVA,
  SEGUIMIENTO,
  ...PROYECTOS.map(([, nombre]) => nombre),
  ...BUSCAR_AUDITORIAS.map(([nombre]) => nombre),
  SEGUIMIENTO,
  ...conNota(AUDITORIAS),
  `Ayuda${PROXIMAMENTE}`,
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

for (const [i, [nombre, ruta, cabecera]] of BUSCAR_AUDITORIAS.entries()) {
  const id = `MU0${i + 6}`;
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

for (const [i, nombre] of AUDITORIAS.entries()) {
  const id = `MU${String(i + 9).padStart(2, "0")}`;
  test(titulo(id), async ({ page: p, abrir }) => {
    for (const papel of ["administrador", "calidad"] as const) {
      await entrar(p, await abrir(PASES[papel]));
      const entrada = await noDisponible(p, "Auditorías", nombre, PROXIMAMENTE);
      await captura(entrada, id, `-${papel}`);
    }
    await entrar(p, await abrir(PASES.tecnico));
    await expect(grupo(p, "Auditorías")).toHaveCount(0);
    await expect(menu(p)).not.toContainText(/auditoría/i);
    await expect(menu(p).getByRole("button", { name: nombre })).toHaveCount(0);
    await captura(menu(p), id, "-tecnico");
  });
}

test(titulo("MU11"), async ({ page: p, abrir }) => {
  for (const papel of ["administrador", "calidad", "tecnico"] as const) {
    await entrar(p, await abrir(PASES[papel]));
    await captura(await noDisponible(p, "Ayuda", "Ayuda", PROXIMAMENTE), "MU11", `-${papel}`);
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
    `Ayuda${PROXIMAMENTE}`,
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
  await llegaA(p, enlace(p, "Mejoras y propuestas"), puerta, "/desarrollo/tareas/nc");
});

test(titulo("MU17"), async ({ page: p, abrir }) => {
  const puerta = await abrir(PASES.tecnico);
  await entrar(p, puerta);
  const foco = p.locator(":focus");
  const recorrido = [
    "Saltar al contenido",
    "Cambiar de aplicación. Está en No Conformidades",
    "Notificaciones",
    "Inicio",
    BUSCAR,
    `Nueva no conformidad${RESTRINGIDA}`,
    SEGUIMIENTO,
    `Tipos${RESTRINGIDA}`,
    `Informe indicador${RESTRINGIDA}`,
    `Ayuda${PROXIMAMENTE}`,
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
