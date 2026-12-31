import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  admin,
  anonimo,
  azar,
  captura,
  caso,
  conAcceso,
  menu,
  type Persona,
  paginaConSesion,
  sesion,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * Las aplicaciones del catálogo del legacy, solo lectura. El nombre del fichero lo deja el último: añade una
 * aplicación al catálogo de la réplica y ningún caso anterior debe contarlas.
 */
const ID = 9001;
const NOMBRE = "Aplicación Ñandú de prueba";
const CORTO = "Ñandú corta";
const RUTA_LARGA = `carpeta/${"muy-larga-".repeat(14)}final`;
/** La contraseña de esa aplicación, inventada: no debe verse en ninguna parte. */
const SECRETO = `secreto-${azar()}`;
const SIN_ACCESO = "Solo las personas administradoras pueden hacer esto.";
/** Lo que solo existe en Access y la contraseña: la ficha no lo muestra. */
const NO_DEBE_VERSE = /contraseña|password|pass\b/i;

test.beforeAll(() => {
  const r = sql(
    `INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, nombreejecutable, pass,
       nombrecarpeta, comando, enpruebas, ejecucionenoficina)
     VALUES (${ID}, '${NOMBRE}', '${CORTO}', 'Título de prueba', 'prueba.exe', '${SECRETO}',
       '${RUTA_LARGA}', 'ejecutar --opcion-de-prueba', 'Sí', 'No')`,
  );
  expect(r, "añadir la aplicación de prueba").toBe("INSERT 0 1");
});

// La fila de prueba se retira al terminar: otra ejecución sobre la misma base vuelve a empezar de cero.
test.afterAll(() => {
  expect(sql(`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${ID}`)).toBe(
    "DELETE 1",
  );
});

const quienEs = (cual: "APLICACION"): Persona => JSON.parse(process.env[`UAT_${cual}`] ?? "{}");
const lista = (p: Page) =>
  p.getByRole("table", { name: "Aplicaciones del catálogo de la Lanzadera" });
const filas = (p: Page) => lista(p).locator("tbody tr");
const campo = (p: Page) => p.getByLabel("Buscar por nombre");
const borrar = (p: Page) => p.getByRole("button", { name: "Borrar búsqueda" });
const ficha = (p: Page) => p.getByRole("dialog", { name: `Ficha de ${NOMBRE}` });
const dato = (donde: Locator, etiqueta: string) =>
  donde
    .locator("dt")
    .filter({ hasText: new RegExp(`^${etiqueta}$`) })
    .locator("xpath=following-sibling::dd[1]");
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const enAdministracion = (p: Page) =>
  menu(p).getByRole("list", { name: "Administración" }).getByRole("link");

/** Cuántas aplicaciones tiene el catálogo ahora, por la API. */
async function total(): Promise<number> {
  const quien = await sesionAdmin();
  const r = await quien.get("/api/admin/aplicaciones");
  expect(r.status()).toBe(200);
  const n = ((await r.json()).aplicaciones as unknown[]).length;
  await quien.dispose();
  return n;
}

