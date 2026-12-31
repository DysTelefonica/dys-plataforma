import { expect, type Page, test } from "@playwright/test";
import {
  admin,
  azar,
  cabecera,
  captura,
  caso,
  menu,
  obligatorios,
  type Persona,
  paginaConSesion,
  sesion,
  sql,
} from "./comun.js";

/*
 * Los tokens personales. El servidor de estas pruebas arranca con `TOKENS_PERSONAS` = la administradora y la persona
 * que administra una aplicación (`UAT_APLICACION`); la persona de `UAT_PERSONA` no está en la lista. Como solo el
 * tablero está disponible, los casos que enseñan el diseño entero (todos los niveles, el aviso rojo) interceptan la
 * respuesta del catálogo; lo que decide el servidor lo prueban las pruebas del servidor. El fichero va el último:
 * registra tokens y ningún caso anterior debe contarlos.
 */
const quien = (cual: "APLICACION" | "PERSONA"): Persona =>
  JSON.parse(process.env[`UAT_${cual}`] ?? "{}");
const CLAVE_ERRONEA = `no-es-${azar()}`;
const SIN_ACTIVAR = "Los tokens no están activados para su cuenta.";
const SUPLANTANDO = "Los tokens no se gestionan mientras se ve la Lanzadera como otra persona.";
const MOTIVO = "Comprobar que no se ven tokens ajenos";

const sobra = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const titulo = (p: Page, nombre: string) => p.getByRole("heading", { level: 1, name: nombre });
const nivel = (p: Page, aplicacion: string, etiqueta: string) =>
  p
    .getByRole("group", { name: `Nivel de ${aplicacion}` })
    .getByRole("radio", { name: etiqueta, exact: true });
const parte = (p: Page, aplicacion: string, nombre: string, etiqueta: string) =>
  p
    .getByRole("group", { name: `${aplicacion}: ${nombre}` })
    .getByRole("radio", { name: etiqueta, exact: true });
const resumen = (p: Page) => p.getByRole("complementary", { name: "Resumen" });
const valorDelToken = (p: Page) => p.locator("[data-valor-token]");
const confirmacion = (p: Page) => p.getByRole("dialog", { name: "Confirme que es usted" });

/** Crea un token por la API, como la persona, y devuelve lo que contesta el servidor (con su valor). */
async function crearPorApi(
  quienEs: Persona,
  nombre: string,
  dias = 90,
  ambitos = ["tablero.tareas:leer"],
) {
  const cliente = await sesion(quienEs.email, quienEs.password);
  const r = await cliente.post("/api/tokens", {
    data: { nombre, dias, ambitos, contrasena: quienEs.password },
  });
  expect(r.status(), "crear el token").toBe(201);
  const token = await r.json();
  await cliente.dispose();
  return token as { id: number; valor: string; nombre: string };
}

type RespuestaToken = {
  status: number;
  codigo?: string;
  mensaje?: string;
  confirmacionId?: number;
};

