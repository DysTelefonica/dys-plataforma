import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, request, test } from "@playwright/test";
import {
  admin,
  anonimo,
  azar,
  captura,
  caso,
  claveNueva,
  conAcceso,
  MENSAJE_ENLACE,
  modificarFila,
  type Persona,
  paginaConSesion,
  paginaNueva,
  sesion,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * El enlace de acceso por correo: «He olvidado mi contraseña» (UAT-64 a 66, 68, 70) y el envío desde la ficha (UAT-67,
 * 68), y la función apagada (UAT-69, con otra instalación sobre la misma base). El correo no sale de la Lanzadera: se
 * lee la cola con el dueño de la base de pruebas. Cada caso usa a su persona, porque son tres correos por hora y cuenta.
 * Cuentan contra el límite de la dirección (20 cada 15 minutos) los pedidos de UAT-64 (1), 65 (2), 66 (7), 68 (1) y 70 (4).
 *
 * Va tras zz-correos: registra a sus personas al empezar y no debe cambiar lo que cuentan los ficheros anteriores.
 */
const MENSAJE_PEDIDO =
  "Si hay una cuenta activa con ese correo, recibirá un mensaje con un enlace para elegir una contraseña nueva. Si no le llega en unos minutos, pídalo a quien administra la Lanzadera.";
const ASUNTO = "Enlace para elegir su contraseña de la Lanzadera";

const gente = {} as Record<
  "pide" | "abre" | "comparada" | "desactivada" | "enviada" | "estrecha" | "limite" | "apagada",
  Persona
>;

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  const nombres = {
    pide: "Persona Prueba201",
    abre: "Persona Prueba202",
    comparada: "Persona Prueba203",
    desactivada: "Persona Prueba204",
    enviada: "Persona Prueba205",
    estrecha: "Persona Prueba206",
    limite: "Persona Prueba207",
    apagada: "Persona Prueba208",
  } as const;
  for (const [clave, nombre] of Object.entries(nombres) as [keyof typeof nombres, string][]) {
    gente[clave] = await conAcceso(quien, nombre);
  }
  modificarFila(gente.desactivada.email, "activado = 0");
  await quien.dispose();
});

const comoTexto = (valor: string) => valor.replaceAll("'", "''");
const correosDe = (correo: string) =>
  Number(
    sql(
      `SELECT count(*) FROM correos_legacy.tbcorreosenviados WHERE destinatarios = '${comoTexto(correo)}' AND asunto = '${ASUNTO}'`,
    ),
  );
const enlacesDe = (id: number) =>
  Number(sql(`SELECT count(*) FROM lanzadera.enlaces_acceso WHERE usuario_id = ${id}`));
const envios = (id: number) =>
  Number(
    sql(
      `SELECT count(*) FROM lanzadera.auditoria_administracion WHERE accion = 'enlace_creado' AND sujeto_id = ${id} AND detalle->>'medio' = 'correo'`,
    ),
  );
/** Espera a que el trabajo de fondo ponga el correo: la respuesta no lo aguarda. */
const esperarCorreos = (correo: string, cuantos: number) =>
  expect.poll(() => correosDe(correo), { timeout: 15_000 }).toBe(cuantos);

type Correo = {
  aplicacion: string;
  destinatarios: string;
  destinatariosconcopia: string | null;
  destinatariosconcopiaoculta: string | null;
  asunto: string;
  cuerpo: string;
  cuerpohtml: number;
};
const ultimoCorreo = (correo: string): Correo =>
  JSON.parse(
    sql(
      `SELECT row_to_json(t) FROM (SELECT aplicacion, destinatarios, destinatariosconcopia, destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml FROM correos_legacy.tbcorreosenviados WHERE destinatarios = '${comoTexto(correo)}' AND asunto = '${ASUNTO}' ORDER BY idcorreo DESC LIMIT 1) t`,
    ),
  );
/** La dirección del enlace: la línea del cuerpo que la lleva, sola. */
function direccionDe(c: Correo): string {
  const lineas = c.cuerpo.split("\r\n").filter((l) => l.includes("/acceso#"));
  expect(lineas).toHaveLength(1);
  return lineas[0] ?? "";
}

const pedirPorLaApi = async (correo: string, sin?: Awaited<ReturnType<typeof anonimo>>) => {
  const cliente = sin ?? (await anonimo());
  const r = await cliente.post("/api/auth/olvido", { data: { email: correo } });
  return { estado: r.status(), cuerpo: await r.text() };
};