caso("UAT-44", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, admin(), "/");
  const n = await total();
  expect(n).toBeGreaterThan(1);
  // «Fichas de aplicaciones» está en «Administración», junto a «Personas».
  await expect(enAdministracion(pagina).nth(0)).toHaveText("Personas");
  await expect(enAdministracion(pagina).nth(1)).toHaveText("Fichas de aplicaciones");
  await enAdministracion(pagina).nth(1).click();
  await expect(pagina).toHaveURL(/\/admin\/aplicaciones$/);
  await expect(
    pagina.getByRole("heading", { level: 1, name: "Fichas de aplicaciones" }),
  ).toBeVisible();
  await expect(
    pagina.getByText("es de solo lectura desde aquí: estos datos los usa la versión de Access."),
  ).toBeVisible();
  await expect(filas(pagina)).toHaveCount(n);
  await expect(pagina.getByText(`${n} aplicaciones.`)).toBeVisible();
  await captura(pagina, "UAT-44-lista");

  // Sin acentos y con otras mayúsculas; varias coinciden y ninguna queda elegida.
  await campo(pagina).fill("GESTION DE");
  await expect(filas(pagina)).toHaveCount(2);
  await expect(pagina.getByText("2 aplicaciones encontradas.")).toBeVisible();
  await expect(pagina.locator("tr[aria-current]")).toHaveCount(0);
  // El anuncio es una región viva: un lector de pantalla lo lee al cambiar.
  await expect(pagina.getByText("2 aplicaciones encontradas.")).toHaveAttribute("role", "status");

  // Con una sola, queda elegida pero no se abre nada por sí sola.
  await campo(pagina).fill("nandu DE prueba");
  await expect(filas(pagina)).toHaveCount(1);
  await expect(filas(pagina).first()).toContainText(NOMBRE);
  await expect(filas(pagina).first()).toHaveAttribute("aria-current", "true");
  await expect(
    pagina.getByText("1 aplicación encontrada. Pulse Intro para abrir su ficha."),
  ).toBeVisible();
  await expect(pagina.getByRole("dialog")).toHaveCount(0);
  await captura(pagina, "UAT-44-elegida");

  // Con Intro se abre su ficha, y al cerrarla el foco vuelve al campo.
  await pagina.keyboard.press("Enter");
  await expect(ficha(pagina)).toBeVisible();
  await pagina.keyboard.press("Escape");
  await expect(ficha(pagina)).toHaveCount(0);
  await expect(campo(pagina)).toBeFocused();

  // Con dos coincidencias, Intro no abre nada.
  await campo(pagina).fill("gestion de");
  await pagina.keyboard.press("Enter");
  await expect(pagina.getByRole("dialog")).toHaveCount(0);
});

caso("UAT-45", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/aplicaciones");
  const n = await total();
  await expect(filas(pagina)).toHaveCount(n);
  await expect(borrar(pagina)).toHaveCount(0);

  await campo(pagina).fill("zzz");
  await expect(pagina.getByText("Ninguna aplicación coincide con «zzz».")).toBeVisible();
  await expect(lista(pagina)).toHaveCount(0);
  await captura(pagina, "UAT-45");

  await borrar(pagina).click();
  await expect(campo(pagina)).toHaveValue("");
  await expect(campo(pagina)).toBeFocused();
  await expect(filas(pagina)).toHaveCount(n);
  await expect(pagina.getByText(`${n} aplicaciones.`)).toBeVisible();
  await expect(borrar(pagina)).toHaveCount(0);
});

caso("UAT-46", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/aplicaciones");
  await pagina.getByRole("button", { name: `Ficha de ${NOMBRE}`, exact: true }).click();
  const d = ficha(pagina);
  await expect(d).toBeVisible();
  await expect(dato(d, "Nombre")).toHaveText(NOMBRE);
  await expect(dato(d, "Nombre corto")).toHaveText(CORTO);
  await expect(dato(d, "Título")).toHaveText("Título de prueba");
  await expect(dato(d, "Ejecutable")).toHaveText("prueba.exe");
  await expect(dato(d, "Archivo de datos")).toHaveText("Sin datos");
  await expect(dato(d, "Carpeta")).toHaveText(RUTA_LARGA);
  await expect(dato(d, "Comando")).toHaveText("ejecutar --opcion-de-prueba");
  await expect(dato(d, "Función de publicación")).toHaveText("Sin datos");
  await expect(dato(d, "En pruebas")).toHaveText("Sí");
  await expect(dato(d, "En oficina")).toHaveText("No");
  await expect(dato(d, "Con icono en la Lanzadera")).toHaveText("Sin datos");
  // Ni la contraseña ni nada que la insinúe, y nada que se pueda editar.
  await expect(d).not.toContainText(SECRETO);
  await expect(d).not.toContainText(NO_DEBE_VERSE);
  await expect(d.locator("input, textarea, select")).toHaveCount(0);
  await captura(pagina, "UAT-46");
  // Tampoco la API la entrega, ni la lista ni la ficha.
  const quien = await sesionAdmin();
  for (const url of ["/api/admin/aplicaciones", `/api/admin/aplicaciones/${ID}`]) {
    const r = await quien.get(url);
    expect(r.status(), url).toBe(200);
    const cuerpo = await r.text();
    expect(cuerpo, url).not.toContain(SECRETO);
    expect(cuerpo, url).not.toMatch(NO_DEBE_VERSE);
  }
  expect((await quien.get("/api/admin/aplicaciones/2000000000")).status()).toBe(404);
  expect((await quien.get("/api/admin/aplicaciones/abc")).status()).toBe(400);
  await quien.dispose();

  await pagina.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await expect(
    pagina.getByRole("button", { name: `Ficha de ${NOMBRE}`, exact: true }),
  ).toBeFocused();
});

