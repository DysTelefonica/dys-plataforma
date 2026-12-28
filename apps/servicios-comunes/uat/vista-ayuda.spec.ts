import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { abrirDetalle, api, captura, entrar, tarjeta } from "./ayudas.js";
import { CASOS } from "./casos.js";

/*
 * UAT de la ayuda de la aplicación. Va después de `tablero.spec.ts` (los ficheros corren por orden alfabético y en
 * un solo proceso) y da de alta una sola tarea: lo que cuentan los casos del tablero no cambia.
 */

const TAREA = "Revisar la ayuda en pantalla";
const ANCHOS = [
  ["360", 360, 740],
  ["390", 390, 844],
  ["1366", 1366, 768],
] as const;

const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};

const boton = (p: Page) =>
  p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
const panel = (p: Page) => p.locator("#panel-ayuda-contextual");
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Desarrollo" });
const titulos = (p: Page) => panel(p).locator(".ayuda-drawer-toggle strong");
const h1 = (p: Page) => p.getByRole("heading", { level: 1 });

async function caja(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("El elemento no está en pantalla");
  return b;
}
/** Lo que sobra a lo ancho: con algo mal puesto, la página se desborda. */
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** El panel de la ayuda cabe entero en la ventana y no se desplaza él: solo lo hace su cuerpo. */
async function panelCabe(p: Page, ancho: number, alto: number) {
  const c = await caja(panel(p));
  expect(c.x).toBeGreaterThanOrEqual(0);
  expect(c.x + c.width).toBeLessThanOrEqual(ancho);
  expect(c.y + c.height).toBeLessThanOrEqual(alto + 1);
  const desplaza = await panel(p).evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(desplaza, "el panel entero no se desplaza").toBeLessThanOrEqual(0);
  await expect(panel(p).locator(".ayuda-drawer-cuerpo")).toHaveCSS("overflow-y", "auto");
}

caso("UAT-47", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  await expect(h1(p)).toContainText("Tareas de desarrollo");
  await expect(panel(p)).toHaveCount(0);

  // Con el ratón: abre con los artículos de esta pantalla y el perfil de la persona.
  await boton(p).click();
  await expect(panel(p)).toBeVisible();
  await expect(boton(p)).toHaveAttribute("aria-expanded", "true");
  await expect(panel(p).getByRole("heading", { name: "Ayuda de esta pantalla" })).toBeVisible();
  await expect(panel(p)).toContainText("Tareas de desarrollo · Administración general");
  await expect(titulos(p).filter({ hasText: "Mover una tarjeta" })).toHaveCount(1);
  await captura(p, "UAT-47", "-a-abierta");
  await boton(p).click();
  await expect(panel(p)).toHaveCount(0);

  // Con el teclado: Intro abre, el tabulador entra en el panel y Escape cierra devolviendo el foco al botón.
  await boton(p).focus();
  await p.keyboard.press("Enter");
  await expect(panel(p)).toBeVisible();
  await p.keyboard.press("Tab");
  await expect(panel(p).locator(":focus")).toHaveCount(1);
  await p.keyboard.press("Escape");
  await expect(panel(p)).toHaveCount(0);
  await expect(boton(p)).toBeFocused();

  // La tecla «?» abre y cierra.
  await h1(p).click();
  await p.keyboard.press("?");
  await expect(panel(p)).toBeVisible();
  await p.keyboard.press("?");
  await expect(panel(p)).toHaveCount(0);

  // «Cerrar ayuda» cierra y devuelve el foco; un clic fuera también cierra.
  await boton(p).click();
  await panel(p).getByRole("button", { name: "Cerrar ayuda" }).click();
  await expect(panel(p)).toHaveCount(0);
  await expect(boton(p)).toBeFocused();
  await boton(p).click();
  await h1(p).click();
  await expect(panel(p)).toHaveCount(0);

  // El enlace al Centro de Ayuda dice desde qué pantalla se llegó.
  await boton(p).click();
  await panel(p).getByRole("link", { name: "Abrir Centro de Ayuda completo" }).click();
  await expect(p).toHaveURL(/\/desarrollo\/ayuda\?desde=%2F$/);
  await expect(h1(p)).toHaveText("Ayuda de Desarrollo");
  await expect(p.getByText("Pantalla consultada")).toBeVisible();
  await expect(p.locator("dd", { hasText: /^\/$/ })).toBeVisible();
  // Y en la página de ayuda, el panel es el de esa pantalla.
  await boton(p).click();
  await expect(panel(p)).toContainText("Centro de Ayuda · Administración general");
  await expect(titulos(p).filter({ hasText: "Usar la ayuda" })).toHaveCount(1);
  await captura(p, "UAT-47", "-b-pagina");
});