const botonOlvido = (p: Page) => p.getByRole("button", { name: "He olvidado mi contraseña" });
const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const mensaje = (p: Page) => p.getByRole("status").filter({ hasText: "Si hay una cuenta activa" });

/** Desde el inicio de sesión: abre «He olvidado mi contraseña», escribe el correo y envía con el botón o con Intro. */
async function pedirPorLaPagina(pagina: Page, correo: string, conIntro = false, abrir = true) {
  if (abrir) await botonOlvido(pagina).click();
  await expect(
    pagina.getByRole("heading", { level: 1, name: "He olvidado mi contraseña" }),
  ).toBeVisible();
  await pagina.getByLabel("Correo electrónico").fill(correo);
  const [respuesta] = await Promise.all([
    pagina.waitForResponse((r) => r.url().endsWith("/api/auth/olvido")),
    conIntro
      ? pagina.getByLabel("Correo electrónico").press("Enter")
      : pagina.getByRole("button", { name: "Enviar enlace" }).click(),
  ]);
  return respuesta;
}

/** El diálogo del enlace de una persona, abierto desde la lista de personas de la administradora. */
async function abrirDialogoDelEnlace(pagina: Page, nombre: string) {
  await pagina
    .getByRole("table", { name: "Personas con acceso a la Lanzadera" })
    .locator("tbody tr")
    .filter({ hasText: nombre })
    .getByRole("button", { name: /^Enlace de acceso de / })
    .click();
  const d = pagina.getByRole("dialog", { name: `Enlace de acceso para ${nombre}` });
  await expect(d).toBeVisible();
  return d;
}

caso("UAT-64", async ({ browser }) => {
  const yo = gente.pide;
  expect(correosDe(yo.email)).toBe(0);
  const { pagina, contexto } = await paginaNueva(browser);
  await pagina.setViewportSize({ width: 1280, height: 800 });
  await expect(botonOlvido(pagina)).toBeVisible();
  await captura(pagina, "UAT-64-acceso-1280");

  const r = await pedirPorLaPagina(pagina, yo.email);
  expect(r.status()).toBe(202);
  // Un solo mensaje, con el foco en él, anunciado, y sin formulario con el que pedir otra vez.
  await expect(mensaje(pagina)).toHaveText(MENSAJE_PEDIDO);
  await expect(mensaje(pagina)).toBeFocused();
  await expect(pagina.getByRole("button", { name: "Enviar enlace" })).toHaveCount(0);
  await expect(pagina.getByLabel("Correo electrónico")).toHaveCount(0);
  await captura(pagina, "UAT-64-enviado-1280");

  await esperarCorreos(yo.email, 1);
  const c = ultimoCorreo(yo.email);
  expect(c).toMatchObject({
    aplicacion: "Lanzadera",
    destinatarios: yo.email,
    destinatariosconcopia: null,
    destinatariosconcopiaoculta: null,
    asunto: ASUNTO,
    cuerpohtml: 0,
  });
  // La dirección es la configurada; el texto, formal y en líneas con CRLF.
  expect(direccionDe(c)).toMatch(new RegExp(`^${process.env.UAT_URL}/acceso#[\\w-]{43}$`));
  expect(c.cuerpo).toContain(`Estimado/a ${yo.nombre}:`);
  expect(c.cuerpo).toContain("válido durante 24 horas");
  expect(c.cuerpo).toContain("una sola vez");
  expect(c.cuerpo).not.toMatch(/(?<!\r)\n/);
  expect(c.asunto).not.toContain(yo.nombre);
  // Ni el mensaje de la pantalla ni la respuesta dicen nada de la cuenta, y nadie más recibe nada.
  expect(correosDe(yo.email)).toBe(1);
  await contexto.close();
});

