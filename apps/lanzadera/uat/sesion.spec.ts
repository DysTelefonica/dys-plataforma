import { expect, request, test } from "@playwright/test";
import {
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
 * UAT-20, 2; UAT-21, 3; UAT-22, 8; UAT-24, 2.
 */
const gente = {} as Record<
  "entra" | "errores" | "vacios" | "bloqueada" | "libre" | "sale" | "cambia",
  Persona
>;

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
