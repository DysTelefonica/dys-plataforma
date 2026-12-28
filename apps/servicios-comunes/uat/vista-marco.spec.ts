import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { api, captura, entrar, tarjeta } from "./ayudas.js";
import { CASOS } from "./casos.js";

/*
 * UAT de la cabecera y el menú comunes. Va en un fichero que se ejecuta después de `tablero.spec.ts` (los ficheros
 * corren por orden alfabético y en un solo proceso): UAT-41 da de alta una tarea nueva en «Propuestas», y eso no
 * debe cambiar lo que cuentan los casos del tablero.
 */

const TAREA = "Revisar la cabecera en pantalla estrecha";
const NOMBRE = "Desarrollo";
const PANTALLAS = [
  ["ancha", 1366, 768],
  ["estrecha", 390, 844],
] as const;

const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};

const cambio = (p: Page) =>
  p.getByRole("button", { name: `Cambiar de aplicación. Está en ${NOMBRE}`, exact: true });
const panel = (p: Page) => p.getByRole("region", { name: "Aplicaciones", exact: true });
const menu = (p: Page) => p.getByRole("navigation", { name: `Menú principal de ${NOMBRE}` });
const volver = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const franja = (p: Page) => p.getByRole("region", { name: /^Suplantación activa/ });

async function caja(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("El elemento no está en pantalla");
  return b;
}
/** Lo que sobra a lo ancho: con la cabecera o el menú mal puestos, la página se desborda. */
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

caso("UAT-37", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  await expect(cambio(p)).toBeVisible();
  await expect(volver(p)).toHaveCount(0);
  // Con el teclado: se llega al botón, Intro lo abre y Escape lo cierra devolviéndole el foco.
  await cambio(p).focus();
  await p.keyboard.press("Enter");
  await expect(cambio(p)).toHaveAttribute("aria-expanded", "true");
  await expect(panel(p).getByRole("link", { name: "Inicio de la Lanzadera" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(panel(p).getByRole("link", { name: "Licencias" })).toHaveAttribute(
    "href",
    "/licencias/",
  );
  await expect(panel(p).getByRole("link", { name: "Inventario" })).toHaveAttribute(
    "href",
    "/inventario/",
  );
  // La que solo está en Access se nombra, pero no se puede abrir.
  await expect(panel(p).getByText("Almacén")).toBeVisible();
  await expect(panel(p).getByText("En Access")).toBeVisible();
  await expect(panel(p).getByRole("link", { name: /Almacén/ })).toHaveCount(0);
  await captura(p, "UAT-37", "-a-ancha");
  await p.keyboard.press("Escape");
  await expect(panel(p)).toHaveCount(0);
  await expect(cambio(p)).toBeFocused();

  // En una pantalla estrecha el panel cabe entero.
  await p.setViewportSize({ width: 390, height: 844 });
  await cambio(p).click();
  const abierto = await caja(panel(p));
  expect(abierto.x).toBeGreaterThanOrEqual(0);
  expect(abierto.x + abierto.width).toBeLessThanOrEqual(390);
  await captura(p, "UAT-37", "-b-estrecha");
  await p.keyboard.press("Escape");

  // Elegir otra aplicación cambia de página.
  await cambio(p).click();
  await panel(p).getByRole("link", { name: "Inventario" }).click();
  await expect(p).toHaveURL(/\/inventario\/$/);
  await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
});

caso("UAT-38", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const modo of ["no-esta", "falla", "invalido", "lento"] as const) {
    const p = await entrar(browser, "tramitadora", "", modo);
    // Sin esperar a la Lanzadera (la lenta se rinde a los 3 s): la página y sus secciones ya están.
    await expect(p.getByRole("heading", { level: 1 })).toContainText("Tareas de desarrollo", {
      timeout: 2_000,
    });
    await expect(volver(p)).toHaveAttribute("href", "/");
    await expect(menu(p).getByRole("link", { name: "Tareas", exact: true })).toBeVisible();
    await expect(cambio(p)).toHaveCount(0);
    await expect(p.getByRole("alert").filter({ hasText: /Lanzadera|No se ha podido/ })).toHaveCount(
      0,
    );
    await captura(p, "UAT-38", `-${modo}`);
    if (modo === "lento") {
      // Pasado su plazo, nada cambia ni se avisa.
      await p.waitForTimeout(3_500);
      await expect(volver(p)).toBeVisible();
      await expect(cambio(p)).toHaveCount(0);
      await expect(p.getByRole("button", { name: "Nueva tarea" })).toBeEnabled();
    }
    await p.context().close();
  }
});