caso("UAT-65", async ({ browser }) => {
  const yo = gente.abre;
  const sin = await anonimo();
  expect((await pedirPorLaApi(yo.email, sin)).estado).toBe(202);
  await esperarCorreos(yo.email, 1);
  const primero = direccionDe(ultimoCorreo(yo.email));
  // Un segundo pedido cancela el anterior.
  expect((await pedirPorLaApi(yo.email, sin)).estado).toBe(202);
  await esperarCorreos(yo.email, 2);
  const direccion = direccionDe(ultimoCorreo(yo.email));
  expect(direccion).not.toBe(primero);
  const cancelado = await sin.post("/api/acceso", {
    data: { token: primero.split("#")[1], password: claveNueva() },
  });
  expect(cancelado.status()).toBe(400);
  expect(await cancelado.json()).toEqual({ error: MENSAJE_ENLACE });

  // Se abre dos veces, como hace un filtro de correo antes que la persona: nada se gasta.
  const { pagina: una } = await paginaNueva(browser, direccion);
  const { pagina: otra } = await paginaNueva(browser, direccion);
  for (const p of [una, otra]) {
    await expect(p.getByRole("heading", { level: 1, name: "Elija su contraseña" })).toBeVisible();
  }
  await una.reload();
  expect(
    sql(
      `SELECT count(*) FROM lanzadera.enlaces_acceso WHERE usuario_id = ${yo.id} AND usado_en IS NULL AND cancelado_en IS NULL`,
    ),
  ).toBe("1");

  // La contraseña se guarda una vez: el enlace se gasta al guardarla, no antes.
  const nueva = claveNueva();
  await otra.getByLabel("Contraseña nueva").fill(nueva);
  await otra.getByLabel("Repita la contraseña").fill(nueva);
  await otra.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(otra.getByRole("heading", { level: 1, name: "Contraseña guardada" })).toBeVisible();
  expect(
    sql(
      `SELECT count(*) FROM lanzadera.enlaces_acceso WHERE usuario_id = ${yo.id} AND usado_en IS NOT NULL`,
    ),
  ).toBe("2");
  // La primera página sigue abierta con su fragmento ya leído: ya no hay nada que usar.
  await sesion(yo.email, nueva);
  const vieja = await anonimo();
  const antigua = await vieja.post("/api/auth/login", {
    data: { email: yo.email, password: yo.password },
  });
  expect(antigua.status()).toBe(401);
  const reutilizado = await vieja.post("/api/acceso", {
    data: { token: direccion.split("#")[1], password: claveNueva() },
  });
  expect(reutilizado.status()).toBe(400);
});

caso("UAT-66", async ({ browser }) => {
  const sin = await anonimo();
  const desconocida = `n${azar()}@ejemplo.invalid`;
  const casos = [
    ["un correo que no es de nadie", desconocida],
    ["una persona desactivada", gente.desactivada.email],
    ["una persona administradora general", admin().email],
  ] as const;
  const enlacesAntes = [gente.desactivada.id, admin().id].map(enlacesDe);

  // En pantalla: el mismo mensaje, palabra por palabra.
  for (const [nombre, correo] of casos) {
    const { pagina, contexto } = await paginaNueva(browser);
    const r = await pedirPorLaPagina(pagina, correo);
    expect(r.status(), nombre).toBe(202);
    await expect(mensaje(pagina), nombre).toHaveText(MENSAJE_PEDIDO);
    if (correo === admin().email) await captura(pagina, "UAT-66-administradora");
    await contexto.close();
  }
  // En la API: el mismo estado y el mismo cuerpo que para una persona activa.
  const activa = await pedirPorLaApi(gente.comparada.email, sin);
  for (const [nombre, correo] of casos) {
    expect(await pedirPorLaApi(correo, sin), nombre).toEqual(activa);
  }
  // La persona activa sí recibe su correo; así lo que falta en las demás no es que el trabajo no haya corrido.
  await esperarCorreos(gente.comparada.email, 1);
  await new Promise((r) => setTimeout(r, 500));
  expect(correosDe(desconocida)).toBe(0);
  expect(correosDe(gente.desactivada.email)).toBe(0);
  expect(correosDe(admin().email)).toBe(0);
  expect([gente.desactivada.id, admin().id].map(enlacesDe)).toEqual(enlacesAntes);
  expect(envios(gente.desactivada.id) + envios(admin().id)).toBe(0);
  // La desactivada sigue sin poder entrar.
  const entra = await sin.post("/api/auth/login", {
    data: { email: gente.desactivada.email, password: gente.desactivada.password },
  });
  expect(entra.status()).toBe(401);
});

