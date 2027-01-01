import { join } from "node:path";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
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

type Persona = { email: string; password: string; id: number; nombre: string };
const persona = (cual: "ADMIN" | "PERSONA" | "APLICACION"): Persona =>
  JSON.parse(process.env[`UAT_${cual}`] ?? "{}");
const otras = (): Record<"desactivada" | "acentuada", { id: number; nombre: string }> =>
  JSON.parse(process.env.UAT_OTRAS ?? "{}");

async function entrar(navegador: Browser, quien: "ADMIN" | "PERSONA" | "APLICACION", ruta = "/") {
  const contexto = await navegador.newContext({ baseURL: process.env.UAT_URL });
  const pagina = await contexto.newPage();
  const { email, password } = persona(quien);
  const r = await contexto.request.post("/api/auth/login", {
    data: { email, password },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.status()).toBe(204);
  await pagina.goto(ruta);
  return pagina;
}

const lista = (p: Page) => p.getByRole("table", { name: "Personas de la Lanzadera" });
const filas = (p: Page) => lista(p).locator("tbody tr");
const campo = (p: Page) => p.getByLabel("Buscar por nombre");
const borrar = (p: Page) => p.getByRole("button", { name: "Borrar búsqueda" });
const botonFicha = (p: Page, nombre: string) =>
  p.getByRole("button", { name: `Ficha de ${nombre}`, exact: true });
const ficha = (p: Page, nombre: string) => p.getByRole("dialog", { name: `Ficha de ${nombre}` });
/** El valor de un dato de una ficha o del perfil: el `dd` que sigue a su `dt`. */
const dato = (donde: Locator, etiqueta: string) =>
  donde
    .locator("dt")
    .filter({ hasText: new RegExp(`^${etiqueta}$`) })
    .locator("xpath=following-sibling::dd[1]");
const menu = (p: Page) => p.getByRole("navigation", { name: "Lanzadera" });
const enlacePerfil = (p: Page) => p.getByRole("banner").getByRole("link", { name: "Mi perfil" });
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Lo que solo existe en Access: la ficha de la Lanzadera no lo muestra. «Contraseña: nunca caduca» vale para las dos, y «Cambiar contraseña» es la de la web. */
const MECANICAS_DE_ACCESS =
  /(?<!cambiar )contraseña(?!: nunca caduca)|(?<!contraseña: nunca )caduca|imborrable|mantener la lanzadera abierta/i;

caso("UAT-12", async ({ browser }) => {
  const pagina = await entrar(browser, "ADMIN", "/admin/personas");
  await expect(filas(pagina)).toHaveCount(5);
  await expect(campo(pagina)).toBeVisible();
  await expect(pagina.getByText("5 personas.")).toBeVisible();

  // Sin acentos y con otras mayúsculas.
  await campo(pagina).fill("acentuacion");
  await expect(filas(pagina)).toHaveCount(1);
  await expect(filas(pagina).first()).toContainText(otras().acentuada.nombre);
  await expect(pagina.getByText("1 persona encontrada.")).toBeVisible();
  await campo(pagina).fill("ACENTUACIÓN");
  await expect(filas(pagina)).toHaveCount(1);
  await captura(pagina, "UAT-12");

  // Contiene el texto, no solo empieza por él, y también salen las personas desactivadas.
  await campo(pagina).fill("rueba03");
  await expect(filas(pagina)).toHaveCount(1);
  await expect(filas(pagina).first()).toContainText(otras().desactivada.nombre);
  await expect(filas(pagina).first()).toContainText("Desactivada");
  await campo(pagina).fill("prueba0");
  await expect(filas(pagina)).toHaveCount(5);
  await expect(pagina.getByText("5 personas encontradas.")).toBeVisible();
  // El anuncio es una región viva: un lector de pantalla lo lee al cambiar.
  await expect(pagina.getByText("5 personas encontradas.")).toHaveAttribute("role", "status");
});

caso("UAT-13", async ({ browser }) => {
  const pagina = await entrar(browser, "ADMIN", "/admin/personas");
  await expect(filas(pagina)).toHaveCount(5);
  await expect(borrar(pagina)).toHaveCount(0);

  await campo(pagina).fill("zzz");
  await expect(pagina.getByText("Ninguna persona coincide con «zzz».")).toBeVisible();
  await expect(lista(pagina)).toHaveCount(0);
  await captura(pagina, "UAT-13");

  await borrar(pagina).click();
  await expect(campo(pagina)).toHaveValue("");
  await expect(campo(pagina)).toBeFocused();
  await expect(filas(pagina)).toHaveCount(5);
  await expect(pagina.getByText("5 personas.")).toBeVisible();
  await expect(borrar(pagina)).toHaveCount(0);
});

caso("UAT-14", async ({ browser }) => {
  const pagina = await entrar(browser, "ADMIN", "/admin/personas");
  const activa = persona("PERSONA");
  const desactivada = otras().desactivada;
  const admin = persona("ADMIN");
  const nombreAdmin = "Persona Prueba01";

  // Una persona activa, con datos y con el móvil sin valor.
  await botonFicha(pagina, activa.nombre).click();
  let d = ficha(pagina, activa.nombre);
  await expect(d).toBeVisible();
  await expect(dato(d, "Nombre")).toHaveText(activa.nombre);
  await expect(dato(d, "Correo electrónico")).toHaveText(activa.email);
  await expect(dato(d, "Matrícula")).toHaveText("M-0002");
  await expect(dato(d, "Teléfono")).toHaveText("900 000 002");
  await expect(dato(d, "Móvil")).toHaveText("Sin datos");
  await expect(dato(d, "Usuario de red")).toHaveText("uprueba02");
  await expect(dato(d, "Administrador global")).toHaveText("No");
  await expect(dato(d, "Activado")).toHaveText("Sí");
  await expect(dato(d, "Fecha de alta")).toHaveText("01/02/2029");
  await expect(dato(d, "Fecha de baja")).toHaveText("Sin datos");
  await expect(dato(d, "Fecha de bloqueo")).toHaveText("Sin datos");
  await expect(dato(d, "Responsable")).toHaveText(nombreAdmin);
  await expect(d).not.toContainText(MECANICAS_DE_ACCESS);
  await expect(d.locator("input, textarea, select")).toHaveCount(0);
  await captura(pagina, "UAT-14-activa");
  await pagina.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await expect(botonFicha(pagina, activa.nombre)).toBeFocused();
  await expect(lista(pagina)).toBeVisible();

  // Quien solo administra una aplicación no es administradora global: lo dicen la lista y su ficha.
  const deAplicacion = persona("APLICACION");
  await expect(filas(pagina).filter({ hasText: deAplicacion.nombre })).not.toContainText(
    "Administrador global",
  );
  await expect(filas(pagina).filter({ hasText: nombreAdmin })).toContainText(
    "Administrador global",
  );
  await botonFicha(pagina, deAplicacion.nombre).click();
  await expect(dato(ficha(pagina, deAplicacion.nombre), "Administrador global")).toHaveText("No");
  await expect(dato(ficha(pagina, deAplicacion.nombre), "Administrador")).toHaveCount(0);
  await pagina.keyboard.press("Escape");
  await expect(botonFicha(pagina, deAplicacion.nombre)).toBeFocused();

  // Una persona desactivada.
  await botonFicha(pagina, desactivada.nombre).click();
  d = ficha(pagina, desactivada.nombre);
  await expect(dato(d, "Activado")).toHaveText("No");
  await expect(dato(d, "Fecha de baja")).toHaveText("15/03/2029");
  await expect(dato(d, "Matrícula")).toHaveText("Sin datos");
  await expect(dato(d, "Responsable")).toHaveText("Sin datos");
  await expect(d).not.toContainText(MECANICAS_DE_ACCESS);
  await captura(pagina, "UAT-14-desactivada");
  await d.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(d).toHaveCount(0);
  await expect(botonFicha(pagina, desactivada.nombre)).toBeFocused();

  // Una persona administradora, que es quien está mirando.
  await botonFicha(pagina, nombreAdmin).click();
  d = ficha(pagina, nombreAdmin);
  await expect(dato(d, "Correo electrónico")).toHaveText(admin.email);
  await expect(dato(d, "Administrador global")).toHaveText("Sí");
  await expect(dato(d, "Usuario de red")).toHaveText("uprueba01");
  await expect(d).not.toContainText(MECANICAS_DE_ACCESS);
  await captura(pagina, "UAT-14-administradora");
  await pagina.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
});

caso("UAT-15", async ({ browser }) => {
  const yo = persona("APLICACION");
  const pagina = await entrar(browser, "APLICACION");
  await enlacePerfil(pagina).click();
  await expect(pagina).toHaveURL(/\/perfil$/);
  await expect(pagina.getByRole("heading", { level: 1, name: "Mi perfil" })).toBeVisible();
  await expect(
    pagina.getByText("Los datos se muestran bloqueados para que no se puedan editar."),
  ).toBeVisible();

  const datos = pagina.getByRole("main");
  await expect(dato(datos, "Nombre")).toHaveText(yo.nombre);
  await expect(dato(datos, "Correo electrónico")).toHaveText(yo.email);
  await expect(dato(datos, "Administrador global")).toHaveText("No");
  await expect(dato(datos, "Activado")).toHaveText("Sí");
  await expect(dato(datos, "Matrícula")).toHaveText("Sin datos");
  await expect(datos).not.toContainText(MECANICAS_DE_ACCESS);
  await expect(datos.locator("input, textarea, select")).toHaveCount(0);

  // Sus permisos en cada aplicación: administra Expedientes y en las demás no tiene ninguno.
  const permisos = pagina.getByRole("table", { name: "Permisos por aplicación" });
  // El permiso de aplicación se llama «Tramita todas las funciones»; «Administrador global» es de la persona.
  const expedientes = permisos.locator("tbody tr").filter({ hasText: "Expedientes" });
  await expect(expedientes).toContainText("Tramita todas las funciones");
  await expect(expedientes).not.toContainText("Administrador");
  await expect(permisos.locator("tbody tr").filter({ hasText: "Condor" })).toContainText(
    "Sin permisos",
  );
  await captura(pagina, "UAT-15");
});

caso("UAT-16", async ({ browser }) => {
  const admin = persona("ADMIN");
  // Una persona sin permisos de administración y otra que administra una aplicación sin ser administradora general.
  for (const quien of ["PERSONA", "APLICACION"] as const) {
    const pagina = await entrar(browser, quien, "/admin/personas");
    await expect(pagina.getByText("Solo para personas administradoras")).toBeVisible();
    await expect(lista(pagina)).toHaveCount(0);
    await expect(campo(pagina)).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /^Ficha de/ })).toHaveCount(0);
    await expect(
      pagina.getByRole("navigation", { name: "Lanzadera" }).getByRole("link", { name: "Personas" }),
    ).toHaveCount(0);
    await captura(pagina, `UAT-16-${quien}`);

    const res = await pagina.request.get(`/api/admin/personas/${admin.id}/ficha`);
    expect(res.status(), quien).toBe(403);
    const cuerpo = await res.text();
    expect(cuerpo, quien).not.toContain(admin.email);
    expect(cuerpo, quien).not.toContain("Persona Prueba01");
    expect(
      (await pagina.request.get(`/api/admin/personas/${persona("PERSONA").id}/ficha`)).status(),
    ).toBe(403);
    // Su propio perfil sí: es suyo.
    await expect(enlacePerfil(pagina)).toBeVisible();
    expect((await pagina.request.get("/api/perfil")).status(), quien).toBe(200);
  }
});

