import { type BrowserContext, expect, type Page } from "@playwright/test";
import {
  admin,
  cabecera,
  captura,
  caso,
  claveNueva,
  clienteDeApi,
  conAcceso,
  conOtraInstalacion,
  crearEnlace,
  iniciar,
  MENSAJE_DEBIL,
  menu,
  modificarFila,
  type Persona,
  paginaConSesion,
  paginaDeAcceso,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * La caducidad de la contraseña de la web. El plazo es de la instalación, y la de los demás casos no tiene: aquí se
 * arranca otra con él. El nombre del fichero lo deja después de los casos que cuentan las personas de la lista.
 */
const ETIQUETA = "Caducidad de la contraseña";
const CON = "contraseña de la Lanzadera web";

/** La contraseña de una persona, fijada hace esos días a las 12:00 de Madrid. */
const fijadaHace = (p: Persona, dias: number) =>
  sql(
    `UPDATE lanzadera.usuarios SET contrasena_desde = ((now() AT TIME ZONE 'Europe/Madrid')::date - ${dias} + time '12:00') AT TIME ZONE 'Europe/Madrid' WHERE id = ${p.id}`,
  );
const PLAZO = { CONTRASENA_CADUCA_DIAS: "90" };

caso("UAT-109", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba109");
  const valor = (pagina: Page) =>
    pagina.locator("dt", { hasText: ETIQUETA }).locator("xpath=following-sibling::dd[1]");
  const abrirFicha = async (pagina: Page) => {
    await pagina.goto("/admin/personas");
    await pagina.getByRole("button", { name: `Ficha de ${p.nombre}`, exact: true }).click();
    await expect(pagina.getByRole("dialog").getByText("Fecha de bloqueo")).toBeVisible();
  };
  const abrirPerfil = async (pagina: Page) => {
    await pagina.goto("/perfil");
    await expect(pagina.getByText("Fecha de bloqueo")).toBeVisible();
  };

  await conOtraInstalacion(PLAZO, async (url) => {
    const { pagina: ficha } = await paginaConSesion(browser, admin(), "/admin/personas", url);
    // Abierta antes de caducar: sigue valiendo después.
    const { pagina: perfil } = await paginaConSesion(browser, p, "/perfil", url);
    for (const [estado, hace, suya, ajena] of [
      [
        "con-plazo",
        60,
        `Faltan 30 días para que caduque su ${CON}.`,
        `Faltan 30 días para que caduque la ${CON} de esta persona.`,
      ],
      ["ultimo-dia", 90, `Su ${CON} caduca hoy.`, `La ${CON} de esta persona caduca hoy.`],
      [
        "vencida",
        91,
        `Su ${CON} caducó hace 1 día.`,
        `La ${CON} de esta persona caducó hace 1 día.`,
      ],
      ["exenta", 91, `Su ${CON} nunca caduca.`, `La ${CON} de esta persona nunca caduca.`],
    ] as const) {
      fijadaHace(p, hace);
      if (estado === "exenta") modificarFila(p.email, "passwordnuncacaduca = -1");
      for (const [ancho, alto] of [
        [1280, 900],
        [390, 844],
      ] as const) {
        for (const [donde, pagina, abrir, texto] of [
          ["ficha", ficha, abrirFicha, ajena],
          ["perfil", perfil, abrirPerfil, suya],
        ] as const) {
          await pagina.setViewportSize({ width: ancho, height: alto });
          await abrir(pagina);
          await expect(valor(pagina)).toHaveText(texto);
          await valor(pagina).scrollIntoViewIfNeeded();
          const sobra = await pagina.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll("dialog, main")].map(
              (e) => e.scrollWidth - e.clientWidth,
            ),
          );
          expect(Math.max(...sobra), `${donde} ${estado} ${ancho}`).toBe(0);
          await captura(pagina, `UAT-109-${estado}-${donde}-${ancho}`);
        }
      }
    }
  });

  // La misma persona, ya sin la exención y vencida, en la instalación de siempre, que no tiene plazo.
  modificarFila(p.email, "passwordnuncacaduca = 0");
  const { pagina: ficha } = await paginaConSesion(browser, admin(), "/admin/personas");
  const { pagina: perfil } = await paginaConSesion(browser, p, "/perfil");
  for (const ancho of [1280, 390]) {
    for (const [donde, pagina, abrir] of [
      ["ficha", ficha, abrirFicha],
      ["perfil", perfil, abrirPerfil],
    ] as const) {
      await pagina.setViewportSize({ width: ancho, height: 900 });
      await abrir(pagina);
      await expect(pagina.getByText(ETIQUETA)).toHaveCount(0);
      await captura(pagina, `UAT-109-sin-plazo-${donde}-${ancho}`);
    }
  }
  await quien.dispose();
});

