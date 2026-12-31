import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page, type Route, request, test } from "@playwright/test";
import {
  admin,
  anonimo,
  azar,
  cabecera,
  captura,
  caso,
  claveNueva,
  conAcceso,
  cookieDeSesion,
  crearEnlace,
  entrarPorLaPagina,
  iniciar,
  MENSAJE_DEBIL,
  MENSAJE_INCORRECTO,
  menu,
  type Persona,
  paginaConSesion,
  paginaDeAcceso,
  paginaNueva,
  sesion,
  sesionAdmin,
} from "./comun.js";

/*
 * Entrar, bloqueo, salir y cambiar la contraseña. Cada caso usa su propia persona, para que el bloqueo o el cambio de
 * contraseña de una no afecte a las demás. Fallos de contraseña que provocan, contra el límite de 50 por dirección:
 * UAT-20, 2; UAT-21, 3; UAT-22, 8; UAT-24, 2; UAT-57, 3; UAT-58, 1; UAT-102, 2.
 */
const gente = {} as Record<
  | "entra"
  | "errores"
  | "vacios"
  | "bloqueada"
  | "libre"
  | "sale"
  | "cambia"
  | "caduca"
  | "vuelve"
  | "cancela"
  | "envia"
  | "duda",
  Persona
>;

const campoCorreo = (p: Page | Locator) => p.getByLabel("Correo electrónico");
const campoClave = (p: Page | Locator) => p.getByLabel("Contraseña", { exact: true });
/** Cuánto se sale la página de la pantalla, a lo ancho. */
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const cerrarSesion = async (p: Page) => {
  await cabecera(p).getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(paginaDeAcceso(p)).toBeVisible();
};

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  const nombres = {
    entra: "Persona Prueba11",
    errores: "Persona Prueba12",
    vacios: "Persona Prueba13",
    bloqueada: "Persona Prueba14",
    libre: "Persona Prueba15",
    sale: "Persona Prueba16",
    cambia: "Persona Prueba17",
    caduca: "Persona Prueba18",
    vuelve: "Persona Prueba19",
    cancela: "Persona Prueba27",
    envia: "Persona Prueba28",
    duda: "Persona Prueba29",
  } as const;
  for (const [clave, nombre] of Object.entries(nombres) as [keyof typeof nombres, string][]) {
    gente[clave] = await conAcceso(quien, nombre);
  }
  await quien.dispose();
});