caso("UAT-17", async ({ browser }) => {
  const pagina = await entrar(browser, "ADMIN");
  const vista = persona("PERSONA");
  const r = await pagina.request.post("/api/suplantacion", {
    data: { sujetoId: vista.id, motivo: "Comprobar su perfil", minutos: 15 },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.ok(), await r.text()).toBe(true);
  await pagina.reload();
  await enlacePerfil(pagina).click();
  const datos = pagina.getByRole("main");
  await expect(dato(datos, "Nombre")).toHaveText(vista.nombre);
  await expect(dato(datos, "Correo electrónico")).toHaveText(vista.email);
  await expect(dato(datos, "Administrador global")).toHaveText("No");
  // La responsable aparece por su nombre, no por el usuario de red que guarda el legacy.
  await expect(dato(datos, "Responsable")).toHaveText("Persona Prueba01");
  await captura(pagina, "UAT-17");

  await pagina.getByRole("button", { name: "Salir", exact: true }).first().click();
  await expect(pagina.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
  // El resumen de la salida tapa la página hasta que se cierra.
  await expect(pagina.getByRole("dialog")).toBeVisible();
  await pagina.keyboard.press("Escape");
  await expect(pagina.getByRole("dialog")).toHaveCount(0);
  await expect(dato(datos, "Correo electrónico")).toHaveText(persona("ADMIN").email);
  await expect(dato(datos, "Administrador global")).toHaveText("Sí");
});

caso("UAT-18", async ({ browser }) => {
  const pagina = await entrar(browser, "ADMIN", "/admin/personas");
  await pagina.setViewportSize({ width: 390, height: 844 });
  const activa = persona("PERSONA");
  await expect(filas(pagina)).toHaveCount(5);
  expect(await sobra(pagina), "lista").toBe(0);

  await botonFicha(pagina, activa.nombre).click();
  const d = ficha(pagina, activa.nombre);
  await expect(dato(d, "Responsable")).toHaveText("Persona Prueba01");
  const caja = await d.boundingBox();
  expect(caja?.x ?? -1, "ficha").toBeGreaterThanOrEqual(0);
  expect((caja?.x ?? 0) + (caja?.width ?? 0), "ficha").toBeLessThanOrEqual(390);
  expect(await sobra(pagina), "ficha").toBe(0);
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), "ficha").toBe(0);
  await captura(pagina, "UAT-18-ficha");
  await pagina.keyboard.press("Escape");

  // En una pantalla estrecha la cabecera no tiene sitio para el enlace, como para sus demás iconos: el menú lo ofrece.
  await expect(enlacePerfil(pagina)).toBeHidden();
  await menu(pagina).getByRole("link", { name: "Mi perfil" }).click();
  await expect(pagina.getByRole("heading", { level: 1, name: "Mi perfil" })).toBeVisible();
  await expect(
    pagina.getByRole("table", { name: "Permisos por aplicación" }).locator("tbody tr").first(),
  ).toBeVisible();
  expect(await sobra(pagina), "perfil").toBe(0);
  const principal = pagina.getByRole("main");
  expect(await principal.evaluate((e) => e.scrollWidth - e.clientWidth), "perfil").toBe(0);
  await captura(pagina, "UAT-18-perfil");
});