const pideOtra = (p: Page) =>
  p.getByRole("heading", { level: 1, name: "Elija una contraseña nueva" });
const nuevaEn = (p: Page) => p.getByLabel("Contraseña nueva", { exact: true });
const repetidaEn = (p: Page) => p.getByLabel("Repita la contraseña nueva");
const claveEn = (p: Page) => p.getByLabel("Contraseña", { exact: true });
const guardar = (p: Page) => p.getByRole("button", { name: "Guardar y entrar" });
const volver = (p: Page) => p.getByRole("button", { name: "Volver a iniciar sesión" });
const rellenar = async (p: Page, nueva: string, repetida = nueva) => {
  await nuevaEn(p).fill(nueva);
  await repetidaEn(p).fill(repetida);
};
/** La pantalla tal como está, a los dos anchos y sin que nada se desborde. */
async function fotos(pagina: Page, nombre: string) {
  for (const [ancho, alto] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    const sobra = await pagina.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll("dialog, main, form")].map(
        (e) => e.scrollWidth - e.clientWidth,
      ),
    );
    expect(Math.max(...sobra), `${nombre} ${ancho}`).toBe(0);
    await captura(pagina, `${nombre}-${ancho}`);
  }
}
/** Escribe su contraseña caducada, que no cuenta como fallo, y espera a que se le pida otra. */
async function entrarCaducada(pagina: Page, p: Persona) {
  expect((await iniciar(pagina, p.email, p.password)).status()).toBe(401);
  await expect(pideOtra(pagina)).toBeVisible();
}
const nuevaPagina = async (contexto: BrowserContext, ruta = "/") => {
  const pagina = await contexto.newPage();
  await pagina.goto(ruta);
  return pagina;
};

caso("UAT-110", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba110");
  await conOtraInstalacion(PLAZO, async (baseURL) => {
    const contexto = await browser.newContext({ baseURL });
    const pagina = await nuevaPagina(contexto, "/?volver=/perfil");
    fijadaHace(p, 91);
    await entrarCaducada(pagina, p);
    await expect(
      pagina.getByText(
        "Su contraseña de la Lanzadera web ha caducado. Elija una nueva para continuar.",
      ),
    ).toBeVisible();
    const correo = pagina.getByLabel("Correo electrónico");
    await expect(correo).toHaveValue(p.email);
    await expect(correo).toHaveAttribute("readonly", "");
    await expect(correo).toHaveAttribute("autocomplete", "username");
    for (const campo of [nuevaEn(pagina), repetidaEn(pagina)])
      await expect(campo).toHaveAttribute("autocomplete", "new-password");
    await expect(nuevaEn(pagina)).toBeFocused();
    await fotos(pagina, "UAT-110-pide-otra");

    // Solo con el teclado.
    const nueva = claveNueva();
    await pagina.keyboard.type(nueva);
    await pagina.keyboard.press("Tab");
    await expect(repetidaEn(pagina)).toBeFocused();
    await pagina.keyboard.type(nueva);
    const guardado = () =>
      pagina.evaluate(() =>
        JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]),
      );
    for (const clave of [p.password, nueva]) expect(await guardado()).not.toContain(clave);
    await pagina.keyboard.press("Enter");
    await expect(pagina).toHaveURL(`${baseURL}/perfil`);
    await expect(pagina.getByText("Faltan 90 días")).toBeVisible();
    for (const clave of [p.password, nueva]) expect(await guardado()).not.toContain(clave);
    await fotos(pagina, "UAT-110-dentro");

    // La sesión caduca con la página abierta, y la contraseña también: lo mismo, sin salir de la página.
    fijadaHace(p, 91);
    await pagina.setViewportSize({ width: 1280, height: 900 });
    await contexto.clearCookies();
    await menu(pagina).getByRole("link", { name: "Inicio" }).click();
    const dialogo = pagina.getByRole("dialog", { name: "La sesión ha caducado" });
    await claveEn(pagina).fill(nueva);
    await dialogo.getByRole("button", { name: "Entrar" }).click();
    await expect(pideOtra(pagina)).toBeVisible();
    await expect(nuevaEn(pagina)).toBeFocused();
    await fotos(pagina, "UAT-110-sesion-caducada");
    const otra = claveNueva();
    await rellenar(pagina, otra);
    await guardar(pagina).click();
    await expect(dialogo).toHaveCount(0);

    // Exenta: entra con la que tenía, aunque sea antigua.
    fijadaHace(p, 91);
    modificarFila(p.email, "passwordnuncacaduca = -1");
    const exenta = await nuevaPagina(await browser.newContext({ baseURL }));
    expect((await iniciar(exenta, p.email, otra)).status()).toBe(204);
    await expect(menu(exenta).getByText("Inicio")).toBeVisible();
    await fotos(exenta, "UAT-110-exenta");
  });
  await quien.dispose();
});

