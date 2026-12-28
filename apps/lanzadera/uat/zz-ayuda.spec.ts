import { expect, type Page } from "@playwright/test";
import {
  admin,
  captura,
  caso,
  iniciar,
  menu,
  type Persona,
  paginaConSesion,
  paginaNueva,
} from "./comun.js";

/*
 * La ayuda de la pantalla y el Centro de Ayuda. Solo leen: no registran a nadie. Lo único que dejan es una sesión de
 * «Ver como» ya terminada (UAT-92). El nombre del fichero lo deja después de los que cuentan personas.
 */

const persona = (): Persona => JSON.parse(process.env.UAT_PERSONA ?? "{}");

const abrir = (p: Page) =>
  p.getByRole("banner").getByRole("button", { name: "Ayuda de esta pantalla" });
const panel = (p: Page) => p.getByRole("complementary", { name: "Ayuda de esta pantalla" });
const cerrarPanel = (p: Page) => panel(p).getByRole("button", { name: "Cerrar ayuda" });
const atajo = (p: Page) => panel(p).getByRole("checkbox", { name: /Activar atajo de teclado/ });
const titulos = (p: Page) => p.getByRole("heading", { level: 2 });
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Quita el foco de cualquier elemento: como pulsar una tecla con la página en reposo. */
const sinFoco = (p: Page) =>
  p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** Los artículos que solo ve quien administra, con el título que lee la persona. */
const DE_ADMINISTRACION = [
  "Personas: buscar y ver la lista",
  "Registrar a una persona",
  "Modificar una persona, desactivarla y desbloquearla",
  "Dar y quitar permisos a una persona",
  "Enlace de acceso: a mano y por correo",
  "«Ver como» y «Actuar como»",
  "Historial de suplantaciones",
  "Fichas de aplicaciones",
];

caso("UAT-90", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, persona(), "/");
  await expect(abrir(pagina)).toBeVisible();
  await expect(abrir(pagina)).toHaveAttribute("aria-expanded", "false");
  await expect(panel(pagina)).toHaveCount(0);

  // Ratón: se abre con la ayuda de la pantalla y se cierra con su botón, devolviendo el foco.
  await abrir(pagina).click();
  await expect(panel(pagina)).toBeVisible();
  await expect(abrir(pagina)).toHaveAttribute("aria-expanded", "true");
  await expect(
    panel(pagina).getByRole("button", { name: /Primeros pasos en la Lanzadera/ }),
  ).toBeVisible();
  await captura(pagina, "UAT-90-abierto");
  await cerrarPanel(pagina).click();
  await expect(panel(pagina)).toHaveCount(0);
  await expect(abrir(pagina)).toBeFocused();

  // Teclado: Intro en el botón abre; con el foco dentro, Escape cierra y devuelve el foco al botón.
  await abrir(pagina).focus();
  await pagina.keyboard.press("Enter");
  await expect(panel(pagina)).toBeVisible();
  await panel(pagina)
    .getByRole("button", { name: /Primeros pasos en la Lanzadera/ })
    .focus();
  await pagina.keyboard.press("Escape");
  await expect(panel(pagina)).toHaveCount(0);
  await expect(abrir(pagina)).toBeFocused();

  // «?» abre y vuelve a cerrar.
  await sinFoco(pagina);
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toBeVisible();
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toHaveCount(0);

  // Un clic fuera también lo cierra.
  await abrir(pagina).click();
  await expect(panel(pagina)).toBeVisible();
  await pagina.getByRole("main").click({ position: { x: 5, y: 400 } });
  await expect(panel(pagina)).toHaveCount(0);
});

caso("UAT-91", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, persona(), "/");
  await expect(abrir(pagina)).toBeVisible();

  // Escribiendo: el carácter llega al campo y la ayuda no se abre.
  const buscador = pagina.locator("#busqueda");
  await buscador.focus();
  await pagina.keyboard.type("?");
  await expect(buscador).toHaveValue("?");
  await expect(panel(pagina)).toHaveCount(0);
  await buscador.fill("");

  // Con un diálogo abierto, tampoco; al cerrarlo, «?» vuelve a funcionar.
  await pagina.getByRole("banner").getByRole("button", { name: "Cambiar contraseña" }).click();
  const dialogo = pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  await expect(dialogo).toBeVisible();
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toHaveCount(0);
  await dialogo.getByRole("button", { name: "Cancelar" }).focus();
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toHaveCount(0);
  await pagina.keyboard.press("Escape");
  await expect(dialogo).toHaveCount(0);
  await sinFoco(pagina);
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toBeVisible();
  await captura(pagina, "UAT-91-atajo");

  // Se puede desactivar: «?» ya no hace nada, tampoco tras recargar, y el botón sigue abriéndola.
  await expect(atajo(pagina)).toBeChecked();
  await atajo(pagina).uncheck();
  await cerrarPanel(pagina).click();
  await sinFoco(pagina);
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toHaveCount(0);
  await pagina.reload();
  await expect(abrir(pagina)).toBeVisible();
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toHaveCount(0);
  await expect(abrir(pagina)).toHaveAttribute("title", "Ayuda de esta pantalla");
  await abrir(pagina).click();
  await expect(panel(pagina)).toBeVisible();
  await expect(atajo(pagina)).not.toBeChecked();
  await atajo(pagina).check();
  await cerrarPanel(pagina).click();
  await sinFoco(pagina);
  await pagina.keyboard.press("?");
  await expect(panel(pagina)).toBeVisible();
});

