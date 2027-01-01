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
 * Las aplicaciones del catálogo del legacy: la lista, la ficha y su modificación. El nombre del fichero lo deja el último: añade una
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
    pagina.getByText(
      "Estos datos los usa la versión de Access. Para modificar los de una aplicación, abra su ficha.",
    ),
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

caso("UAT-105", async ({ browser }) => {
  // Dos aplicaciones propias de este caso, con todos sus datos; la segunda es una de las protegidas.
  const EDITABLE = 9002;
  const PROTEGIDA = 81;
  const nombre = "Aplicación Editable de prueba";
  const protegida = "No Conformidades Prueba";
  const poner = (id: number, n: string) =>
    sql(`INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos, nombrecarpeta,
       nombrecarpetatemporal, nombredirectorioiconos, nombredirectoriorecursos, nombreiconoparaarbol, nombreicono,
       nombreiconolanzadera, enpruebas, ejecucionenoficina, coniconoenlanzadera)
      VALUES (${id}, '${n}', 'Corto ${id}', 'uno.accde', 'uno_datos.accdb', 'Carpeta Uno', 'Temporal Uno',
       'iconos', 'recursos', 'arbol.ico', 'uno.ico', 'uno.bmp', 'No', 'No', 'Sí')`);
  const cambiarFila = (cambio: string) =>
    expect(
      sql(`UPDATE lanzadera_legacy.tbaplicaciones SET ${cambio} WHERE idaplicacion = ${EDITABLE}`),
    ).toBe("UPDATE 1");
  const guardado = (columna: string) =>
    sql(`SELECT ${columna} FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${EDITABLE}`);
  const auditoria = () =>
    JSON.parse(
      sql(
        `SELECT coalesce(jsonb_agg(detalle ORDER BY id), '[]') FROM lanzadera.auditoria_aplicaciones WHERE idaplicacion = ${EDITABLE}`,
      ),
    );

  try {
    expect(poner(EDITABLE, nombre)).toBe("INSERT 0 1");
    expect(poner(PROTEGIDA, protegida)).toBe("INSERT 0 1");
    const { contexto, pagina } = await paginaConSesion(browser, admin(), "/admin/aplicaciones");
    await pagina.setViewportSize({ width: 1280, height: 800 });
    let envios = 0;
    pagina.on("request", (r) => {
      if (r.method() === "PUT") envios++;
    });
    const abrir = async (n: string) => {
      await pagina.getByRole("button", { name: `Ficha de ${n}`, exact: true }).click();
      return pagina.getByRole("dialog", { name: `Ficha de ${n}`, exact: true });
    };
    const modificar = async (n: string) => {
      const boton = pagina.getByRole("dialog", { name: `Ficha de ${n}`, exact: true });
      await boton.getByRole("button", { name: "Modificar", exact: true }).click();
      const form = pagina.getByRole("dialog", { name: `Modificar ${n}`, exact: true });
      await expect(texto(form, "Nombre")).toBeFocused();
      return form;
    };
    const texto = (form: Locator, etiqueta: string) =>
      form.getByRole("textbox", { name: new RegExp(`^${etiqueta}( *\\(obligatorio\\))?$`) });
    const grupo = (form: Locator, etiqueta: string) =>
      form.getByRole("group", { name: etiqueta, exact: true });
    const guardar = (form: Locator) => form.getByRole("button", { name: "Guardar", exact: true });
    const confirmacion = pagina.getByRole("dialog", { name: "Confirmar el cambio" });
    const no = confirmacion.getByRole("button", { name: "No", exact: true });
    const si = confirmacion.getByRole("button", { name: "Sí, guardar" });
    /** El diálogo cabe a los dos anchos, con su captura, y se vuelve al ancho de escritorio. */
    const anchos = async (d: Locator, id: string) => {
      for (const ancho of [390, 1280]) {
        await pagina.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 800 });
        expect(await sobra(pagina), `${id} ${ancho}`).toBe(0);
        expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), `${id} ${ancho}`).toBe(0);
        const cuerpo = d.locator(".db").first();
        expect(await cuerpo.evaluate((e) => e.scrollWidth - e.clientWidth), id).toBe(0);
        await captura(pagina, `UAT-105-${id}-${ancho}`);
      }
    };

    // Los 15 datos, y nada que guardar todavía.
    const ficha = await abrir(nombre);
    let f = await modificar(nombre);
    await expect(f.getByRole("textbox")).toHaveCount(12);
    await expect(f.getByRole("group")).toHaveCount(3);
    await expect(f.getByRole("note")).toContainText(
      "Si alguien tiene abierta esta ficha en Access, al guardarla allí repondrá los datos anteriores. El cambio de un botón se ve en Access al volver a abrir la Lanzadera.",
    );
    await expect(guardar(f)).toBeDisabled();
    await anchos(f, "formulario");

    // Sin efecto en Access: se guarda sin preguntar, y la ficha y la lista enseñan lo nuevo.
    await texto(f, "Nombre corto").fill("  Corto nuevo ");
    await grupo(f, "En pruebas").getByLabel("Sí").check();
    await guardar(f).click();
    await expect(f).toHaveCount(0);
    await expect(ficha.getByText("Datos guardados.")).toBeVisible();
    await expect(dato(ficha, "Nombre corto")).toHaveText("Corto nuevo");
    await expect(dato(ficha, "En pruebas")).toHaveText("Sí");
    await expect(filas(pagina).filter({ hasText: nombre })).toContainText("Corto nuevo");
    const primero = {
      nombrecorto: { anterior: `Corto ${EDITABLE}`, nuevo: "Corto nuevo" },
      enpruebas: { anterior: "No", nuevo: "Sí" },
    };
    expect(auditoria()).toEqual([primero]);
    await captura(pagina, "UAT-105-guardada");

    // Lo que falta se dice junto a su campo, con el foco en el primero, y no se envía nada.
    cambiarFila("coniconoenlanzadera = NULL");
    envios = 0;
    f = await modificar(nombre);
    await texto(f, "Ejecutable").fill(" ");
    await guardar(f).click();
    await expect(f.locator("p.err")).toHaveText([
      "«Ejecutable» es obligatorio.",
      "Elija «Sí» o «No» en «Con icono en la Lanzadera».",
    ]);
    await expect(texto(f, "Ejecutable")).toBeFocused();
    await expect(texto(f, "Ejecutable")).toHaveAccessibleDescription(
      "«Ejecutable» es obligatorio.",
    );
    await expect(grupo(f, "Con icono en la Lanzadera")).toHaveAccessibleDescription(
      "Elija «Sí» o «No» en «Con icono en la Lanzadera».",
    );
    await captura(pagina, "UAT-105-errores");
    await f.getByRole("button", { name: "Cancelar" }).click();
    expect(envios).toBe(0);
    cambiarFila("coniconoenlanzadera = 'Sí'");

    // Con efecto: se pregunta. «No» no guarda y conserva lo escrito.
    f = await modificar(nombre);
    await texto(f, "Ejecutable").fill("dos.accde");
    await texto(f, "Carpeta temporal").fill("Temporal Dos");
    await texto(f, "Carpeta de documentación").fill(RUTA_LARGA);
    await guardar(f).click();
    await expect(no).toBeFocused();
    const cambio = (etiqueta: string) =>
      confirmacion.getByRole("region", { name: etiqueta, exact: true });
    await expect(confirmacion.getByRole("region")).toHaveCount(3);
    await expect(cambio("Ejecutable")).toContainText("Puede dejar de funcionar");
    await expect(dato(cambio("Ejecutable"), "Valor anterior")).toHaveText("uno.accde");
    await expect(dato(cambio("Ejecutable"), "Valor nuevo")).toHaveText("dos.accde");
    await expect(dato(cambio("Ejecutable"), "Efecto")).toContainText("no se abre desde Access");
    await expect(cambio("Carpeta temporal")).toContainText("Funcionará distinto");
    await expect(dato(cambio("Carpeta de documentación"), "Valor anterior")).toHaveText(
      "Sin datos",
    );
    await expect(dato(cambio("Carpeta de documentación"), "Efecto")).toHaveText(
      "Ninguno en Access.",
    );
    await anchos(confirmacion, "confirmacion");
    await no.click();
    await expect(confirmacion).toHaveCount(0);
    await expect(texto(f, "Ejecutable")).toHaveValue("dos.accde");
    expect(envios).toBe(0);

    // El nombre de otra aplicación, el servidor ocupado y la red caída: se dice y no se pierde lo escrito.
    const rechazado = async (mensaje: string) => {
      await guardar(f).click();
      await si.click();
      await expect(f.getByRole("alert")).toHaveText(mensaje);
      await expect(f.getByRole("alert")).toBeInViewport();
      await expect(texto(f, "Ejecutable")).toHaveValue("dos.accde");
    };
    await texto(f, "Nombre").fill(NOMBRE);
    await rechazado("Ya hay otra aplicación con ese nombre.");
    await expect(texto(f, "Nombre")).toBeFocused();
    await expect(texto(f, "Nombre")).toHaveValue(NOMBRE);
    await captura(pagina, "UAT-105-repetido");
    await texto(f, "Nombre").fill(`${nombre} dos`);
    const ruta = `**/api/admin/aplicaciones/${EDITABLE}`;
    const ocupada =
      "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.";
    await pagina.route(ruta, (r) => r.fulfill({ status: 503, json: { error: ocupada } }));
    await rechazado(ocupada);
    await pagina.unroute(ruta);
    await contexto.setOffline(true);
    await rechazado("No se han podido guardar los cambios. Inténtelo de nuevo.");
    await contexto.setOffline(false);
    expect(auditoria()).toEqual([primero]);

    // Al confirmar se guarda, también el nombre: cambian la ficha y la lista, y queda la auditoría.
    await guardar(f).click();
    await si.click();
    const renombrada = pagina.getByRole("dialog", { name: `Ficha de ${nombre} dos`, exact: true });
    await expect(renombrada.getByText("Datos guardados.")).toBeVisible();
    await expect(dato(renombrada, "Ejecutable")).toHaveText("dos.accde");
    await expect(filas(pagina).filter({ hasText: `${nombre} dos` })).toHaveCount(1);
    const cambios = {
      nombreaplicacion: { anterior: nombre, nuevo: `${nombre} dos` },
      nombreejecutable: { anterior: "uno.accde", nuevo: "dos.accde" },
      nombrecarpetatemporal: { anterior: "Temporal Uno", nuevo: "Temporal Dos" },
      nombrecarpetadocumentacion: { anterior: null, nuevo: RUTA_LARGA },
    };
    expect(auditoria()).toEqual([primero, cambios]);

    // Otra persona cambia la ficha mientras tanto: no se guarda y se enseña lo que hay ahora.
    f = await modificar(`${nombre} dos`);
    await texto(f, "Directorio de iconos").fill("otros-iconos");
    cambiarFila("nombredirectoriorecursos = 'recursos-de-otra'");
    await guardar(f).click();
    await expect(f.getByRole("alert")).toHaveText(
      "Los datos de esta aplicación han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.",
    );
    await expect(f.getByRole("alert")).toBeInViewport();
    await expect(texto(f, "Directorio de recursos")).toHaveValue("recursos-de-otra");
    await expect(texto(f, "Directorio de iconos")).toHaveValue("iconos");
    await expect(guardar(f)).toBeDisabled();
    await captura(pagina, "UAT-105-conflicto");
    expect(guardado("nombredirectorioiconos || '|' || nombredirectoriorecursos")).toBe(
      "iconos|recursos-de-otra",
    );
    expect(auditoria()).toHaveLength(2);
    await f.getByRole("button", { name: "Cancelar" }).click();
    await expect(dato(renombrada, "Directorio de recursos")).toHaveText("recursos-de-otra");
    await pagina.keyboard.press("Escape");

    // Una aplicación protegida: su nombre no se cambia y se dice por qué; lo demás, sí.
    const suya = await abrir(protegida);
    f = await modificar(protegida);
    await expect(texto(f, "Nombre")).toHaveAttribute("readonly", "");
    await expect(texto(f, "Nombre")).toHaveAccessibleDescription(
      `El nombre de «${protegida}» no se puede cambiar: la Lanzadera de Access busca esta aplicación por su nombre exacto y, con otro, dejaría de reconocerla.`,
    );
    await anchos(f, "protegida");
    await texto(f, "Icono para el árbol").fill("otro.ico");
    await guardar(f).click();
    await expect(f).toHaveCount(0);
    await expect(dato(suya, "Icono para el árbol")).toHaveText("otro.ico");

    // Al ver y al actuar como otra persona, ni pantalla ni escritura.
    const enviar = async (url: string, data: object) =>
      expect(
        (
          await pagina.request.post(url, { data, headers: { "sec-fetch-site": "same-origin" } })
        ).ok(),
        url,
      ).toBe(true);
    const motivo = "Comprobar la ficha de aplicaciones";
    const sujetoId = quienEs("APLICACION").id;
    for (const [url, data] of [
      ["/api/suplantacion", { sujetoId, motivo, minutos: 15 }],
      ["/api/suplantacion/actuar", { motivo }],
    ] as const) {
      await enviar(url, data);
      await pagina.goto("/admin/aplicaciones");
      await expect(pagina.getByText("Solo para personas administradoras")).toBeVisible();
      await expect(lista(pagina)).toHaveCount(0);
    }
    await enviar("/api/suplantacion/salir", {});
  } finally {
    sql(
      `DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (${EDITABLE}, ${PROTEGIDA})`,
    );
  }
});