caso("UAT-111", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba111");
  fijadaHace(p, 91);
  await conOtraInstalacion(PLAZO, async (baseURL) => {
    const contexto = await browser.newContext({ baseURL });
    const pagina = await nuevaPagina(contexto);
    const RUTA = "**/api/auth/contrasena-caducada";
    let envios = 0;
    pagina.on("request", (r) => {
      if (r.url().endsWith("/api/auth/contrasena-caducada")) envios += 1;
    });
    await entrarCaducada(pagina, p);
    const valida = claveNueva();

    const conError = async (campo: ReturnType<typeof nuevaEn>, mensaje: string) => {
      await guardar(pagina).click();
      await expect(campo).toHaveAccessibleDescription(mensaje);
      await expect(campo).toHaveAttribute("aria-invalid", "true");
      await expect(campo).toBeFocused();
      await expect(pagina.getByRole("alert").filter({ hasText: mensaje })).toBeVisible();
    };
    await conError(nuevaEn(pagina), "La contraseña debe tener entre 12 y 200 caracteres.");
    await fotos(pagina, "UAT-111-corta");
    await rellenar(pagina, valida, `${valida}x`);
    await conError(repetidaEn(pagina), "Las dos contraseñas no coinciden.");
    await rellenar(pagina, p.password);
    await conError(nuevaEn(pagina), "La contraseña nueva debe ser distinta de la actual.");
    expect(envios).toBe(0);
    await rellenar(pagina, "contrasena-clave-secreto");
    await conError(nuevaEn(pagina), MENSAJE_DEBIL);
    await fotos(pagina, "UAT-111-facil");
    expect(envios).toBe(1);

    // Lo que no cambia nada y deja seguir aquí.
    await rellenar(pagina, valida);
    await contexto.setOffline(true);
    await guardar(pagina).click();
    await expect(pagina.getByText("No hay conexión. La contraseña no ha cambiado.")).toBeVisible();
    await fotos(pagina, "UAT-111-sin-conexion");
    await contexto.setOffline(false);
    await pagina.waitForTimeout(2_000);
    expect(envios).toBe(1);
    for (const [caso, status, error] of [
      ["limite", 429, "Demasiados intentos. Inténtelo de nuevo más tarde."],
      ["error", 500, "Se ha producido un error interno. Identificador: prueba"],
    ] as const) {
      await pagina.route(RUTA, (r) => r.fulfill({ status, json: { error } }));
      await guardar(pagina).click();
      await expect(pagina.getByText(error)).toBeVisible();
      await expect(volver(pagina)).toBeEnabled();
      await fotos(pagina, `UAT-111-${caso}`);
      await pagina.unroute(RUTA);
    }

    // Lo que devuelve al inicio de sesión, con el motivo y sin la contraseña.
    const vuelve = async (caso: string, motivo: string) => {
      await guardar(pagina).click();
      await expect(paginaDeAcceso(pagina)).toBeVisible();
      await expect(pagina.getByRole("alert")).toHaveText(motivo);
      await expect(pagina.getByLabel("Correo electrónico")).toHaveValue(p.email);
      await expect(claveEn(pagina)).toHaveValue("");
      await expect(claveEn(pagina)).toBeFocused();
      await fotos(pagina, `UAT-111-${caso}`);
    };
    await pagina.route(RUTA, (r) => r.abort("connectionreset"));
    await vuelve(
      "sin-respuesta",
      "No sabemos si la contraseña ha cambiado. Pruebe a entrar con la nueva y, si no funciona, con la anterior.",
    );
    await pagina.unroute(RUTA);

    await entrarCaducada(pagina, p);
    await rellenar(pagina, valida);
    modificarFila(p.email, "passwordnuncacaduca = -1");
    await vuelve(
      "no-caducada",
      "Su contraseña de la Lanzadera web no ha caducado. Inicie sesión y cámbiela desde dentro.",
    );
    modificarFila(p.email, "passwordnuncacaduca = 0");

    // Otra ventana la cambia antes. El fallo cuenta en esta instalación, no en la de los demás casos.
    await entrarCaducada(pagina, p);
    await rellenar(pagina, valida);
    const otra = await clienteDeApi(baseURL);
    const nueva = claveNueva();
    const cambio = await otra.post("/api/auth/contrasena-caducada", {
      data: { email: p.email, actual: p.password, nueva },
    });
    expect(cambio.status()).toBe(204);
    await vuelve(
      "ya-no-vale",
      "La contraseña anterior ya no vale para entrar: puede que la haya cambiado en otra ventana o que el acceso esté bloqueado unos minutos. Vuelva a iniciar sesión.",
    );
    expect((await iniciar(pagina, p.email, nueva)).status()).toBe(204);
    await expect(menu(pagina).getByText("Inicio")).toBeVisible();
    await otra.dispose();
  });
  await quien.dispose();
});