caso("UAT-47", async ({ browser }) => {
  const yo = quienEs("APLICACION");
  const { pagina } = await paginaConSesion(browser, yo, "/admin/aplicaciones");
  // Administra Expedientes, pero no es administradora global: no hay entrada, pantalla ni datos.
  await expect(pagina.getByText("Solo para personas administradoras")).toBeVisible();
  await expect(lista(pagina)).toHaveCount(0);
  await expect(campo(pagina)).toHaveCount(0);
  await expect(
    menu(pagina).getByRole("link", { name: "Fichas de aplicaciones", exact: true }),
  ).toHaveCount(0);
  await expect(menu(pagina).getByRole("link", { name: "Personas", exact: true })).toHaveCount(0);
  await captura(pagina, "UAT-47");

  for (const url of ["/api/admin/aplicaciones", `/api/admin/aplicaciones/${ID}`]) {
    const r = await pagina.request.get(url);
    expect(r.status(), url).toBe(403);
    const cuerpo = await r.text();
    expect(JSON.parse(cuerpo)).toEqual({ error: SIN_ACCESO });
    expect(cuerpo, url).not.toContain(NOMBRE);
  }
  const propia = await sesion(yo.email, yo.password);
  expect((await propia.get(`/api/admin/aplicaciones/${ID}`)).status()).toBe(403);
  await propia.dispose();

  // Sin sesión, la API responde que falta la sesión.
  const sin = await anonimo();
  for (const url of ["/api/admin/aplicaciones", `/api/admin/aplicaciones/${ID}`]) {
    expect((await sin.get(url)).status(), url).toBe(401);
  }
  await sin.dispose();
});

caso("UAT-48", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/aplicaciones");
  await pagina.setViewportSize({ width: 390, height: 844 });
  await expect(filas(pagina).first()).toBeVisible();
  expect(await sobra(pagina), "lista").toBe(0);
  await captura(pagina, "UAT-48-lista");

  await campo(pagina).fill("nandu");
  await expect(filas(pagina)).toHaveCount(1);
  await pagina.getByRole("button", { name: `Ficha de ${NOMBRE}`, exact: true }).click();
  const d = ficha(pagina);
  // La ruta larga, sin espacios, se parte en varias líneas dentro del diálogo.
  await expect(dato(d, "Carpeta")).toHaveText(RUTA_LARGA);
  const caja = await d.boundingBox();
  expect(caja?.x ?? -1, "ficha").toBeGreaterThanOrEqual(0);
  expect((caja?.x ?? 0) + (caja?.width ?? 0), "ficha").toBeLessThanOrEqual(390);
  expect(await sobra(pagina), "ficha").toBe(0);
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), "ficha").toBe(0);
  const ruta = await dato(d, "Carpeta").boundingBox();
  expect((ruta?.x ?? 0) + (ruta?.width ?? 0), "ruta").toBeLessThanOrEqual(390);
  await captura(pagina, "UAT-48-ficha");
});

caso("UAT-49", async ({ browser }) => {
  const { pagina } = await paginaConSesion(browser, admin(), "/");
  // Lo que el servidor responde se enseña tal cual, no un texto genérico.
  const lista =
    "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.";
  await pagina.route("**/api/admin/aplicaciones", (r) =>
    r.fulfill({ status: 403, json: { error: lista } }),
  );
  await pagina.goto("/admin/aplicaciones");
  await expect(pagina.getByRole("alert").filter({ hasText: lista })).toBeVisible();
  await captura(pagina, "UAT-49-lista");
  await pagina.unroute("**/api/admin/aplicaciones");

  const mensajeFicha =
    "Los datos de las aplicaciones de esta instalación no están actualizados. Avise a quien la administra.";
  await pagina.route(`**/api/admin/aplicaciones/${ID}`, (r) =>
    r.fulfill({ status: 503, json: { error: mensajeFicha } }),
  );
  await pagina.goto("/admin/aplicaciones");
  await pagina.getByRole("button", { name: `Ficha de ${NOMBRE}`, exact: true }).click();
  await expect(ficha(pagina).getByRole("alert")).toHaveText(mensajeFicha);
  await captura(pagina, "UAT-49-ficha");
});