caso("UAT-19", async ({ browser }) => {
  const yo = gente.entra;
  const { contexto, pagina } = await paginaNueva(browser);
  await expect(paginaDeAcceso(pagina)).toBeVisible();
  // Sin sesión, el servidor no da nada.
  expect((await pagina.request.get("/api/me")).status()).toBe(401);
  expect(await cookieDeSesion(contexto)).toBeUndefined();
  await captura(pagina, "UAT-19-acceso");

  const r = await iniciar(pagina, yo.email, yo.password);
  expect(r.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  await expect(paginaDeAcceso(pagina)).toHaveCount(0);
  await expect(cabecera(pagina).getByText(yo.nombre)).toBeVisible();
  await captura(pagina, "UAT-19-dentro");

  // La sesión es del servidor, de esta persona, y la cookie no se lee desde la página.
  const cookie = await cookieDeSesion(contexto);
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect(await pagina.evaluate(() => document.cookie)).toBe("");
  const me = await pagina.request.get("/api/me");
  expect(me.status()).toBe(200);
  const { usuario } = await me.json();
  expect(usuario.id).toBe(yo.id);
  expect(usuario.email).toBe(yo.email);
});

caso("UAT-20", async ({ browser }) => {
  const yo = gente.errores;
  const { contexto, pagina } = await paginaNueva(browser);
  const alerta = pagina.getByRole("alert");

  const mala = await iniciar(pagina, yo.email, `no-es-esta-${azar()}`);
  expect(mala.status()).toBe(401);
  const cuerpoMala = await mala.json();
  expect(cuerpoMala).toEqual({ error: MENSAJE_INCORRECTO });
  await expect(alerta).toHaveText(MENSAJE_INCORRECTO);
  await expect(paginaDeAcceso(pagina)).toBeVisible();
  await expect(menu(pagina)).toHaveCount(0);
  expect(await cookieDeSesion(contexto)).toBeUndefined();
  expect((await pagina.request.get("/api/me")).status()).toBe(401);
  await captura(pagina, "UAT-20-clave-incorrecta");

  const desconocida = await iniciar(pagina, `nadie${azar()}@ejemplo.invalid`, claveNueva());
  expect(desconocida.status()).toBe(401);
  // Lo mismo que con una contraseña equivocada: no se sabe qué correos existen.
  expect(await desconocida.json()).toEqual(cuerpoMala);
  await expect(alerta).toHaveText(MENSAJE_INCORRECTO);
  await expect(menu(pagina)).toHaveCount(0);
  expect(await cookieDeSesion(contexto)).toBeUndefined();
  expect((await pagina.request.get("/api/me")).status()).toBe(401);
  await captura(pagina, "UAT-20-correo-desconocido");

  // Dos fallos no bloquean: la contraseña correcta entra.
  const buena = await iniciar(pagina, yo.email, yo.password);
  expect(buena.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  expect((await pagina.request.get("/api/me")).status()).toBe(200);
});

caso("UAT-21", async ({ browser }) => {
  const yo = gente.vacios;
  const { contexto, pagina } = await paginaNueva(browser);
  const enviadas: string[] = [];
  pagina.on("request", (r) => {
    if (r.url().endsWith("/api/auth/login")) enviadas.push(r.url());
  });
  const correo = pagina.getByLabel("Correo electrónico");
  const clave = pagina.getByLabel("Contraseña", { exact: true });
  const entrar = pagina.getByRole("button", { name: "Entrar" });
  const falta = (campo: typeof correo) =>
    campo.evaluate((e: HTMLInputElement) => e.validity.valueMissing);

  // Todo vacío: el foco queda en el primer campo que falta y no se llama al servidor.
  await entrar.click();
  await expect(correo).toBeFocused();
  expect(await falta(correo)).toBe(true);
  await captura(pagina, "UAT-21-vacio");

  // Solo el correo: falta la contraseña.
  await correo.fill(yo.email);
  await entrar.click();
  await expect(clave).toBeFocused();
  expect(await falta(clave)).toBe(true);

  // Un correo mal escrito no se envía.
  await correo.fill("sin-arroba");
  await clave.fill("cualquiera-123456");
  await entrar.click();
  await expect(correo).toBeFocused();
  expect(await correo.evaluate((e: HTMLInputElement) => e.validity.typeMismatch)).toBe(true);
  await pagina.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  expect(enviadas).toEqual([]);
  expect((await pagina.request.get("/api/me")).status()).toBe(401);
  expect(await cookieDeSesion(contexto)).toBeUndefined();

  // Si se le envían igualmente, el servidor los rechaza como datos no válidos, sin abrir sesión.
  for (const datos of [
    { email: "", password: "" },
    { email: "   ", password: "cualquiera-123456" },
    { email: yo.email, password: "" },
  ]) {
    const r = await pagina.request.post("/api/auth/login", {
      data: datos,
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(r.status(), JSON.stringify(datos.email)).toBe(400);
    expect(await r.json()).toEqual({ error: "Datos de acceso no válidos." });
    expect(r.headers()["set-cookie"]).toBeUndefined();
  }
  expect((await pagina.request.get("/api/me")).status()).toBe(401);

  // Intro en la contraseña envía el formulario igual que el botón.
  await correo.fill(yo.email);
  await clave.fill(yo.password);
  const [respuesta] = await Promise.all([
    pagina.waitForResponse((r) => r.url().endsWith("/api/auth/login")),
    clave.press("Enter"),
  ]);
  expect(respuesta.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  expect((await pagina.request.get("/api/me")).status()).toBe(200);
  expect(enviadas).toHaveLength(1);
});

caso("UAT-22", async ({ browser }) => {
  const yo = gente.bloqueada;
  const { contexto, pagina } = await paginaNueva(browser);
  const sin = await anonimo();

  // Cinco contraseñas equivocadas seguidas desde esta dirección. Desde la quinta, la persona queda bloqueada.
  for (let i = 1; i <= 5; i++) {
    const r = await sin.post("/api/auth/login", {
      data: { email: yo.email, password: `mala-${i}-${azar()}` },
    });
    expect(r.status(), `fallo ${i}`).toBe(401);
    expect(await r.json()).toEqual({ error: MENSAJE_INCORRECTO });
  }

  // Con la contraseña correcta, en la página: mismo mensaje y ninguna sesión.
  const bloqueada = await iniciar(pagina, yo.email, yo.password);
  expect(bloqueada.status()).toBe(401);
  expect(await bloqueada.json()).toEqual({ error: MENSAJE_INCORRECTO });
  await expect(pagina.getByRole("alert")).toHaveText(MENSAJE_INCORRECTO);
  await expect(menu(pagina)).toHaveCount(0);
  expect(await cookieDeSesion(contexto)).toBeUndefined();
  await captura(pagina, "UAT-22-bloqueada");

  // Y en la API, sin cookie de sesión.
  const r = await sin.post("/api/auth/login", { data: { email: yo.email, password: yo.password } });
  expect(r.status()).toBe(401);
  expect(r.headers()["set-cookie"]).toBeUndefined();
  expect((await sin.get("/api/me")).status()).toBe(401);

  // El bloqueo es de esa persona: otra sigue entrando desde la misma dirección.
  const libre = await sesion(gente.libre.email, gente.libre.password);
  expect((await libre.get("/api/me")).status()).toBe(200);

  // Con un enlace nuevo elige otra contraseña y vuelve a entrar desde esa dirección; la anterior ya no vale.
  const quien = await sesionAdmin();
  const nueva = claveNueva();
  const uso = await sin.post("/api/acceso", {
    data: { token: await crearEnlace(quien, yo.id), password: nueva },
  });
  expect(uso.status()).toBe(204);
  const vieja = await sin.post("/api/auth/login", {
    data: { email: yo.email, password: yo.password },
  });
  expect(vieja.status()).toBe(401);
  const entra = await iniciar(pagina, yo.email, nueva);
  expect(entra.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  expect((await pagina.request.get("/api/me")).status()).toBe(200);
  await captura(pagina, "UAT-22-liberada");
  await Promise.all([libre.dispose(), quien.dispose(), sin.dispose()]);
});

caso("UAT-23", async ({ browser }) => {
  const yo = gente.sale;
  const { contexto, pagina } = await entrarPorLaPagina(browser, yo);
  // Otra sesión de la misma persona, que debe seguir abierta.
  const otra = await sesion(yo.email, yo.password);
  expect((await otra.get("/api/me")).status()).toBe(200);

  // Una pantalla más del historial, para poder volver atrás desde la salida.
  await menu(pagina).getByRole("link", { name: "Mi perfil" }).click();
  await expect(pagina.getByRole("heading", { level: 1, name: "Mi perfil" })).toBeVisible();
  const cookie = await cookieDeSesion(contexto);
  expect(cookie).toBeDefined();
  const vieja = await request.newContext({
    baseURL: process.env.UAT_URL,
    extraHTTPHeaders: { cookie: `${cookie?.name}=${cookie?.value}` },
  });
  for (const ruta of ["/api/me", "/api/perfil", "/api/resumen", "/api/marco"]) {
    expect((await vieja.get(ruta)).status(), `${ruta} antes de salir`).toBe(200);
  }
  await captura(pagina, "UAT-23-dentro");

  await cabecera(pagina).getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(paginaDeAcceso(pagina)).toBeVisible();
  expect(await cookieDeSesion(contexto)).toBeUndefined();
  await captura(pagina, "UAT-23-fuera");

  // La sesión ha terminado en el servidor: con la cookie de antes ya no se obtiene nada.
  for (const ruta of ["/api/me", "/api/perfil", "/api/resumen", "/api/marco"]) {
    const r = await vieja.get(ruta);
    expect(r.status(), `${ruta} después de salir`).toBe(401);
    expect(await r.text(), ruta).not.toContain(yo.email);
  }
  // Pero solo esa: la otra sesión de la persona sigue abierta.
  expect((await otra.get("/api/me")).status()).toBe(200);

  // Volver atrás no enseña ningún dato.
  await pagina.goBack();
  await expect(paginaDeAcceso(pagina)).toBeVisible();
  await expect(pagina.getByText(yo.email)).toHaveCount(0);
  await expect(pagina.getByText(yo.nombre)).toHaveCount(0);
  await expect(menu(pagina)).toHaveCount(0);
  await expect(pagina.getByRole("table")).toHaveCount(0);
  await captura(pagina, "UAT-23-atras");
  await Promise.all([vieja.dispose(), otra.dispose()]);
});

caso("UAT-24", async ({ browser }) => {
  const yo = gente.cambia;
  const { contexto, pagina } = await paginaConSesion(browser, yo);
  const otra = await sesion(yo.email, yo.password);
  expect((await otra.get("/api/me")).status()).toBe(200);
  const enviadas: string[] = [];
  pagina.on("request", (r) => {
    if (r.url().endsWith("/api/contrasena")) enviadas.push(r.method());
  });

  await cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" }).click();
  const d = pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  await expect(d).toBeVisible();
  const rellenar = async (actual: string, nueva: string, repetida = nueva) => {
    await d.getByLabel("Contraseña actual").fill(actual);
    await d.getByLabel("Contraseña nueva", { exact: true }).fill(nueva);
    await d.getByLabel("Repita la contraseña nueva").fill(repetida);
  };
  const enviar = () => d.getByRole("button", { name: "Cambiar contraseña" }).click();
  const largo = "La contraseña debe tener entre 12 y 200 caracteres.";
  const valida = claveNueva();

  // Lo que se ve en la página no llega al servidor.
  await enviar();
  await expect(d.getByText("Escriba su contraseña actual.")).toBeVisible();
  await expect(d.getByText(largo)).toBeVisible();
  await captura(pagina, "UAT-24-vacio");
  await rellenar(yo.password, "corta");
  await enviar();
  await expect(d.getByText(largo)).toBeVisible();
  await rellenar(yo.password, valida, `${valida}x`);
  await enviar();
  await expect(d.getByText("Las dos contraseñas no coinciden.")).toBeVisible();
  await rellenar(yo.password, yo.password);
  await enviar();
  await expect(d.getByText("La contraseña nueva debe ser distinta de la actual.")).toBeVisible();
  await pagina.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  expect(enviadas).toEqual([]);

  // Lo que solo sabe el servidor: una contraseña fácil de adivinar y una actual equivocada.
  await rellenar(yo.password, "contrasena-clave-secreto");
  await enviar();
  await expect(d.getByRole("alert")).toHaveText(MENSAJE_DEBIL);
  await captura(pagina, "UAT-24-debil");
  await rellenar(`incorrecta-${azar()}`, valida);
  await enviar();
  await expect(d.getByRole("alert")).toHaveText("La contraseña actual no es correcta.");
  await captura(pagina, "UAT-24-actual-incorrecta");
  expect(enviadas).toEqual(["POST", "POST"]);
  // Nada ha cambiado: la sesión sigue, la otra también, y la contraseña es la de antes.
  expect((await pagina.request.get("/api/me")).status()).toBe(200);
  expect((await otra.get("/api/me")).status()).toBe(200);

  await rellenar(yo.password, valida);
  await enviar();
  await expect(d.getByRole("status")).toContainText("Contraseña cambiada");
  expect(enviadas).toHaveLength(3);
  await captura(pagina, "UAT-24-cambiada");

  // La anterior ya no entra; la nueva sí. Esta sesión sigue y la otra se ha cerrado.
  const sin = await anonimo();
  const vieja = await sin.post("/api/auth/login", {
    data: { email: yo.email, password: yo.password },
  });
  expect(vieja.status()).toBe(401);
  expect((await pagina.request.get("/api/me")).status()).toBe(200);
  expect((await otra.get("/api/me")).status()).toBe(401);
  const nueva = await sin.post("/api/auth/login", { data: { email: yo.email, password: valida } });
  expect(nueva.status()).toBe(204);
  await d.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(d).toHaveCount(0);
  await contexto.close();
  await Promise.all([otra.dispose(), sin.dispose()]);
});

caso("UAT-55", async ({ browser }) => {
  const yo = gente.caduca;
  const { contexto, pagina } = await paginaNueva(browser);
  const guardado = () =>
    pagina.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  const preparada = async (donde: Page | Locator, correo: string) => {
    await expect(campoCorreo(donde)).toHaveValue(correo);
    await expect(correo ? campoClave(donde) : campoCorreo(donde)).toBeFocused();
  };

  // Sin nada escrito, se empieza por el correo.
  await preparada(pagina, "");
  await captura(pagina, "UAT-55-acceso-1366");
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.reload();
  await preparada(pagina, "");
  expect(await sobra(pagina)).toBe(0);
  await captura(pagina, "UAT-55-acceso-390");

  // Lo que necesita el navegador para ofrecer el correo, si la persona ha decidido guardarlo en él.
  for (const [campo, name, type, autocomplete] of [
    [campoCorreo(pagina), "email", "email", "username"],
    [campoClave(pagina), "password", "password", "current-password"],
  ] as const) {
    await expect(campo).toHaveAttribute("name", name);
    await expect(campo).toHaveAttribute("type", type);
    await expect(campo).toHaveAttribute("autocomplete", autocomplete);
  }
  const formulario = pagina.locator("form").filter({ has: campoClave(pagina) });
  await expect(formulario.getByLabel("Correo electrónico")).toHaveCount(1);
  await expect(formulario.getByRole("button", { name: "Entrar" })).toHaveAttribute(
    "type",
    "submit",
  );

  // La sesión caduca: el correo de la persona ya está escrito.
  const caducar = async () => {
    await contexto.clearCookies();
    await menu(pagina)
      .getByRole("link", { name: /Mi perfil/ })
      .first()
      .click();
    return pagina.getByRole("dialog", { name: "La sesión ha caducado" });
  };
  expect((await iniciar(pagina, yo.email, yo.password)).status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  await preparada(await caducar(), yo.email);
  await captura(pagina, "UAT-55-caducada");

  // Tras salir, la aplicación no ha guardado nada en el navegador y el acceso sale vacío.
  await pagina.goto("/");
  expect((await iniciar(pagina, admin().email, admin().password)).status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  await cerrarSesion(pagina);
  await preparada(pagina, "");
  for (const dato of [yo.email, yo.password, admin().email, admin().password]) {
    expect(await guardado()).not.toContain(dato);
  }

  // Viendo a otra persona no se escribe ningún correo, tampoco el suyo.
  expect((await iniciar(pagina, admin().email, admin().password)).status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  const r = await pagina.request.post("/api/suplantacion", {
    data: { sujetoId: yo.id, motivo: "Comprobar el acceso caducado", minutos: 15 },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.status()).toBe(201);
  await pagina.goto("/");
  await expect(pagina.getByLabel(/^Suplantación activa/)).toBeVisible();
  const cookies = await contexto.cookies();
  await preparada(await caducar(), "");
  // Con su sesión de nuevo, salir termina también la suplantación.
  await contexto.addCookies(cookies);
  await pagina.goto("/");
  await cerrarSesion(pagina);
  await contexto.close();
});

caso("UAT-56", async ({ browser }) => {
  const yo = gente.vuelve;
  // Un perfil en disco: al cerrar se pierde todo lo que el navegador no guarda, como las cookies de sesión sin fecha.
  const perfil = mkdtempSync(join(tmpdir(), "lanzadera-uat-perfil-"));
  const abrir = async () => {
    const contexto = await browser.browserType().launchPersistentContext(perfil, {
      baseURL: process.env.UAT_URL,
      viewport: { width: 390, height: 844 },
      locale: "es-ES",
    });
    const pagina = await contexto.newPage();
    await pagina.goto("/");
    return { contexto, pagina };
  };
  try {
    let { contexto, pagina } = await abrir();
    expect((await iniciar(pagina, yo.email, yo.password)).status()).toBe(204);
    await expect(menu(pagina).getByText("Inicio")).toBeVisible();
    await contexto.close();

    ({ contexto, pagina } = await abrir());
    await expect(menu(pagina).getByText("Inicio")).toBeVisible();
    expect((await (await pagina.request.get("/api/me")).json()).usuario.id).toBe(yo.id);
    await captura(pagina, "UAT-56-sigue-dentro");
    await cerrarSesion(pagina);
    await contexto.close();

    ({ contexto, pagina } = await abrir());
    await expect(paginaDeAcceso(pagina)).toBeVisible();
    await expect(campoClave(pagina)).toHaveValue("");
    expect((await pagina.request.get("/api/me")).status()).toBe(401);
    await captura(pagina, "UAT-56-pide-la-clave");
    await contexto.close();
  } finally {
    rmSync(perfil, { recursive: true, force: true });
  }
});

caso("UAT-57", async ({ browser }) => {
  const yo = gente.cancela;
  const { contexto, pagina } = await paginaConSesion(browser, yo);
  const enviadas: string[] = [];
  pagina.on("request", (r) => {
    if (r.url().endsWith("/api/contrasena")) enviadas.push(r.method());
  });
  const d = pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  const campos = [
    d.getByLabel("Contraseña actual"),
    d.getByLabel("Contraseña nueva", { exact: true }),
    d.getByLabel("Repita la contraseña nueva"),
  ];
  const abrirVacio = async () => {
    await cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" }).click();
    for (const campo of campos) await expect(campo).toHaveValue("");
  };
  const formas: [string, () => Promise<void>][] = [
    ["cancelar", () => d.getByRole("button", { name: "Cancelar" }).click()],
    ["cruz", () => d.getByRole("button", { name: "Cerrar", exact: true }).click()],
    ["escape", () => pagina.keyboard.press("Escape")],
  ];
  const sin = await anonimo();
  const entrar = async (password: string) =>
    (await sin.post("/api/auth/login", { data: { email: yo.email, password } })).status();

  for (const [forma, cerrar] of formas) {
    const nueva = claveNueva();
    for (const ancho of [1366, 390]) {
      await pagina.setViewportSize({ width: ancho, height: 844 });
      await abrirVacio();
      for (const [i, valor] of [yo.password, nueva, nueva].entries()) await campos[i]?.fill(valor);
      expect(await sobra(pagina), `${forma} a ${ancho}`).toBe(0);
      await captura(pagina, `UAT-57-${forma}-${ancho}`);
      await cerrar();
      await expect(d).toHaveCount(0);
    }
    expect((await pagina.request.get("/api/me")).status(), forma).toBe(200);
    expect(await entrar(nueva), `la nueva, tras ${forma}`).toBe(401);
    expect(await entrar(yo.password), `la de antes, tras ${forma}`).toBe(204);
  }
  await abrirVacio();
  await captura(pagina, "UAT-57-vacio");
  expect(enviadas).toEqual([]);
  await contexto.close();
  await sin.dispose();
});

caso("UAT-58", async ({ browser }) => {
  const yo = gente.envia;
  const { contexto, pagina } = await paginaConSesion(browser, yo);
  const d = pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  const cruz = d.getByRole("button", { name: "Cerrar", exact: true }).first();
  const nueva = claveNueva();
  await cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" }).click();

  // La respuesta se retiene hasta haber intentado cerrar: primero la de un rechazo y después la del cambio.
  const enviarSinPoderCerrar = async (actual: string, ancho: number) => {
    await pagina.setViewportSize({ width: ancho, height: 844 });
    let soltar = () => {};
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await pagina.route("**/api/contrasena", async (ruta) => {
      await retenida;
      await ruta.continue();
    });
    await d.getByLabel("Contraseña actual").fill(actual);
    await d.getByLabel("Contraseña nueva", { exact: true }).fill(nueva);
    await d.getByLabel("Repita la contraseña nueva").fill(nueva);
    await d.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(d.locator('[aria-busy="true"]')).toBeVisible();
    // Escape, dos veces: tras la primera, el diálogo se ha vuelto a abrir y tiene que resistir otra.
    for (const cerrar of [
      () => pagina.keyboard.press("Escape"),
      () => pagina.keyboard.press("Escape"),
      () => cruz.click(),
    ]) {
      await cerrar();
      await pagina.evaluate(
        () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await expect(d).toBeVisible();
    }
    await expect(d.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await captura(pagina, `UAT-58-enviando-${ancho}`);
    soltar();
  };

  await enviarSinPoderCerrar(`incorrecta-${azar()}`, 1366);
  await expect(d.getByRole("alert")).toHaveText("La contraseña actual no es correcta.");
  await pagina.keyboard.press("Escape");
  await expect(d).toHaveCount(0);

  await pagina.unroute("**/api/contrasena");
  await cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" }).click();
  await enviarSinPoderCerrar(yo.password, 390);
  await expect(d.getByRole("status")).toContainText("Contraseña cambiada");
  await captura(pagina, "UAT-58-cambiada-390");
  await cruz.click();
  await expect(d).toHaveCount(0);
  await (await sesion(yo.email, nueva)).dispose();
  await contexto.close();
});

caso("UAT-102", async ({ browser }) => {
  const yo = gente.duda;
  const { contexto, pagina } = await paginaConSesion(browser, yo);
  // El plazo de 20 segundos, acortado; los demás siguen igual.
  await pagina.addInitScript(() => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => original(ms === 20_000 ? 2_000 : ms);
  });
  await pagina.reload();
  // Con la página ya cargada: si se corta la red antes, dice «Servidor no disponible».
  await expect(cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" })).toBeVisible();
  let enviadas = 0;
  pagina.on("request", (r) => {
    if (r.url().endsWith("/api/contrasena")) enviadas += 1;
  });
  const d = pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  const nueva = claveNueva();
  const intentar = async (caso: string, ancho: number, mensaje: string) => {
    await pagina.setViewportSize({ width: ancho, height: 844 });
    await cabecera(pagina).getByRole("button", { name: "Cambiar contraseña" }).click();
    await d.getByLabel("Contraseña actual").fill(yo.password);
    await d.getByLabel("Contraseña nueva", { exact: true }).fill(nueva);
    await d.getByLabel("Repita la contraseña nueva").fill(nueva);
    await d.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(d.getByRole("alert")).toHaveText(mensaje);
    expect(await sobra(pagina), caso).toBe(0);
    await captura(pagina, `UAT-102-${caso}-${ancho}`);
  };
  const cerrar = async () => {
    await pagina.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
  };
  const sin = await anonimo();
  const entrar = async (password: string) =>
    (await sin.post("/api/auth/login", { data: { email: yo.email, password } })).status();

  // Sin conexión: se dice al momento, y al volver la red no sale nada.
  await contexto.setOffline(true);
  await intentar("sin-conexion", 390, "No hay conexión. La contraseña no ha cambiado.");
  await cerrar();
  await contexto.setOffline(false);
  await pagina.waitForTimeout(2_000);
  expect(enviadas).toBe(0);
  expect(await entrar(nueva)).toBe(401);
  expect(await entrar(yo.password)).toBe(204);

  // La petición sale y no se sabe qué ha pasado con ella. En la última, el servidor sí ha hecho el cambio.
  let hecho = 0;
  const finales: [string, number, (ruta: Route) => Promise<void>][] = [
    ["puerta", 1366, (ruta) => ruta.fulfill({ status: 503, body: "Servicio no disponible" })],
    ["corte", 390, (ruta) => ruta.abort("connectionreset")],
    [
      "plazo",
      390,
      async (ruta) => {
        hecho = (await ruta.fetch()).status();
      },
    ],
  ];
  for (const [forma, ancho, responder] of finales) {
    await pagina.route("**/api/contrasena", responder);
    await intentar(
      forma,
      ancho,
      "No sabemos si la contraseña ha cambiado. La próxima vez, pruebe a entrar con la nueva y, si no funciona, con la anterior.",
    );
    await expect(d.getByRole("button", { name: "Cambiar contraseña" })).toHaveCount(0);
    await cerrar();
    await pagina.unroute("**/api/contrasena");
  }
  expect(enviadas).toBe(3);
  expect(hecho).toBe(204);
  expect(await entrar(yo.password)).toBe(401);
  expect(await entrar(nueva)).toBe(204);
  await contexto.close();
  await sin.dispose();
});