caso("UAT-112", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba112");
  fijadaHace(p, 91);
  const olvido = (pagina: Page) =>
    pagina.getByRole("button", { name: "He olvidado mi contraseña" });
  await conOtraInstalacion(PLAZO, async (baseURL) => {
    const pagina = await nuevaPagina(await browser.newContext({ baseURL }));
    await expect(
      pagina.getByText(
        "Si no recuerda su contraseña, pida a quien administra la Lanzadera un enlace para elegir otra.",
      ),
    ).toBeVisible();
    await expect(olvido(pagina)).toHaveCount(0);
    await fotos(pagina, "UAT-112-sin-correo");

    // El enlace que le da quien administra: con él elige otra, y entra.
    await pagina.goto(`/acceso#${await crearEnlace(quien, p.id)}`);
    const nueva = claveNueva();
    await nuevaEn(pagina).fill(nueva);
    await pagina.getByLabel("Repita la contraseña").fill(nueva);
    await fotos(pagina, "UAT-112-enlace");
    await pagina.getByRole("button", { name: "Guardar contraseña" }).click();
    await pagina.getByRole("link", { name: "Ir al inicio de sesión" }).click();
    expect((await iniciar(pagina, p.email, nueva)).status()).toBe(204);
    await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  });
  const conCorreo = { ...PLAZO, ENLACE_POR_CORREO: "si", DIRECCION_PUBLICA: "http://127.0.0.1:1" };
  await conOtraInstalacion(conCorreo, async (baseURL) => {
    const pagina = await nuevaPagina(await browser.newContext({ baseURL }));
    await expect(olvido(pagina)).toBeVisible();
    await expect(pagina.getByText("Si no recuerda su contraseña")).toHaveCount(0);
    await fotos(pagina, "UAT-112-con-correo");
  });
  await quien.dispose();
});