caso("UAT-100", async ({ browser }) => {
  // En esta instalación solo Expedientes y No Conformidades tienen versión web.
  const jefa = await sesionAdmin();
  const usa = await conAcceso(jefa, "Persona Prueba100");
  const suya = await sesion(usa.email, usa.password);
  /** Lo que anota la puerta, que aquí no está, al entrar con la última sesión de esa persona. */
  const entrar = (id: number, momento: string) =>
    expect(
      sql(`INSERT INTO lanzadera.entradas_aplicacion
        (momento, sesion_id, aplicacion, actor_id, sujeto_id, suplantacion_id, resultado)
        SELECT '${momento}', id, 'expedientes', usuario_id, sujeto_id, suplantacion_id, 'entrada'
        FROM lanzadera.sesiones WHERE usuario_id = ${id} ORDER BY creada_en DESC LIMIT 1`),
    ).toBe("INSERT 0 1");
  const suplantar = async (ruta: string, data: object) =>
    expect((await jefa.post(ruta, { data })).ok(), ruta).toBe(true);
  const motivo = "Comprobar quién la usa";
  await suplantar("/api/suplantacion", { sujetoId: usa.id, motivo, minutos: 15 });
  entrar(usa.id, "2030-01-15T11:30:00Z");
  entrar(admin().id, "2030-07-15T10:45:00Z");

  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/admin/aplicaciones");
  const consultar = async (p: Page, nombre: string) => {
    await p.getByRole("button", { name: `Quién la usa (${nombre})`, exact: true }).click();
    return p.getByRole("dialog", { name: `Quién usa ${nombre}`, exact: true });
  };
  const d = await consultar(pagina, "Expedientes");
  await expect(d).toContainText(
    "Personas con la sesión abierta en la Lanzadera que han entrado en esta aplicación; no asegura que la estén usando en este instante.",
  );
  // Quien está delante es la administradora: la persona vista solo se nombra. En invierno y en verano, hora de Madrid.
  const celdas = (n: number) => d.locator("tbody tr").nth(n).locator("td");
  await expect(d.locator("tbody tr")).toHaveCount(2);
  await expect(celdas(0)).toHaveText([
    "Persona Prueba01Viendo como Persona Prueba100",
    admin().email,
    "15/07/2030, 12:45",
  ]);
  await expect(celdas(1)).toHaveText(["Persona Prueba100", usa.email, "15/01/2030, 12:30"]);
  await captura(pagina, "UAT-100-escritorio");
  await pagina.keyboard.press("Escape");

  const nadie = await consultar(pagina, "No Conformidades");
  await expect(nadie).toContainText("Nadie con la sesión abierta ha entrado en esta aplicación.");
  await captura(pagina, "UAT-100-nadie");
  await pagina.keyboard.press("Escape");

  const enAccess = await consultar(pagina, NOMBRE);
  await expect(enAccess).toContainText(
    "Esta aplicación sigue en Access: quién la usa se consulta en la Lanzadera de Access.",
  );
  await expect(enAccess).not.toContainText("Nadie");
  await captura(pagina, "UAT-100-access");

  // En un teléfono con otra zona horaria, la hora sigue siendo la de Madrid.
  await suplantar("/api/suplantacion/actuar", { motivo });
  const telefono = await browser.newContext({
    baseURL: process.env.UAT_URL,
    storageState: await contexto.storageState(),
    timezoneId: "Atlantic/Canary",
    viewport: { width: 390, height: 844 },
  });
  const estrecha = await telefono.newPage();
  await estrecha.goto("/admin/aplicaciones");
  const e = await consultar(estrecha, "Expedientes");
  await expect(e).toContainText("Actuando por Persona Prueba100");
  await expect(e).toContainText("15/07/2030, 12:45");
  expect(await sobra(estrecha), "página").toBe(0);
  expect(await e.evaluate((x) => x.scrollWidth - x.clientWidth), "diálogo").toBe(0);
  await captura(estrecha, "UAT-100-390");

  expect((await suya.get("/api/admin/aplicaciones/19/uso")).status()).toBe(403);
  await suplantar("/api/suplantacion/salir", {});
});