caso("UAT-67", async ({ browser }) => {
  const yo = gente.enviada;
  const quien = await sesionAdmin();
  const { pagina, contexto } = await paginaConSesion(browser, admin(), "/admin/personas");
  await pagina.setViewportSize({ width: 1280, height: 900 });
  const d = await abrirDialogoDelEnlace(pagina, yo.nombre);
  await expect(d.getByRole("button", { name: "Crear enlace" })).toBeVisible();
  await captura(pagina, "UAT-67-antes-1280");

  await d.getByRole("button", { name: "Enviar enlace por correo" }).click();
  await expect(d.getByText("Enlace enviado por correo")).toBeVisible();
  // No se muestra: ni campo con la dirección ni su token en la página.
  await expect(d.getByLabel("Dirección del enlace")).toHaveCount(0);
  await expect(d.getByRole("textbox")).toHaveCount(0);
  expect(await pagina.content()).not.toContain("/acceso#");
  await captura(pagina, "UAT-67-enviado-1280");

  await esperarCorreos(yo.email, 1);
  const c = ultimoCorreo(yo.email);
  expect(c).toMatchObject({ aplicacion: "Lanzadera", destinatarios: yo.email, cuerpohtml: 0 });
  expect(correosDe(admin().email)).toBe(0);
  expect(
    sql(
      `SELECT count(*) FROM lanzadera.auditoria_administracion WHERE accion = 'enlace_creado' AND sujeto_id = ${yo.id} AND actor_id = ${admin().id} AND detalle->>'medio' = 'correo'`,
    ),
  ).toBe("1");
  // El enlace del correo sirve.
  const sin = await anonimo();
  const nueva = claveNueva();
  const uso = await sin.post("/api/acceso", {
    data: { token: direccionDe(c).split("#")[1], password: nueva },
  });
  expect(uso.status()).toBe(204);
  await sesion(yo.email, nueva);

  // A una persona administradora general no se le envía: no se le ofrece y el servicio lo rechaza.
  await d.getByRole("button", { name: "Cerrar" }).last().click();
  const propia = await abrirDialogoDelEnlace(pagina, "Persona Prueba01");
  await expect(propia.getByRole("button", { name: "Crear enlace" })).toBeVisible();
  await expect(propia.getByRole("button", { name: "Enviar enlace por correo" })).toHaveCount(0);
  const r = await quien.post(`/api/admin/personas/${admin().id}/enlace-correo`);
  expect(r.status()).toBe(403);
  expect(correosDe(admin().email)).toBe(0);
  await contexto.close();
  await quien.dispose();
});

caso("UAT-68", async ({ browser }) => {
  const yo = gente.estrecha;
  // «He olvidado mi contraseña» a 390 px.
  const { pagina, contexto } = await paginaNueva(browser);
  await pagina.setViewportSize({ width: 390, height: 844 });
  await expect(botonOlvido(pagina)).toBeVisible();
  expect(await sobra(pagina)).toBe(0);
  await captura(pagina, "UAT-68-acceso");
  await botonOlvido(pagina).click();
  await expect(pagina.getByLabel("Correo electrónico")).toBeVisible();
  expect(await sobra(pagina)).toBe(0);
  await captura(pagina, "UAT-68-formulario");
  // Intro envía, y el mensaje cabe, con el foco en él.
  const r = await pedirPorLaPagina(pagina, yo.email, true, false);
  expect(r.status()).toBe(202);
  await expect(mensaje(pagina)).toBeFocused();
  expect(await sobra(pagina)).toBe(0);
  await captura(pagina, "UAT-68-enviado");
  await contexto.close();

  // El diálogo del enlace, con el botón de enviar.
  const { pagina: ficha, contexto: c2 } = await paginaConSesion(
    browser,
    admin(),
    "/admin/personas",
  );
  await ficha.setViewportSize({ width: 390, height: 844 });
  const d = await abrirDialogoDelEnlace(ficha, yo.nombre);
  await expect(d.getByRole("button", { name: "Enviar enlace por correo" })).toBeVisible();
  expect(await sobra(ficha)).toBe(0);
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await captura(ficha, "UAT-68-dialogo");
  await c2.close();
});