caso("UAT-113", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba113");
  fijadaHace(p, 91);
  await conOtraInstalacion(PLAZO, async (baseURL) => {
    const pagina = await nuevaPagina(await browser.newContext({ baseURL }));
    let envios = 0;
    pagina.on("request", (r) => {
      if (r.url().endsWith("/api/auth/contrasena-caducada")) envios += 1;
    });
    await entrarCaducada(pagina, p);
    await rellenar(pagina, claveNueva());
    await volver(pagina).click();
    await expect(paginaDeAcceso(pagina)).toBeVisible();
    await expect(pagina.getByLabel("Correo electrónico")).toHaveValue(p.email);
    await expect(claveEn(pagina)).toHaveValue("");
    await expect(claveEn(pagina)).toBeFocused();
    await expect(pagina.getByRole("alert")).toHaveCount(0);
    await fotos(pagina, "UAT-113-vuelta");

    // Otra vez: se pide de nuevo, con los campos vacíos. Al recargar tampoco queda nada.
    await entrarCaducada(pagina, p);
    await expect(nuevaEn(pagina)).toHaveValue("");
    await expect(repetidaEn(pagina)).toHaveValue("");
    await rellenar(pagina, claveNueva());
    await pagina.reload();
    await expect(paginaDeAcceso(pagina)).toBeVisible();
    await expect(claveEn(pagina)).toHaveValue("");
    expect(envios).toBe(0);
  });
  await quien.dispose();
});

caso("UAT-114", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba114");
  const d = (pagina: Page) => pagina.getByRole("dialog", { name: "Cambiar contraseña" });
  const boton = { name: "Cambiar contraseña", exact: true };

  const { pagina: suya } = await paginaConSesion(browser, p, "/perfil");
  const enPerfil = suya.getByRole("main").getByRole("button", boton);
  await expect(enPerfil).toBeVisible();
  await fotos(suya, "UAT-114-perfil");
  await enPerfil.click();
  await expect(d(suya).getByLabel("Contraseña actual")).toBeFocused();
  await suya.keyboard.press("Escape");
  await expect(d(suya)).toHaveCount(0);
  await expect(enPerfil).toBeFocused();
  await enPerfil.click();
  const nueva = claveNueva();
  await d(suya).getByLabel("Contraseña actual").fill(p.password);
  await rellenar(suya, nueva);
  await d(suya).getByRole("button", boton).click();
  await expect(d(suya).getByRole("status")).toContainText(
    "Es la de la Lanzadera web. La de la Lanzadera de Access no cambia.",
  );
  await fotos(suya, "UAT-114-cambiada");

  // En la ficha, solo en la propia.
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const ficha = async (nombre: string) => {
    await pagina.getByRole("button", { name: `Ficha de ${nombre}`, exact: true }).click();
    const dialogo = pagina.getByRole("dialog", { name: `Ficha de ${nombre}` });
    await expect(dialogo.getByText("Fecha de bloqueo")).toBeVisible();
    return dialogo;
  };
  const ajena = await ficha(p.nombre);
  await expect(ajena.getByRole("button", boton)).toHaveCount(0);
  await pagina.keyboard.press("Escape");
  const propia = await ficha("Persona Prueba01");
  await fotos(pagina, "UAT-114-ficha-propia");
  await propia.getByRole("button", boton).click();
  await expect(d(pagina).getByLabel("Contraseña actual")).toBeFocused();
  await fotos(pagina, "UAT-114-desde-la-ficha");
  await pagina.keyboard.press("Escape");
  await expect(d(pagina)).toHaveCount(0);
  await expect(propia.getByRole("button", boton)).toBeFocused();

  // Viendo como otra persona, ni en su perfil ni en la cabecera.
  const inicio = await pagina.request.post("/api/suplantacion", {
    data: { sujetoId: p.id, motivo: "Comprobar su perfil", minutos: 15 },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(inicio.status()).toBe(201);
  await pagina.goto("/perfil");
  await expect(pagina.getByRole("main").getByText(p.email)).toBeVisible();
  await expect(pagina.getByRole("main").getByRole("button", boton)).toHaveCount(0);
  await expect(cabecera(pagina).getByRole("button", boton)).toHaveCount(0);
  await fotos(pagina, "UAT-114-viendo-como");
  const salida = await pagina.request.post("/api/suplantacion/salir", {
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(salida.status()).toBe(200);
  await quien.dispose();
});