caso("UAT-48", async ({ browser }) => {
  test.setTimeout(180_000);
  const p = await entrar(browser, "admin");
  const alta = await api(p, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo: TAREA,
    descripcion: "Tarea para comprobar la ayuda junto a los cuadros del tablero.",
  });
  expect(alta.estado, JSON.stringify(alta.cuerpo)).toBe(201);
  await p.reload();
  await expect(tarjeta(p, TAREA)).toBeVisible();

  // Escribiendo, «?» es un carácter más.
  await p.locator("#bus").focus();
  await p.keyboard.type("?");
  await expect(p.locator("#bus")).toHaveValue("?");
  await expect(panel(p)).toHaveCount(0);
  await p.locator("#bus").fill("");

  // Con un cuadro abierto, «?» no hace nada y Escape lo cierra a él.
  await p.getByRole("button", { name: "Nueva tarea" }).click();
  const nueva = p.getByRole("dialog", { name: "Nueva tarea" });
  await expect(nueva).toBeVisible();
  await p.keyboard.press("?");
  await expect(panel(p)).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(nueva).toBeHidden();
  await expect(panel(p)).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Nueva tarea" })).toBeFocused();

  // Lo mismo con el detalle de una tarea.
  const detalle = await abrirDetalle(p, TAREA);
  await p.keyboard.press("?");
  await expect(panel(p)).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(detalle).toBeHidden();
  await expect(panel(p)).toHaveCount(0);

  // Con la ayuda abierta y encima un cuadro: Escape cierra primero el cuadro y luego la ayuda.
  await p.keyboard.press("?");
  await expect(panel(p)).toBeVisible();
  await tarjeta(p, TAREA).getByRole("button", { name: TAREA }).focus();
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog", { name: TAREA })).toBeVisible();
  await expect(panel(p)).toBeVisible();
  await captura(p, "UAT-48", "-a-ayuda-y-detalle");
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog", { name: TAREA })).toBeHidden();
  await expect(panel(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(panel(p)).toHaveCount(0);

  // Con una tira de columna abierta: la primera Escape cierra la ayuda, la segunda la tira.
  const tira = p.getByRole("button", { name: /^Aprobadas: .*Mostrar u ocultar la lista$/ });
  await tira.click();
  await expect(tira).toHaveAttribute("aria-expanded", "true");
  await p.keyboard.press("?");
  await expect(panel(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(panel(p)).toHaveCount(0);
  await expect(tira).toHaveAttribute("aria-expanded", "true");
  await p.keyboard.press("Escape");
  await expect(tira).toHaveAttribute("aria-expanded", "false");

  // Con el selector de aplicación abierto, igual.
  const selector = p.getByRole("button", { name: /^Aplicación:/ });
  await selector.click();
  const lista = p.getByRole("group", { name: "Elegir aplicación" });
  await expect(lista).toBeVisible();
  await p.keyboard.press("?");
  await expect(panel(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(panel(p)).toHaveCount(0);
  await expect(lista).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(lista).toBeHidden();
  await expect(selector).toBeFocused();

  // El panel cabe en la ventana y solo se desplaza su cuerpo, aunque haya muchos artículos abiertos.
  for (const [nombre, ancho, alto] of ANCHOS) {
    await p.setViewportSize({ width: ancho, height: alto });
    await boton(p).click();
    await expect(panel(p)).toBeVisible();
    await titulos(p).nth(1).click();
    await panelCabe(p, ancho, alto);
    expect(await sobra(p), `la página se desborda a ${nombre}`).toBe(0);
    await captura(p, "UAT-48", `-b-panel-${nombre}`);
    await boton(p).click();
  }
});

caso("UAT-49", async ({ browser }) => {
  test.setTimeout(180_000);
  const personas = [
    ["admin", true],
    ["tramitadora", true],
    ["sinPermiso", false],
  ] as const;
  for (const [quien, conTablero] of personas) {
    const p = await entrar(browser, quien);
    const entrada = menu(p).getByRole("link", { name: "Ayuda", exact: true });
    await expect(entrada).toHaveAttribute("href", "/desarrollo/ayuda");
    await entrada.click();
    await expect(p).toHaveURL(/\/desarrollo\/ayuda$/);
    await expect(h1(p)).toHaveText("Ayuda de Desarrollo");
    await expect(menu(p).getByRole("link", { name: "Ayuda", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // Con la ayuda abierta, la sección de las tareas ya no está marcada.
    await expect(menu(p).locator("[aria-current]")).toHaveCount(1);

    // La búsqueda no distingue tildes ni mayúsculas.
    const buscar = p.getByRole("searchbox", { name: "Buscar en la ayuda" });
    for (const q of ["catalogo", "CATÁLOGO"]) {
      await buscar.fill(q);
      await expect(
        p.getByRole("heading", { name: "Responder el catálogo de funciones" }),
      ).toBeVisible();
    }
    // Y cada perfil encuentra solo lo suyo.
    await buscar.fill("pantallazos");
    await expect(p.getByRole("heading", { name: "Proponer una tarea nueva" })).toHaveCount(
      conTablero ? 1 : 0,
    );
    await buscar.fill("arrastrar");
    await expect(p.getByRole("heading", { name: /^Mover una tarjeta/ })).toHaveCount(
      quien === "admin" ? 1 : 0,
    );
    await buscar.fill("");

    // Novedades y soporte.
    await expect(p.getByRole("heading", { name: "Novedades" })).toBeVisible();
    await expect(p.locator("time").first()).toHaveText("28 de diciembre de 2026");
    const soporte = p.getByRole("region", { name: "Soporte e incidencias" });
    const enlace = soporte.getByRole("link", { name: "Abrir el tablero de mejoras y propuestas" });
    if (conTablero) {
      // Esta aplicación no está entre las del entorno de pruebas: lleva a la portada del tablero.
      await expect(enlace).toHaveAttribute("href", "/desarrollo/");
    } else {
      await expect(enlace).toHaveCount(0);
      await expect(soporte).toContainText("Pídalo a quien gestione sus permisos.");
    }
    await captura(p, "UAT-49", `-a-${quien}`);
    if (conTablero) {
      await enlace.click();
      await expect(p).toHaveURL(/\/desarrollo\/$/);
      await expect(h1(p)).toContainText("Tareas de desarrollo");
      await p.goBack();
    }

    // Sin desplazamiento a lo ancho, con el panel cerrado y abierto.
    for (const [nombre, ancho, alto] of ANCHOS) {
      await p.setViewportSize({ width: ancho, height: alto });
      expect(await sobra(p), `${quien} a ${nombre}`).toBe(0);
      await boton(p).click();
      await expect(panel(p)).toBeVisible();
      await panelCabe(p, ancho, alto);
      expect(await sobra(p), `${quien} con el panel a ${nombre}`).toBe(0);
      if (quien === "admin") await captura(p, "UAT-49", `-b-${nombre}`);
      await boton(p).click();
    }
    await p.context().close();
  }
});

caso("UAT-50", async ({ browser }) => {
  test.setTimeout(180_000);
  const ADMINISTRACION = [
    "Planificar una tarea y cambiar su fecha",
    "Vincular issues y PR",
    "Descartar una propuesta",
    "Retirar un pantallazo",
  ];
  const TABLERO = ["Proponer una tarea nueva", "Editar una propuesta", "Probar una tarea"];

  // La administración: todo lo del tablero, también lo suyo.
  const admin = await entrar(browser, "admin");
  await boton(admin).click();
  await admin.getByRole("link", { name: "Abrir Centro de Ayuda completo" }).click();
  await expect(h1(admin)).toHaveText("Ayuda de Desarrollo");
  for (const t of [...ADMINISTRACION, ...TABLERO]) {
    await expect(admin.getByRole("heading", { name: t })).toHaveCount(1);
  }
  await admin.goto("/desarrollo/catalogo/inventario/resultados");
  await boton(admin).click();
  await expect(panel(admin)).toContainText("Resultados del catálogo · Administración general");
  await expect(titulos(admin).filter({ hasText: "Resultados del catálogo" })).toHaveCount(1);
  await admin.goto("/desarrollo/catalogo/inventario");
  await boton(admin).click();
  await expect(titulos(admin).filter({ hasText: "Responder el catálogo" })).toHaveCount(1);
  await expect(titulos(admin).filter({ hasText: "Resultados del catálogo" })).toHaveCount(0);
  await admin.context().close();

  // Quien tramita: lo del tablero, nada de administración.
  const tramita = await entrar(browser, "tramitadora");
  await boton(tramita).click();
  await expect(panel(tramita)).toContainText("Tareas de desarrollo · Tramitación");
  for (const t of TABLERO) await expect(titulos(tramita).filter({ hasText: t })).toHaveCount(1);
  for (const t of ADMINISTRACION) {
    await expect(titulos(tramita).filter({ hasText: t })).toHaveCount(0);
  }
  await expect(titulos(tramita).filter({ hasText: "Mover una tarjeta" })).toHaveCount(0);
  await captura(tramita, "UAT-50", "-a-tramitadora");
  await tramita.context().close();

  // Quien no tiene papel en el tablero: lo general, y el catálogo en su pantalla.
  const sin = await entrar(browser, "sinPermiso");
  await boton(sin).click();
  await expect(panel(sin)).toContainText("Sin papel en el tablero");
  await expect(titulos(sin).filter({ hasText: "Perfiles y permisos" })).toHaveCount(1);
  for (const t of [...ADMINISTRACION, ...TABLERO]) {
    await expect(titulos(sin).filter({ hasText: t })).toHaveCount(0);
  }
  await captura(sin, "UAT-50", "-b-sin-papel");
  await sin.context().close();

  const lectora = await entrar(browser, "lectora", "catalogo/inventario");
  await boton(lectora).click();
  await expect(panel(lectora)).toContainText("Catálogo de funciones · Sin papel en el tablero");
  await expect(titulos(lectora).filter({ hasText: "Responder el catálogo" })).toHaveCount(1);
  await expect(titulos(lectora).filter({ hasText: "Terminar el catálogo" })).toHaveCount(1);
  await lectora.context().close();

  // Al ver como otra persona, la ayuda es la de la persona vista. (El panel común va fijo a 59 px de lo alto y no
  // descuenta la franja: con ella tapa parte de la cabecera. Es de `paquetes/ui`; aquí no se afirma su posición.)
  const vista = await entrar(browser, "suplantada");
  await expect(vista.getByRole("region", { name: /^Suplantación activa/ })).toBeVisible();
  await boton(vista).click();
  await expect(panel(vista)).toContainText("Tareas de desarrollo · Tramitación");
  await expect(titulos(vista).filter({ hasText: "Vincular issues y PR" })).toHaveCount(0);
  await expect(titulos(vista).filter({ hasText: "Ver o actuar como otra persona" })).toHaveCount(1);
  await captura(vista, "UAT-50", "-c-ver-como");
  await vista.context().close();
});