caso("UAT-39", async ({ browser }) => {
  const personas = [
    ["admin", ["Tareas", "Catálogo de funciones", "Ayuda"]],
    ["tramitadora", ["Tareas", "Ayuda"]],
    ["lectora", ["Catálogo de funciones", "Ayuda"]],
    ["sinPermiso", ["Ayuda"]],
  ] as const;
  for (const [quien, esperadas] of personas) {
    const p = await entrar(browser, quien);
    if (quien === "sinPermiso") {
      await expect(
        p.getByRole("heading", { name: "Sin acceso a las tareas de desarrollo" }),
      ).toBeVisible();
    }
    // La ayuda la ve cualquiera que entre, tenga o no papel en el tablero.
    await expect(menu(p).getByRole("link")).toHaveText([...esperadas]);
    await captura(p, "UAT-39", `-${quien}`);
    await p.context().close();
  }

  // La sección abierta está marcada; los resultados no son una sección.
  const p = await entrar(browser, "admin");
  const tareas = menu(p).getByRole("link", { name: "Tareas", exact: true });
  const catalogo = menu(p).getByRole("link", { name: "Catálogo de funciones" });
  await expect(tareas).toHaveAttribute("aria-current", "page");
  await expect(catalogo).not.toHaveAttribute("aria-current", "page");
  await catalogo.click();
  await expect(p).toHaveURL(/\/desarrollo\/catalogo$/);
  await expect(catalogo).toHaveAttribute("aria-current", "page");
  await p.getByRole("link", { name: "Ver los resultados" }).click();
  await expect(p).toHaveURL(/\/catalogo\/inventario\/resultados$/);
  await expect(menu(p).getByRole("link")).toHaveCount(3);
  await expect(catalogo).toHaveAttribute("aria-current", "page");
  await tareas.click();
  await expect(p).toHaveURL(/\/desarrollo\/$/);
  await expect(tareas).toHaveAttribute("aria-current", "page");
});

caso("UAT-40", async ({ browser }) => {
  const suplantaciones = [
    [
      "suplantada",
      "Estás viendo como Persona Prueba02",
      "Salir o actuar desde la Lanzadera",
      "No se puede crear tareas, comentar, mover ni enviar fichas.",
    ],
    [
      "tramitadoraActuada",
      "Actuando como Persona Prueba02",
      "Salir desde la Lanzadera",
      "Cada cambio pedirá confirmación y se hará en su nombre.",
    ],
  ] as const;
  for (const [quien, texto, salida, regla] of suplantaciones) {
    const p = await entrar(browser, quien);
    await expect(franja(p)).toContainText(texto);
    await expect(franja(p).getByRole("link", { name: salida })).toHaveAttribute("href", "/");
    // Quién ha entrado de verdad, y la nota del tablero con sus reglas.
    await expect(p.locator("#aviso-suplantacion")).toContainText("Persona Prueba01 está");
    await expect(p.locator("#aviso-suplantacion")).toContainText(regla);
    // La cabecera, el menú y el botón son los de la persona vista.
    await expect(p.getByRole("banner")).toContainText("Persona Prueba02");
    await expect(menu(p).getByRole("link")).toHaveText(["Tareas", "Ayuda"]);
    await cambio(p).click();
    await expect(panel(p).getByRole("link", { name: "Licencias" })).toBeVisible();
    await expect(panel(p).getByText("Reservas")).toBeVisible();
    await expect(panel(p).getByText("Inventario")).toHaveCount(0);
    await captura(p, "UAT-40", `-${quien}`);
    // Nunca un correo, ni a la vista ni en el HTML.
    expect(await p.locator("body").textContent()).not.toContain("@");
    expect(await p.content()).not.toContain("example.invalid");
    await p.context().close();
  }
});