caso("UAT-69", async ({ browser }) => {
  const arranque = JSON.parse(process.env.UAT_ARRANQUE ?? "{}") as {
    raiz: string;
    baseDeDatos: string;
    secreto: string;
  };
  const libre = createServer();
  await new Promise<void>((r) => libre.listen(0, "127.0.0.1", r));
  const puerto = (libre.address() as AddressInfo).port;
  await new Promise((r) => libre.close(r));
  const url = `http://127.0.0.1:${puerto}`;
  const yo = gente.apagada;
  let proceso: ChildProcess | undefined;
  try {
    // La misma base y las mismas cuentas, pero sin ENLACE_POR_CORREO.
    proceso = spawn(process.execPath, ["dist/server/index.js"], {
      cwd: arranque.raiz,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        PORT: String(puerto),
        DATABASE_URL: arranque.baseDeDatos,
        SESSION_SECRET: arranque.secreto,
        ENTORNO_PRUEBAS: "1",
        CORREO_DESTINATARIOS: "reales",
        CORREO_COPIA_OCULTA: "copia@ejemplo.invalid",
      },
      stdio: "ignore",
    });
    await expect
      .poll(
        async () => {
          try {
            return (await fetch(`${url}/api/healthz`)).ok;
          } catch {
            return false;
          }
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    const contexto = await browser.newContext({ baseURL: url });
    const pagina = await contexto.newPage();
    const opciones = pagina.waitForResponse((r) => r.url().endsWith("/api/auth/opciones"));
    await pagina.goto("/");
    await opciones;
    await expect(pagina.getByRole("button", { name: "Entrar" })).toBeVisible();
    await expect(botonOlvido(pagina)).toHaveCount(0);
    await captura(pagina, "UAT-69-acceso");

    const sin = await request.newContext({ baseURL: url });
    expect(await (await sin.get("/api/auth/opciones")).json()).toEqual({ enlacePorCorreo: false });
    expect((await sin.post("/api/auth/olvido", { data: { email: yo.email } })).status()).toBe(404);
    // La administradora: ni el botón ni el servicio; el enlace en pantalla sigue ahí.
    const quien = await request.newContext({ baseURL: url });
    const entra = await quien.post("/api/auth/login", {
      data: { email: admin().email, password: admin().password },
    });
    expect(entra.status()).toBe(204);
    expect((await quien.post(`/api/admin/personas/${yo.id}/enlace-correo`)).status()).toBe(404);

    const { pagina: ficha, contexto: c2 } = await (async () => {
      const c = await browser.newContext({ baseURL: url });
      expect(
        (
          await c.request.post("/api/auth/login", {
            data: { email: admin().email, password: admin().password },
            headers: { "sec-fetch-site": "same-origin" },
          })
        ).status(),
      ).toBe(204);
      const p = await c.newPage();
      await p.goto("/admin/personas");
      return { pagina: p, contexto: c };
    })();
    const d = await abrirDialogoDelEnlace(ficha, yo.nombre);
    await expect(d.getByRole("button", { name: "Crear enlace" })).toBeVisible();
    await expect(d.getByRole("button", { name: "Enviar enlace por correo" })).toHaveCount(0);
    await captura(ficha, "UAT-69-dialogo");
    await d.getByRole("button", { name: "Crear enlace" }).click();
    await expect(d.getByText("Solo se muestra esta vez")).toBeVisible();

    await new Promise((r) => setTimeout(r, 500));
    expect(correosDe(yo.email)).toBe(0);
    expect(envios(yo.id)).toBe(0);
    await c2.close();
    await contexto.close();
  } finally {
    proceso?.kill();
  }
});

caso("UAT-70", async () => {
  const yo = gente.limite;
  const sin = await anonimo();
  const respuestas = [];
  for (let i = 0; i < 4; i++) respuestas.push(await pedirPorLaApi(yo.email, sin));
  expect(new Set(respuestas.map((r) => JSON.stringify(r))).size).toBe(1);
  expect(respuestas[0]?.estado).toBe(202);
  await esperarCorreos(yo.email, 3);
  await new Promise((r) => setTimeout(r, 1000));
  expect(correosDe(yo.email)).toBe(3);
  expect(envios(yo.id)).toBe(3);
  // La auditoría de los tres lleva el medio y nada personal.
  const detalles = sql(
    `SELECT string_agg(detalle::text || '|' || coalesce(actor_id::text, 'sin actor'), ';' ORDER BY id) FROM lanzadera.auditoria_administracion WHERE accion = 'enlace_creado' AND sujeto_id = ${yo.id} AND detalle->>'medio' = 'correo'`,
  );
  expect(detalles.split(";")).toHaveLength(3);
  for (const d of detalles.split(";")) expect(d).toMatch(/^\{.*"medio": "correo".*\}\|sin actor$/);
  expect(detalles).not.toContain(yo.email);
  expect(detalles).not.toContain("acceso#");
});