caso("UAT-92", async ({ browser }) => {
  const consulta = (p: Page) => p.getByRole("searchbox", { name: "Buscar en la ayuda" });

  // La persona usuaria: la búsqueda sin tilde encuentra la contraseña y nada de administración.
  const { pagina } = await paginaConSesion(browser, persona(), "/ayuda");
  await expect(pagina.getByRole("heading", { level: 1, name: "Ayuda de Lanzadera" })).toBeVisible();
  await consulta(pagina).fill("contrasena");
  await expect(titulos(pagina).filter({ hasText: "Cambiar mi contraseña" })).toBeVisible();
  await consulta(pagina).fill("CONTRASEÑA");
  await expect(titulos(pagina).filter({ hasText: "Cambiar mi contraseña" })).toBeVisible();
  await consulta(pagina).fill("registrar a una persona");
  await expect(pagina.getByText("No hay guías que coincidan con esa búsqueda.")).toBeVisible();
  await consulta(pagina).fill("");
  for (const titulo of DE_ADMINISTRACION) {
    await expect(titulos(pagina).filter({ hasText: titulo }), titulo).toHaveCount(0);
  }
  await expect(pagina.getByText("Persona usuaria", { exact: true })).toBeVisible();
  // Tampoco en el panel de la pantalla.
  await pagina.goto("/");
  await abrir(pagina).click();
  await expect(panel(pagina).getByRole("button", { name: /Personas|Ver como/ })).toHaveCount(0);

  // La administradora los ve todos.
  const { pagina: jefa } = await paginaConSesion(browser, admin(), "/ayuda");
  await consulta(jefa).fill("contrasena");
  await expect(titulos(jefa).filter({ hasText: "Cambiar mi contraseña" })).toBeVisible();
  await consulta(jefa).fill("");
  for (const titulo of DE_ADMINISTRACION) {
    await expect(titulos(jefa).filter({ hasText: titulo }), titulo).toHaveCount(1);
  }
  await expect(jefa.getByText("Administrador global", { exact: true })).toBeVisible();

  // Viendo la Lanzadera como la persona, la ayuda es la de la persona.
  const r = await jefa.request.post("/api/suplantacion", {
    data: { sujetoId: persona().id, motivo: "Comprobar la ayuda", minutos: 15 },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  await jefa.goto("/ayuda");
  await expect(consulta(jefa)).toBeVisible();
  for (const titulo of DE_ADMINISTRACION) {
    await expect(titulos(jefa).filter({ hasText: titulo }), titulo).toHaveCount(0);
  }
  await expect(jefa.getByText("Persona usuaria", { exact: true })).toBeVisible();
  await jefa.goto("/");
  await abrir(jefa).click();
  await expect(panel(jefa).getByRole("button", { name: /Primeros pasos/ })).toBeVisible();
  await captura(jefa, "UAT-92-viendo-como");
  await jefa.getByRole("button", { name: "Salir", exact: true }).first().click();
  await expect(jefa.getByRole("dialog")).toBeVisible();
  await jefa.keyboard.press("Escape");
  await jefa.goto("/ayuda");
  await consulta(jefa).fill("");
  await expect(titulos(jefa).filter({ hasText: "Historial de suplantaciones" })).toHaveCount(1);
});

caso("UAT-93", async ({ browser }) => {
  // Sin sesión: el servidor sirve la página, pide entrar y, al entrar, se sigue en /ayuda.
  const { pagina: sin } = await paginaNueva(browser, "/ayuda");
  await expect(sin.getByRole("heading", { level: 1, name: "Iniciar sesión" })).toBeVisible();
  const entrada = await iniciar(sin, persona().email, persona().password);
  expect(entrada.status()).toBe(204);
  await expect(sin.getByRole("heading", { level: 1, name: "Ayuda de Lanzadera" })).toBeVisible();
  expect(new URL(sin.url()).pathname).toBe("/ayuda");

  // Visita directa con sesión: 200, una página de la aplicación y la API sigue siendo la API.
  const { pagina } = await paginaConSesion(browser, persona(), "/");
  const directa = await pagina.goto("/ayuda");
  expect(directa?.status()).toBe(200);
  await expect(pagina.getByRole("heading", { level: 1, name: "Ayuda de Lanzadera" })).toBeVisible();
  const html = await pagina.request.get("/ayuda");
  expect(html.status()).toBe(200);
  expect(html.headers()["content-type"]).toContain("text/html");
  expect((await pagina.request.get("/api/healthz")).status()).toBe(200);
  expect((await pagina.request.get("/api/ayuda")).status()).toBe(404);

  // Soporte: dice a quién avisar y no enlaza con ningún tablero.
  await expect(
    pagina.getByRole("heading", { level: 2, name: "Soporte e incidencias" }),
  ).toBeVisible();
  await expect(pagina.locator('a[href*="/desarrollo/tareas"]')).toHaveCount(0);
  await expect(pagina.getByRole("link", { name: /tablero/i })).toHaveCount(0);
  await captura(pagina, "UAT-93-centro");

  // La entrada del menú: para todos, y lleva al Centro.
  for (const quien of [persona(), admin()]) {
    const { pagina: p } = await paginaConSesion(browser, quien, "/perfil");
    const entradaAyuda = menu(p).getByRole("link", { name: "Ayuda", exact: true });
    await expect(entradaAyuda).toHaveCount(1);
    await entradaAyuda.click();
    await expect(p).toHaveURL(/\/ayuda$/);
    await expect(p.getByRole("heading", { level: 1, name: "Ayuda de Lanzadera" })).toBeVisible();
    await expect(p.getByRole("link", { name: "Ayuda", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }

  // Desde el panel, «Abrir Centro de Ayuda completo» dice desde dónde se llegó.
  const { pagina: desdePerfil } = await paginaConSesion(browser, persona(), "/perfil");
  await abrir(desdePerfil).click();
  await desdePerfil.getByRole("link", { name: /Abrir Centro de Ayuda completo/ }).click();
  await expect(desdePerfil).toHaveURL(/\/ayuda$/);
  await expect(panel(desdePerfil)).toHaveCount(0);
  await expect(desdePerfil.getByText("Pantalla consultada")).toBeVisible();
  await expect(desdePerfil.locator("dd", { hasText: /^\/perfil$/ })).toBeVisible();
});

caso("UAT-94", async ({ browser }) => {
  const quienes = [
    { nombre: "persona", datos: persona },
    { nombre: "administrador", datos: admin },
  ] as const;
  for (const ancho of [360, 390, 1366]) {
    for (const { nombre, datos } of quienes) {
      const etiqueta = `${ancho} px, ${nombre}`;
      const { pagina } = await paginaConSesion(browser, datos(), "/");
      await pagina.setViewportSize({ width: ancho, height: ancho > 500 ? 900 : 844 });
      await expect(abrir(pagina), etiqueta).toBeVisible();
      // El botón cabe en la cabecera, sin salirse de la pantalla.
      const caja = await abrir(pagina).boundingBox();
      expect(caja, etiqueta).not.toBeNull();
      expect((caja?.x ?? -1) >= 0 && (caja?.x ?? 0) + (caja?.width ?? 0) <= ancho, etiqueta).toBe(
        true,
      );
      expect(await sobra(pagina), `inicio, ${etiqueta}`).toBe(0);

      // Con el panel abierto.
      await abrir(pagina).click();
      await expect(panel(pagina)).toBeVisible();
      const hoja = await panel(pagina).boundingBox();
      expect((hoja?.x ?? -1) >= 0 && (hoja?.x ?? 0) + (hoja?.width ?? 0) <= ancho, etiqueta).toBe(
        true,
      );
      expect(await sobra(pagina), `panel, ${etiqueta}`).toBe(0);
      if (ancho !== 360) await captura(pagina, `UAT-94-panel-${ancho}-${nombre}`);
      await cerrarPanel(pagina).click();

      // El Centro de Ayuda.
      await pagina.goto("/ayuda");
      await expect(
        pagina.getByRole("heading", { level: 1, name: "Ayuda de Lanzadera" }),
      ).toBeVisible();
      expect(await sobra(pagina), `centro, ${etiqueta}`).toBe(0);
      if (ancho !== 360) await captura(pagina, `UAT-94-centro-${ancho}-${nombre}`);
    }
  }
});