caso("UAT-41", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await entrar(browser, "admin");
  const alta = await api(admin, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo: TAREA,
    descripcion: "Tarea para comprobar que la cabecera no tapa el panel.",
  });
  expect(alta.estado, JSON.stringify(alta.cuerpo)).toBe(201);
  await admin.context().close();

  // Cada pantalla, con y sin franja de suplantación: lo que se ancla a la ventana descuenta la cabecera y la franja.
  const escenarios = [
    ["admin", "tareas/licencias", "catalogo/inventario", false],
    ["suplantada", "tareas/licencias", null, true],
    ["lectoraVista", null, "catalogo/inventario", true],
  ] as const;
  for (const [nombre, ancho, alto] of PANTALLAS) {
    for (const [quien, tablero, catalogo, conFranja] of escenarios) {
      const etiqueta = `-${quien}-${nombre}`;
      const p = await entrar(browser, quien, tablero ?? catalogo ?? "");
      await p.setViewportSize({ width: ancho, height: alto });
      const cabecera = p.getByRole("banner");
      await expect(cabecera).toBeVisible();
      const arriba = conFranja ? (await caja(p.locator(".vtop"))).height : 0;
      const c = await caja(cabecera);
      // La franja puede medir medio píxel y la cabecera se coloca en píxeles enteros.
      expect(Math.abs(c.y - arriba), "la cabecera va justo debajo de la franja").toBeLessThan(1);
      expect(c.x + c.width).toBeLessThanOrEqual(ancho);
      // Lo último de la cabecera (la persona) no se corta por la derecha.
      const yo = await caja(cabecera.locator(".me"));
      expect(yo.x + yo.width).toBeLessThanOrEqual(ancho);
      expect(await sobra(p)).toBe(0);
      const debajo = c.y + c.height;

      if (tablero) {
        await expect(tarjeta(p, TAREA)).toBeVisible();
        if (ancho === 1366) {
          // Con el menú al lado siguen cabiendo todas las columnas, también la última.
          const ultima = await caja(p.getByRole("region", { name: /^Descartadas/ }));
          expect(ultima.x + ultima.width).toBeLessThanOrEqual(ancho);
        }
        await captura(p, "UAT-41", `-a-tablero${etiqueta}`);
        await tarjeta(p, TAREA).getByRole("button", { name: TAREA }).click();
        const detalle = p.getByRole("dialog", { name: TAREA });
        await expect(detalle).toBeVisible();
        const d = await caja(detalle);
        expect(d.y, "el panel de la tarea empieza debajo de la cabecera").toBeGreaterThanOrEqual(
          debajo - 1,
        );
        expect(d.y + d.height).toBeLessThanOrEqual(alto + 1);
        expect(d.x + d.width).toBeLessThanOrEqual(ancho + 1);
        await captura(p, "UAT-41", `-b-panel${etiqueta}`);
        await p.keyboard.press("Escape");
      }

      if (catalogo) {
        await p.goto(`/desarrollo/${catalogo}`);
        await expect(p.getByRole("heading", { level: 1 })).toContainText("Inventario");
        await captura(p, "UAT-41", `-c-catalogo${etiqueta}`);
        await p.evaluate(() => window.scrollTo(0, 700));
        // La cabecera se queda donde está y el panel de control se ancla debajo de ella.
        expect(Math.abs((await caja(cabecera)).y - arriba)).toBeLessThan(1);
        if (ancho > 980) {
          // En pantalla estrecha el panel de control no se ancla: va en la columna.
          const l = await caja(p.getByRole("complementary", { name: "Panel de control" }));
          expect(l.y, "el panel de control no queda bajo la cabecera").toBeGreaterThanOrEqual(
            debajo - 1,
          );
          expect(l.y + l.height).toBeLessThanOrEqual(alto + 1);
        }
        expect(await sobra(p)).toBe(0);
        await captura(p, "UAT-41", `-d-catalogo-abajo${etiqueta}`);
      }
      await p.context().close();
    }
  }
});