/** Una petición a la API con un token personal, como la CLI: sin Origin, sin Sec-Fetch-Site y sin cookies. */
async function conToken(
  valor: string,
  metodo: "GET" | "POST",
  ruta: string,
  cuerpo?: unknown,
): Promise<RespuestaToken> {
  const r = await fetch(`${process.env.UAT_URL ?? ""}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${valor}`,
      ...(cuerpo === undefined ? {} : { "content-type": "application/json" }),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { status: r.status, ...((await r.json()) as Omit<RespuestaToken, "status">) };
}

test.beforeAll(async () => {
  // La persona de los casos tiene acceso a una aplicación, así que el tablero se le ofrece.
  const yo = await sesion(quien("APLICACION").email, quien("APLICACION").password);
  const r = await yo.get("/api/tokens/catalogo");
  expect(r.status(), "los tokens están activados para esta persona").toBe(200);
  expect(((await r.json()).aplicaciones as { clave: string }[]).map((a) => a.clave)).toContain(
    "tablero",
  );
  await yo.dispose();
});

caso("UAT-80", async ({ browser }) => {
  const persona = quien("APLICACION");
  const nombre = `Asistente ${azar()}`;
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/");
  await contexto.grantPermissions(["clipboard-read", "clipboard-write"]);
  await pagina.setViewportSize({ width: 1280, height: 900 });

  await menu(pagina)
    .getByRole("list", { name: "Mi cuenta" })
    .getByRole("link", { name: "Tokens" })
    .click();
  await expect(titulo(pagina, "Tokens")).toBeVisible();
  await expect(
    pagina.getByText("Un token permite que su asistente use las aplicaciones"),
  ).toBeVisible();
  await captura(pagina, "UAT-80-lista-1280", [pagina.locator(".tk-mono")]);

  await pagina.getByRole("button", { name: "Crear token" }).click();
  await expect(titulo(pagina, "Crear token")).toBeFocused();
  await pagina.getByLabel("Caduca").selectOption("90");
  await pagina.getByLabel("Nombre").fill(nombre);
  await nivel(pagina, "Tablero de mejoras", "Leer").check();
  await captura(pagina, "UAT-80-crear-1280");

  await resumen(pagina).getByRole("button", { name: "Crear token" }).click();
  await confirmacion(pagina).getByLabel("Contraseña").fill(persona.password);
  await confirmacion(pagina).getByRole("button", { name: "Crear token" }).click();
  await expect(titulo(pagina, "Token creado")).toBeFocused();
  const valor = (await valorDelToken(pagina).textContent()) ?? "";
  expect(valor).toMatch(/^dys_[A-Za-z0-9_-]{43}$/);
  await expect(pagina.getByText("Por seguridad no se volverá a enseñar")).toBeVisible();
  await expect(
    pagina.getByText("Guárdelo en un lugar seguro. Lo necesitará para conectar su asistente."),
  ).toBeVisible();
  // Lo que no se promete: ni un aviso por correo ni una orden de línea.
  await expect(pagina.getByText(/avisaremos|dys entrar/)).toHaveCount(0);
  await captura(pagina, "UAT-80-creado-1280", [valorDelToken(pagina)]);

  await pagina.getByRole("button", { name: "Copiar" }).click();
  await expect(pagina.getByText("Copiado.")).toBeVisible();
  expect(await pagina.evaluate(() => navigator.clipboard.readText())).toBe(valor);

  await pagina.getByRole("button", { name: "Ir a mis tokens" }).click();
  await expect(titulo(pagina, "Tokens")).toBeFocused();
  const fila = pagina.getByRole("row", { name: new RegExp(nombre) });
  await expect(fila).toBeVisible();
  await expect(fila).toContainText(`dys_${valor.slice(4, 8)}…`);
  await expect(fila).toContainText("Nunca");
  await expect(fila).toContainText("Tablero de mejoras: leer");

  // Ni en la página, ni al recargar, ni en lo que el navegador guarda, ni en lo que el servidor contesta después.
  const resto = valor.slice(8);
  await expect(pagina.locator("body")).not.toContainText(resto);
  await pagina.reload();
  await expect(titulo(pagina, "Tokens")).toBeVisible();
  await expect(pagina.getByRole("row", { name: new RegExp(nombre) })).toBeVisible();
  await expect(pagina.locator("body")).not.toContainText(resto);
  const guardado = await pagina.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(guardado).not.toContain(resto);
  const lista = await contexto.request.get("/api/tokens");
  expect(await lista.text()).not.toContain(resto);
  expect(lista.headers()["cache-control"]).toBe("no-store");
  await contexto.close();
});

caso("UAT-81", async ({ browser }) => {
  const persona = quien("APLICACION");
  const nombre = `Con clave mala ${azar()}`;
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/tokens");
  await pagina.getByRole("button", { name: "Crear token" }).click();
  await pagina.getByLabel("Nombre").fill(nombre);
  await nivel(pagina, "Tablero de mejoras", "Leer").check();
  await resumen(pagina).getByRole("button", { name: "Crear token" }).click();

  const dialogo = confirmacion(pagina);
  await expect(dialogo.getByLabel("Contraseña")).toBeFocused();
  await dialogo.getByLabel("Contraseña").fill(CLAVE_ERRONEA);
  await dialogo.getByLabel("Contraseña").press("Enter");
  await expect(dialogo.getByRole("alert")).toHaveText("La contraseña no es correcta.");
  await expect(dialogo.getByLabel("Contraseña")).toHaveAttribute("aria-invalid", "true");
  await expect(dialogo.getByLabel("Contraseña")).toBeFocused();
  await expect(titulo(pagina, "Token creado")).toHaveCount(0);
  // Sigue con sesión y no se ha creado nada.
  expect((await contexto.request.get("/api/me")).status()).toBe(200);
  const antes = (await (await contexto.request.get("/api/tokens")).json()).tokens as {
    nombre: string;
  }[];
  expect(antes.map((t) => t.nombre)).not.toContain(nombre);

  await dialogo.getByLabel("Contraseña").fill(persona.password);
  await dialogo.getByRole("button", { name: "Crear token" }).click();
  await expect(titulo(pagina, "Token creado")).toBeVisible();
  await contexto.close();
});

caso("UAT-82", async ({ browser }) => {
  const persona = quien("APLICACION");
  const nombre = `Por partes ${azar()}`;
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/tokens");
  await pagina.getByRole("button", { name: "Crear token" }).click();

  // Expedientes solo se ofrece en solo lectura: «Sin acceso» y «Leer», sin «Leer y cambiar».
  const expedientes = pagina.getByRole("group", { name: "Nivel de Expedientes" });
  await expect(expedientes.getByRole("radio")).toHaveCount(2);
  await expect(expedientes.getByRole("radio", { name: "Leer", exact: true })).toBeEnabled();
  await expect(expedientes.getByRole("radio", { name: "Leer y cambiar", exact: true })).toHaveCount(
    0,
  );
  await expect(
    pagina.getByText("Crear otros tokens, cambiar contraseñas ni actuar como otra persona."),
  ).toBeVisible();
  await expect(pagina.getByText(/aprobar tareas/)).toHaveCount(0);

  const personalizado = pagina
    .locator(".tk-app", { hasText: "Tablero de mejoras" })
    .getByText("Personalizado");
  await pagina.getByText("Elegir por partes (5)").click();

  // «Leer»: aprobar queda sin acceso, lo demás en leer, y no es «Personalizado».
  await nivel(pagina, "Tablero de mejoras", "Leer").check();
  await expect(personalizado).toHaveCount(0);
  await expect(resumen(pagina)).toContainText("Tablero de mejoras: leer");
  await expect(
    parte(pagina, "Tablero de mejoras", "Aprobar y rechazar", "Sin acceso"),
  ).toBeChecked();
  await expect(parte(pagina, "Tablero de mejoras", "Tareas", "Leer")).toBeChecked();
  await expect(parte(pagina, "Tablero de mejoras", "Informes", "Leer")).toBeChecked();
  // Cada parte ofrece solo sus niveles.
  await expect(
    pagina
      .getByRole("group", { name: "Tablero de mejoras: Aprobar y rechazar" })
      .getByRole("radio"),
  ).toHaveCount(2);
  await expect(
    pagina.getByRole("group", { name: "Tablero de mejoras: Informes" }).getByRole("radio"),
  ).toHaveCount(2);
  await expect(
    pagina.getByRole("group", { name: "Tablero de mejoras: Tareas" }).getByRole("radio"),
  ).toHaveCount(3);

  // «Leer y cambiar»: incluye aprobar y rechazar, y lo dice; informes se queda en leer.
  await nivel(pagina, "Tablero de mejoras", "Leer y cambiar").check();
  await expect(personalizado).toHaveCount(0);
  await expect(resumen(pagina)).toContainText("leer y cambiar, incluido aprobar y rechazar");
  await expect(parte(pagina, "Tablero de mejoras", "Aprobar y rechazar", "Cambiar")).toBeChecked();
  await expect(parte(pagina, "Tablero de mejoras", "Informes", "Leer")).toBeChecked();

  // Una parte suelta: «Personalizado», y el resumen enumera las partes.
  await parte(pagina, "Tablero de mejoras", "Tareas", "Leer").check();
  await expect(personalizado).toBeVisible();
  await expect(nivel(pagina, "Tablero de mejoras", "Leer")).not.toBeChecked();
  await expect(nivel(pagina, "Tablero de mejoras", "Leer y cambiar")).not.toBeChecked();
  await expect(resumen(pagina)).toContainText("tareas (leer)");
  await expect(resumen(pagina)).toContainText("aprobar y rechazar");
  await expect(resumen(pagina)).not.toContainText("incluido");
  await captura(pagina, "UAT-82-personalizado");

  await pagina.getByLabel("Nombre").fill(nombre);
  await resumen(pagina).getByRole("button", { name: "Crear token" }).click();
  await confirmacion(pagina).getByLabel("Contraseña").fill(persona.password);
  await confirmacion(pagina).getByRole("button", { name: "Crear token" }).click();
  await expect(titulo(pagina, "Token creado")).toBeVisible();

  // El token guarda exactamente esas partes, ni una más.
  const { tokens } = await (await contexto.request.get("/api/tokens")).json();
  expect(tokens.find((t: { nombre: string }) => t.nombre === nombre)?.ambitos).toEqual([
    "tablero.tareas:leer",
    "tablero.vinculos:cambiar",
    "tablero.aprobar:cambiar",
    "tablero.catalogo:cambiar",
    "tablero.informes:leer",
  ]);
  await contexto.close();
});

caso("UAT-83", async ({ browser }) => {
  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/");
  // Antes de simular nada: No Conformidades todavía no está disponible.
  await pagina.goto("/tokens");
  await pagina.getByRole("button", { name: "Crear token" }).click();
  await expect(nivel(pagina, "No Conformidades", "Leer")).toBeDisabled();
  await expect(pagina.getByText("Todavía no").first()).toBeVisible();

  // Con todo disponible, como cuando lo esté: el servidor ya lo rechaza hoy (lo prueban sus pruebas).
  await pagina.route("**/api/tokens/catalogo", async (ruta) => {
    const real = await ruta.fetch();
    const json = await real.json();
    for (const a of json.aplicaciones) {
      a.disponible = true;
      for (const p of a.partes) p.disponible = true;
    }
    await ruta.fulfill({ response: real, json });
  });
  await pagina.goto("/tokens");
  await pagina.getByRole("button", { name: "Crear token" }).click();
  const aviso = pagina.getByText("Token muy potente");

  await nivel(pagina, "Personas", "Leer").check();
  await expect(aviso).toHaveCount(0);
  await nivel(pagina, "Personas", "Leer y cambiar").check();
  await expect(aviso).toBeVisible();
  await expect(resumen(pagina)).toContainText(
    "podrá cambiar personas o permisos en toda la plataforma",
  );
  await captura(pagina, "UAT-83-aviso-rojo");
  await nivel(pagina, "Personas", "Sin acceso").check();
  await expect(aviso).toHaveCount(0);
  await nivel(pagina, "Permisos", "Leer y cambiar").check();
  await expect(aviso).toBeVisible();
  await nivel(pagina, "Permisos", "Sin acceso").check();
  await nivel(pagina, "Tablero de mejoras", "Leer y cambiar").check();
  await nivel(pagina, "Expedientes", "Leer").check();
  await nivel(pagina, "No Conformidades", "Leer y cambiar").check();
  await expect(aviso).toHaveCount(0);

  await pagina.getByRole("button", { name: "Leer todo" }).click();
  for (const app of [
    "Tablero de mejoras",
    "Expedientes",
    "No Conformidades",
    "Personas",
    "Permisos",
  ]) {
    await expect(nivel(pagina, app, "Leer")).toBeChecked();
  }
  await expect(aviso).toHaveCount(0);
  await pagina.getByRole("button", { name: "Quitar todo" }).click();
  await expect(nivel(pagina, "Personas", "Sin acceso")).toBeChecked();
  await expect(resumen(pagina)).toContainText("Nada todavía");
  await contexto.close();
});

caso("UAT-84", async ({ browser }) => {
  const persona = quien("APLICACION");
  const nombre = `Para retirar ${azar()}`;
  const { id } = await crearPorApi(persona, nombre);
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/tokens");
  const fila = pagina.getByRole("row", { name: new RegExp(nombre) });
  const retirar = fila.getByRole("button", { name: new RegExp(`Retirar.*${nombre}`) });

  await retirar.click();
  const seguro = fila.getByRole("button", { name: /¿Seguro\? Retirar ya/ });
  await expect(seguro).toBeVisible();
  // Salir del botón lo deja como estaba, y el token sigue.
  await titulo(pagina, "Tokens").click();
  await expect(fila.getByRole("button", { name: /¿Seguro\?/ })).toHaveCount(0);
  await expect(fila).toBeVisible();

  // Un doble clic solo pregunta: el token sigue vivo.
  let retiradas = 0;
  pagina.on("request", (r) => {
    if (r.url().endsWith(`/api/tokens/${id}/retirar`)) retiradas += 1;
  });
  await retirar.dblclick();
  await expect(seguro).toBeVisible();
  // El margen para que una retirada indebida hubiera salido.
  await pagina.waitForTimeout(1_000);
  await expect(fila).toBeVisible();
  expect(retiradas).toBe(0);
  expect(
    sql(
      `SELECT count(*) FROM lanzadera.tokens_personales WHERE id = ${id} AND retirado_en IS NULL`,
    ),
  ).toBe("1");

  await seguro.click();
  await expect(fila).toHaveCount(0);
  await expect(pagina.getByText(`«${nombre}» retirado. Ha dejado de funcionar.`)).toBeVisible();
  await expect(titulo(pagina, "Tokens")).toBeFocused();

  const lista = (await (await contexto.request.get("/api/tokens")).json()).tokens as {
    id: number;
  }[];
  expect(lista.map((t) => t.id)).not.toContain(id);
  // Repetirlo no es un error, y la fila queda: retirada, no borrada.
  const otra = await contexto.request.post(`/api/tokens/${id}/retirar`, {
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(otra.status()).toBe(204);
  expect(
    sql(
      `SELECT count(*) FILTER (WHERE retirado_en IS NOT NULL) || '/' || count(*) FROM lanzadera.tokens_personales WHERE id = ${id}`,
    ),
  ).toBe("1/1");
  await contexto.close();
});

caso("UAT-85", async ({ browser }) => {
  const persona = quien("APLICACION");
  const nombre = `De otra persona ${azar()}`;
  const { valor } = await crearPorApi(persona, nombre);
  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/tokens");
  await expect(pagina.getByRole("row", { name: new RegExp(nombre) })).toHaveCount(0);

  await pagina.getByRole("radio", { name: "De todas las personas" }).check();
  const fila = pagina.getByRole("row", { name: new RegExp(nombre) });
  await expect(fila).toBeVisible();
  await expect(fila).toContainText(persona.nombre);
  await expect(fila).toContainText(`dys_${valor.slice(4, 8)}…`);
  await expect(pagina.locator("body")).not.toContainText(valor.slice(8));
  await captura(pagina, "UAT-85-todas", [pagina.locator(".tk-mono")]);

  const r = await contexto.request.get("/api/admin/tokens");
  expect(r.status()).toBe(200);
  const texto = await r.text();
  expect(texto).toContain(nombre);
  expect(texto).not.toContain(valor.slice(8));
  expect(texto).not.toMatch(/"valor"|huella/);
  await contexto.close();

  // Quien no administra no tiene la opción ni puede pedir la lista.
  const suya = await paginaConSesion(browser, persona, "/tokens");
  await expect(titulo(suya.pagina, "Tokens")).toBeVisible();
  await expect(suya.pagina.getByRole("radio", { name: "De todas las personas" })).toHaveCount(0);
  expect((await suya.contexto.request.get("/api/admin/tokens")).status()).toBe(403);
  await suya.contexto.close();
});

caso("UAT-86", async ({ browser }) => {
  const persona = quien("PERSONA");
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/");
  await expect(menu(pagina).getByText("Mi perfil")).toBeVisible();
  await expect(menu(pagina).getByRole("link", { name: "Tokens" })).toHaveCount(0);
  await pagina.goto("/tokens");
  await expect(pagina.getByText(SIN_ACTIVAR)).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Crear token" })).toHaveCount(0);

  for (const [metodo, ruta] of [
    ["get", "/api/tokens"],
    ["get", "/api/tokens/catalogo"],
    ["get", "/api/admin/tokens"],
    ["post", "/api/tokens"],
    ["post", "/api/tokens/1/retirar"],
  ] as const) {
    const r = await contexto.request[metodo](ruta, {
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(r.status(), `${metodo.toUpperCase()} ${ruta}`).toBe(403);
    // Lo rechaza la lista de personas, no la regla de origen.
    expect(await r.json(), `${metodo.toUpperCase()} ${ruta}`).toMatchObject({
      error: "No tiene acceso a los tokens.",
    });
  }
  await contexto.close();
});

caso("UAT-87", async ({ browser }) => {
  const persona = quien("APLICACION");
  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/");
  await expect(menu(pagina).getByRole("link", { name: "Tokens" })).toBeVisible();

  const inicio = await contexto.request.post("/api/suplantacion", {
    headers: { "sec-fetch-site": "same-origin" },
    data: { sujetoId: persona.id, motivo: MOTIVO, minutos: 15 },
  });
  expect(inicio.status()).toBe(201);
  await pagina.goto("/");
  await expect(menu(pagina).getByText("Mi perfil")).toBeVisible();
  await expect(menu(pagina).getByRole("link", { name: "Tokens" })).toHaveCount(0);
  await pagina.goto("/tokens");
  await expect(pagina.getByText(SUPLANTANDO)).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Crear token" })).toHaveCount(0);
  for (const ruta of ["/api/tokens", "/api/tokens/catalogo", "/api/admin/tokens"]) {
    expect((await contexto.request.get(ruta)).status(), ruta).toBe(403);
  }
  expect((await (await contexto.request.get("/api/me")).json()).tokens).toBe(false);

  const salida = await contexto.request.post("/api/suplantacion/salir", {
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(salida.status()).toBe(200);
  await pagina.goto("/");
  await expect(menu(pagina).getByRole("link", { name: "Tokens" })).toBeVisible();
  expect((await contexto.request.get("/api/tokens")).status()).toBe(200);
  await contexto.close();
});

caso("UAT-88", async ({ browser }) => {
  const persona = quien("APLICACION");
  // Uno que caduca pronto, para ver el aviso de los días que quedan.
  const { id } = await crearPorApi(persona, `Caduca pronto ${azar()}`, 30);
  expect(id).toBeGreaterThan(0);
  const { contexto, pagina } = await paginaConSesion(browser, persona, "/tokens");

  for (const [ancho, alto] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    await pagina.goto("/tokens");
    await expect(titulo(pagina, "Tokens")).toBeVisible();
    await expect(pagina.getByText("Quedan 30 días").first()).toBeVisible();
    expect(await sobra(pagina), `lista a ${ancho}`).toBeLessThanOrEqual(0);
    await captura(pagina, `UAT-88-lista-${ancho}`, [pagina.locator(".tk-mono")]);

    await pagina.getByRole("button", { name: "Crear token" }).click();
    await expect(titulo(pagina, "Crear token")).toBeFocused();
    await pagina.getByText("Elegir por partes (5)").click();
    await nivel(pagina, "Tablero de mejoras", "Leer y cambiar").check();
    await pagina.getByLabel("Nombre").fill(`A ${ancho} píxeles ${azar()}`);
    expect(await sobra(pagina), `crear a ${ancho}`).toBeLessThanOrEqual(0);
    await captura(pagina, `UAT-88-crear-${ancho}`);

    // Con el teclado: «Crear token» abre la confirmación y Intro la envía.
    await resumen(pagina).getByRole("button", { name: "Crear token" }).focus();
    await pagina.keyboard.press("Enter");
    await expect(confirmacion(pagina).getByLabel("Contraseña")).toBeFocused();
    await pagina.keyboard.type(persona.password);
    await pagina.keyboard.press("Enter");
    await expect(titulo(pagina, "Token creado")).toBeFocused();
    expect(await sobra(pagina), `creado a ${ancho}`).toBeLessThanOrEqual(0);
    await captura(pagina, `UAT-88-creado-${ancho}`, [valorDelToken(pagina)]);
  }
  await contexto.close();
});

caso("UAT-97", async ({ browser }) => {
  const personaAdmin = admin();
  const token = await crearPorApi(personaAdmin, `Alta por asistente ${azar()}`, 30, [
    "personas.registro:cambiar",
  ]);
  const correo = `n${azar()}@ejemplo.invalid`;
  const nombre = `Persona Asistente ${azar()}`;
  const alta = await conToken(token.valor, "POST", "/api/admin/personas", {
    correo,
    nombre,
    ...obligatorios(),
  });
  expect(alta.status, JSON.stringify(alta)).toBe(202);
  expect(alta.codigo).toBe("confirmacion_pendiente");
  expect(alta.mensaje).toBe("Esta operación requiere su confirmación en la Lanzadera.");
  expect(alta.confirmacionId).toBeGreaterThan(0);
  expect(JSON.stringify(alta)).not.toContain(token.valor.slice(8));

  const { contexto, pagina } = await paginaConSesion(browser, personaAdmin, "/");
  const lista = (await (await contexto.request.get("/api/personas")).json()) as {
    personas: { email: string }[];
  };
  expect(lista.personas.map((p) => p.email)).not.toContain(correo);

  const campana = cabecera(pagina).getByRole("button", { name: /1 pendiente de confirmar/ });
  await expect(campana).toBeVisible();
  await campana.click();
  const panel = pagina.getByRole("region", { name: "Notificaciones" });
  await expect(panel.getByRole("heading", { name: "Pendientes de confirmar" })).toBeVisible();
  const texto = `Registrar a «${nombre}» (${correo}) en la Lanzadera mediante su asistente «${token.nombre}».`;
  const fila = panel.getByRole("listitem").filter({ hasText: texto });
  await expect(fila).toBeVisible();
  await expect(panel).not.toContainText(token.valor.slice(8));
  const pendientes = await (await contexto.request.get("/api/confirmaciones")).text();
  expect(pendientes).toContain(texto);
  expect(pendientes).not.toContain(token.valor.slice(8));
  await captura(pagina, "UAT-97-campana-1280");

  await fila.getByRole("button", { name: "Confirmar" }).click();
  await expect(fila).toHaveCount(0);
  await expect(
    cabecera(pagina).getByRole("button", { name: /pendiente de confirmar/ }),
  ).toHaveCount(0);
  const tras = (await (await contexto.request.get("/api/personas")).json()) as {
    personas: { email: string }[];
  };
  expect(tras.personas.map((p) => p.email)).toContain(correo);

  // Una rechazada no se ejecuta.
  const correoNo = `n${azar()}@ejemplo.invalid`;
  const nombreNo = `Persona Rechazada ${azar()}`;
  const otra = await conToken(token.valor, "POST", "/api/admin/personas", {
    correo: correoNo,
    nombre: nombreNo,
    ...obligatorios(),
  });
  expect(otra.status).toBe(202);
  await pagina.reload();
  await expect(
    cabecera(pagina).getByRole("button", { name: /1 pendiente de confirmar/ }),
  ).toBeVisible();
  await cabecera(pagina)
    .getByRole("button", { name: /pendiente de confirmar/ })
    .click();
  const filaNo = panel.getByRole("listitem").filter({ hasText: `«${nombreNo}» (${correoNo})` });
  await filaNo.getByRole("button", { name: "Rechazar" }).click();
  await expect(filaNo).toHaveCount(0);
  const despues = (await (await contexto.request.get("/api/personas")).json()) as {
    personas: { email: string }[];
  };
  expect(despues.personas.map((p) => p.email)).not.toContain(correoNo);
  expect(
    sql(`SELECT estado FROM lanzadera.confirmaciones_pendientes WHERE id = ${otra.confirmacionId}`),
  ).toBe("rechazada");
  await contexto.close();
});

caso("UAT-98", async ({ browser }) => {
  const personaAdmin = admin();
  const token = await crearPorApi(personaAdmin, `Alta para aislar ${azar()}`, 30, [
    "personas.registro:cambiar",
  ]);
  const correo = `n${azar()}@ejemplo.invalid`;
  const nombre = `Persona Pendiente ${azar()}`;
  const alta = await conToken(token.valor, "POST", "/api/admin/personas", {
    correo,
    nombre,
    ...obligatorios(),
  });
  expect(alta.status, JSON.stringify(alta)).toBe(202);
  const confId = alta.confirmacionId ?? 0;

  const { contexto, pagina } = await paginaConSesion(browser, personaAdmin, "/");
  await pagina.setViewportSize({ width: 1280, height: 900 });
  const campana = cabecera(pagina).getByRole("button", { name: /1 pendiente de confirmar/ });
  await expect(campana).toBeVisible();
  await campana.click();
  const panel = pagina.getByRole("region", { name: "Notificaciones" });
  await expect(panel.getByText(`«${nombre}» (${correo})`)).toBeVisible();
  await captura(pagina, "UAT-98-campana-1280");
  await pagina.setViewportSize({ width: 390, height: 844 });
  expect(await sobra(pagina), "campana a 390").toBeLessThanOrEqual(0);
  await captura(pagina, "UAT-98-campana-390");
  await pagina.setViewportSize({ width: 1280, height: 900 });

  // Otra persona que no administra no ve confirmaciones ni puede pedirlas.
  const otra = await paginaConSesion(browser, quien("PERSONA"), "/");
  await expect(
    cabecera(otra.pagina).getByRole("button", { name: /pendiente de confirmar/ }),
  ).toHaveCount(0);
  const ajena = await otra.contexto.request.get("/api/confirmaciones");
  expect(ajena.status()).toBe(403);
  expect(await ajena.json()).toEqual({
    error: "Solo las personas administradoras pueden hacer esto.",
  });
  await otra.contexto.close();

  // Con «Ver como» la administradora tampoco las ve ni puede resolverlas.
  const inicio = await contexto.request.post("/api/suplantacion", {
    headers: { "sec-fetch-site": "same-origin" },
    data: { sujetoId: quien("APLICACION").id, motivo: MOTIVO, minutos: 15 },
  });
  expect(inicio.status()).toBe(201);
  await pagina.goto("/");
  await expect(
    cabecera(pagina).getByRole("button", { name: /pendiente de confirmar/ }),
  ).toHaveCount(0);
  const durante = await contexto.request.get("/api/confirmaciones");
  expect(durante.status()).toBe(403);
  expect(await durante.json()).toEqual({
    error: "Las confirmaciones no se pueden consultar ni resolver durante una suplantación.",
  });
  const confirma = await contexto.request.post(`/api/confirmaciones/${confId}/confirmar`, {
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(confirma.status()).toBe(403);

  const salida = await contexto.request.post("/api/suplantacion/salir", {
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(salida.status()).toBe(200);
  await pagina.goto("/");
  await expect(
    cabecera(pagina).getByRole("button", { name: /1 pendiente de confirmar/ }),
  ).toBeVisible();
  await contexto.close();
});
