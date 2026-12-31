import { expect, type Page, test } from "@playwright/test";
import {
  APLICACION,
  admin,
  anonimo,
  aplicacionesAbiertas,
  aplicacionesCerradas,
  azar,
  captura,
  caso,
  claveNueva,
  conAcceso,
  correoNuevo,
  crearEnlace,
  entrarPorLaPagina,
  guardados,
  iniciar,
  MENSAJE_DEBIL,
  MENSAJE_ENLACE,
  marcar,
  menu,
  modificarFila,
  obligatorios,
  type Persona,
  paginaConSesion,
  paginaNueva,
  permisosDe,
  personas,
  registrar,
  sesion,
  sesionAdmin,
  sql,
} from "./comun.js";
import { DOMINIO_CORREO } from "./global-setup.js";

/*
 * Altas de personas y enlaces de acceso. Fallos que cuentan contra el límite de 50 por dirección (un enlace que no
 * vale y una contraseña equivocada cuentan): UAT-25, 1; UAT-26, 6; UAT-29, 1.
 */
const MENSAJE_CORREO = "El correo no es válido (máximo 254 caracteres).";
const MENSAJE_NOMBRE = "El nombre es obligatorio y admite hasta 200 caracteres visibles.";
const MENSAJE_PERMISOS =
  "Los permisos no son válidos: marque al menos uno por aplicación, no repita aplicaciones y use solo las del catálogo.";
const MATRICULA_OBLIGATORIA = "La matrícula es obligatoria.";
const USUARIO_OBLIGATORIO = "El usuario de red es obligatorio.";
const NO_CORPORATIVO = `El correo debe ser corporativo, con el formato nombre.apellido@${DOMINIO_CORREO}.`;
const YA_REGISTRADA = "Esa persona ya está registrada en la Lanzadera.";

let normal: Persona;
let otraAdmin: { id: number; nombre: string; correo: string };

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  normal = await conAcceso(quien, "Persona Prueba20");
  // Otra persona administradora global: se marca en el legacy, que es de donde sale ese dato.
  otraAdmin = await registrar(quien, "Persona Prueba21");
  modificarFila(otraAdmin.correo, "esadministrador = 'Sí'");
  await quien.dispose();
});

const lista = (p: Page) => p.getByRole("table", { name: "Personas con acceso a la Lanzadera" });
const fila = (p: Page, nombre: string) => lista(p).locator("tbody tr").filter({ hasText: nombre });
const botonRegistrar = (p: Page) => p.getByRole("button", { name: "Registrar a una persona" });

/** Abre el diálogo de registro, escribe los datos obligatorios y pulsa «Registrar». */
async function registrarPorLaPagina(pagina: Page, correo: string, nombre: string) {
  await botonRegistrar(pagina).click();
  const d = pagina.getByRole("dialog", { name: "Registrar a una persona" });
  await d.getByLabel("Correo electrónico").fill(correo);
  await d.getByLabel("Nombre y apellidos").fill(nombre);
  const { matricula, usuarioRed } = obligatorios();
  await d.getByLabel("Matrícula").fill(matricula);
  await d.getByLabel("Usuario de red").fill(usuarioRed);
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  return d;
}

/** Con el diálogo del enlace abierto, lo crea y devuelve su dirección. La imagen la deja tapada. */
async function crearEnlaceEnPantalla(pagina: Page, nombre: string, imagen: string) {
  const d = pagina.getByRole("dialog", { name: `Enlace de acceso para ${nombre}` });
  await expect(d).toBeVisible();
  await d.getByRole("button", { name: "Crear enlace" }).click();
  const campo = d.getByLabel("Dirección del enlace");
  await expect(d.getByText("Solo se muestra esta vez")).toBeVisible();
  const direccion = await campo.inputValue();
  expect(direccion).toMatch(/\/acceso#[\w-]{20,}$/);
  await captura(pagina, imagen, [campo]);
  await d.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(d).toHaveCount(0);
  return direccion;
}

/** En la página del enlace, elige la contraseña y pulsa «Guardar contraseña». */
async function elegirClave(pagina: Page, clave: string, repetida = clave) {
  await pagina.getByLabel("Contraseña nueva").fill(clave);
  await pagina.getByLabel("Repita la contraseña").fill(repetida);
  await pagina.getByRole("button", { name: "Guardar contraseña" }).click();
}

caso("UAT-25", async ({ browser }) => {
  const quien = await sesionAdmin();
  const antes = (await personas(quien)).length;
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const correo = correoNuevo();
  const nombre = "Persona Prueba22";

  await botonRegistrar(pagina).click();
  await captura(pagina, "UAT-25-registrar");
  await pagina.keyboard.press("Escape");
  await registrarPorLaPagina(pagina, correo, nombre);
  const direccion = await crearEnlaceEnPantalla(pagina, nombre, "UAT-25-enlace");

  // Queda registrada, sin permisos en ninguna aplicación.
  await expect(fila(pagina, nombre)).toContainText(correo);
  await expect(fila(pagina, nombre)).toContainText("Persona usuaria");
  const registrada = (await personas(quien)).find((p) => p.email === correo);
  expect(registrada?.nombre).toBe(nombre);
  expect((await personas(quien)).length).toBe(antes + 1);
  const r = await quien.get(`/api/admin/personas/${registrada?.id}/permisos`);
  const { aplicaciones } = await r.json();
  expect(aplicaciones.length).toBeGreaterThan(0);
  expect(aplicaciones.every((a: { valores: unknown }) => a.valores === null)).toBe(true);

  // La persona abre el enlace: la dirección se queda sin el token y la contraseña se elige con avisos.
  const { pagina: suya } = await paginaNueva(browser, direccion);
  await expect(suya.getByRole("heading", { level: 1, name: "Elija su contraseña" })).toBeVisible();
  await expect(suya).toHaveURL(/\/acceso$/);
  expect(suya.url()).not.toContain("#");
  const clave = claveNueva();
  await elegirClave(suya, "", "");
  await expect(suya.getByText("La contraseña debe tener entre 12 y 200 caracteres.")).toBeVisible();
  await elegirClave(suya, clave, `${clave}x`);
  await expect(suya.getByText("Las dos contraseñas no coinciden.")).toBeVisible();
  await elegirClave(suya, "contrasena-clave-secreto");
  await expect(suya.getByRole("alert")).toHaveText(MENSAJE_DEBIL);
  await captura(suya, "UAT-25-aviso");
  // Con los avisos el enlace sigue valiendo: no se ha gastado.
  await elegirClave(suya, clave);
  await expect(suya.getByRole("heading", { level: 1, name: "Contraseña guardada" })).toBeVisible();
  await captura(suya, "UAT-25-guardada");

  // Entra con ella, sin ninguna aplicación.
  await suya.getByRole("link", { name: "Ir al inicio de sesión" }).click();
  const entrada = await iniciar(suya, correo, clave);
  expect(entrada.status()).toBe(204);
  await expect(menu(suya).getByText("Inicio")).toBeVisible();
  const me = await (await suya.request.get("/api/me")).json();
  expect(me.usuario.email).toBe(correo);
  expect(me.usuario.nombre).toBe(nombre);
  expect(me.esAdmin).toBe(false);
  expect(me.aplicaciones).toEqual([]);
  await expect(aplicacionesAbiertas(suya).getByRole("link")).toHaveCount(1);
  await captura(suya, "UAT-25-dentro");
  await quien.dispose();
});

caso("UAT-26", async ({ browser }) => {
  const quien = await sesionAdmin();
  const sin = await anonimo();
  const p = await registrar(quien, "Persona Prueba23");
  const login = (password: string) =>
    sin.post("/api/auth/login", { data: { email: p.correo, password } });
  const primera = await crearEnlace(quien, p.id);
  // Pedir otro cancela el anterior.
  const segunda = await crearEnlace(quien, p.id);

  const { pagina: vieja } = await paginaNueva(browser, `/acceso#${primera}`);
  const cancelada = claveNueva();
  await elegirClave(vieja, cancelada);
  await expect(vieja.getByRole("alert")).toHaveText(MENSAJE_ENLACE);
  await expect(vieja.getByRole("heading", { level: 1, name: "Elija su contraseña" })).toBeVisible();
  await captura(vieja, "UAT-26-cancelado");
  expect((await login(cancelada)).status()).toBe(401);

  // El último enlace vale una vez.
  const buena = claveNueva();
  const uso = await sin.post("/api/acceso", { data: { token: segunda, password: buena } });
  expect(uso.status()).toBe(204);
  expect((await login(buena)).status()).toBe(204);

  // Usado, ya no vale: ni en la página ni en la API, y la contraseña sigue siendo la primera que se eligió.
  const { pagina: usada } = await paginaNueva(browser, `/acceso#${segunda}`);
  const otra = claveNueva();
  await elegirClave(usada, otra);
  await expect(usada.getByRole("alert")).toHaveText(MENSAJE_ENLACE);
  await captura(usada, "UAT-26-usado");
  expect((await login(otra)).status()).toBe(401);
  expect((await login(buena)).status()).toBe(204);

  // Caducado: se adelanta su caducidad en la base de datos, porque no se espera 24 horas.
  const tercera = await crearEnlace(quien, p.id);
  expect(
    sql(
      `UPDATE lanzadera.enlaces_acceso SET expira_en = now() - interval '1 minute' WHERE usuario_id = ${p.id} AND usado_en IS NULL AND cancelado_en IS NULL`,
    ),
  ).toBe("UPDATE 1");
  const caducado = await sin.post("/api/acceso", { data: { token: tercera, password: otra } });
  expect(caducado.status()).toBe(400);
  expect(await caducado.json()).toEqual({ error: MENSAJE_ENLACE });
  // Uno inventado, igual.
  const falso = await sin.post("/api/acceso", { data: { token: azar(), password: otra } });
  expect(falso.status()).toBe(400);
  expect(await falso.json()).toEqual({ error: MENSAJE_ENLACE });
  expect((await login(buena)).status()).toBe(204);

  // Sin enlace en la dirección, la página lo dice y no pregunta nada.
  const { pagina: vacia } = await paginaNueva(browser, "/acceso");
  await expect(vacia.getByRole("heading", { level: 1, name: "Enlace no válido" })).toBeVisible();
  await expect(vacia.getByRole("alert")).toContainText(
    "Falta el enlace de acceso. Solicite uno nuevo a su administrador.",
  );
  await expect(vacia.locator('input[type="password"]')).toHaveCount(0);
  await captura(vacia, "UAT-26-sin-enlace");
  await Promise.all([quien.dispose(), sin.dispose()]);
});

caso("UAT-27", async ({ browser }) => {
  const quien = await sesionAdmin();
  const antes = (await personas(quien)).length;
  const existente = await registrar(quien, "Persona Prueba24");
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");

  // Un correo ya registrado.
  const d = await registrarPorLaPagina(pagina, existente.correo, "Otro Nombre Prueba");
  await expect(d.getByRole("alert")).toHaveText(YA_REGISTRADA);
  await captura(pagina, "UAT-27-repetido");
  // Uno que el navegador admite y el servidor no.
  await d.getByLabel("Correo electrónico").fill("uno@dos");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(d.getByRole("alert")).toHaveText(MENSAJE_CORREO);
  // Uno que no es corporativo: sin punto o de otro dominio. El error sale junto a su campo.
  for (const correo of [
    `p${azar()}@${DOMINIO_CORREO}`,
    `prueba.${azar()}@malo-${DOMINIO_CORREO}`,
  ]) {
    await d.getByLabel("Correo electrónico").fill(correo);
    await d.getByRole("button", { name: "Registrar", exact: true }).click();
    await expect(d.locator("p.err")).toHaveText([NO_CORPORATIVO]);
    await expect(d.getByLabel("Correo electrónico")).toBeFocused();
    await expect(d.getByLabel("Correo electrónico")).toHaveAttribute("aria-invalid", "true");
  }
  await captura(pagina, "UAT-27-corporativo");
  // Y un nombre que solo son espacios.
  await d.getByLabel("Correo electrónico").fill(correoNuevo());
  await d.getByLabel("Nombre y apellidos").fill("   ");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(d.getByRole("alert")).toHaveText(MENSAJE_NOMBRE);
  await captura(pagina, "UAT-27-nombre");
  // Sin matrícula ni usuario de red: el servidor lo rechaza y cada error sale junto a su campo.
  await d.getByLabel("Nombre y apellidos").fill("Persona Prueba24");
  await d.getByLabel("Matrícula").fill("");
  await d.getByLabel("Usuario de red").fill("  ");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(d.locator("p.err")).toHaveText([MATRICULA_OBLIGATORIA, USUARIO_OBLIGATORIO]);
  await expect(d.getByLabel("Matrícula")).toBeFocused();
  await captura(pagina, "UAT-27-obligatorios");
  await expect(d).toBeVisible();

  const sinCambios = async (motivo: string) =>
    expect((await personas(quien)).length, motivo).toBe(antes + 1);
  await sinCambios("después de la pantalla");

  // La API dice lo mismo, también con otras mayúsculas.
  const alta = (data: unknown) => quien.post("/api/admin/personas", { data });
  const repetida = await alta({
    correo: existente.correo.toUpperCase(),
    nombre: "Persona Prueba24",
  });
  expect(repetida.status()).toBe(409);
  expect(await repetida.json()).toEqual({ error: YA_REGISTRADA });
  for (const [correo, nombre, mensaje] of [
    ["no-es-un-correo", "Persona Prueba24", MENSAJE_CORREO],
    ["", "Persona Prueba24", MENSAJE_CORREO],
    [correoNuevo(), "", MENSAJE_NOMBRE],
    ["no-es-un-correo", " ", `${MENSAJE_CORREO} ${MENSAJE_NOMBRE}`],
  ] as const) {
    const r = await alta({ correo, nombre });
    expect(r.status(), correo).toBe(400);
    expect(await r.json(), correo).toEqual({ error: mensaje });
  }
  await sinCambios("después de la API");
  const lista = await personas(quien);
  expect(lista.some((p) => p.email === "uno@dos" || p.email === "no-es-un-correo")).toBe(false);

  // Quien no administra no registra a nadie; sin sesión, tampoco.
  const comun = await sesion(normal.email, normal.password);
  const correo = correoNuevo();
  const noAdmin = await comun.post("/api/admin/personas", {
    data: { correo, nombre: "Persona Prueba24" },
  });
  expect(noAdmin.status()).toBe(403);
  const sin = await anonimo();
  const anonima = await sin.post("/api/admin/personas", {
    data: { correo, nombre: "Persona Prueba24" },
  });
  expect(anonima.status()).toBe(401);
  expect((await personas(quien)).some((p) => p.email === correo)).toBe(false);
  await sinCambios("después de las peticiones sin permiso");
  await Promise.all([quien.dispose(), comun.dispose(), sin.dispose()]);
});

caso("UAT-28", async ({ browser }) => {
  const quien = await sesionAdmin();
  const antes = (await personas(quien)).length;
  const alta = (data: unknown) => quien.post("/api/admin/personas", { data });

  // Permisos que no valen: no se crea a nadie.
  const correo = correoNuevo();
  const base = { correo, nombre: "Persona Prueba25" };
  for (const [motivo, permisos] of [
    ["nada marcado", [{ idAplicacion: APLICACION.expedientes, permisos: marcar() }]],
    ["aplicación desconocida", [{ idAplicacion: 999, permisos: marcar("EsUsuarioCalidad") }]],
    [
      "aplicación repetida",
      [
        { idAplicacion: APLICACION.expedientes, permisos: marcar("EsUsuarioCalidad") },
        { idAplicacion: APLICACION.expedientes, permisos: marcar("EsUsuarioTecnico") },
      ],
    ],
  ] as const) {
    const r = await alta({ ...base, permisos });
    expect(r.status(), motivo).toBe(400);
    expect(await r.json(), motivo).toEqual({ error: MENSAJE_PERMISOS });
    expect((await personas(quien)).length, motivo).toBe(antes);
  }

  // Con permisos válidos, cada aplicación queda guardada como se pidió y las demás sin fila.
  const p = await conAcceso(quien, "Persona Prueba25", [
    {
      idAplicacion: APLICACION.expedientes,
      permisos: marcar("EsUsuarioCalidad", "EsUsuarioTecnico"),
    },
    { idAplicacion: APLICACION.noConformidades, permisos: marcar("EsUsuarioAdministrador") },
    // Solo «Avisos de calidad» se guarda, pero no da acceso a la aplicación.
    { idAplicacion: APLICACION.condor, permisos: marcar("EsUsuarioCalidadAvisos") },
  ]);
  expect((await personas(quien)).length).toBe(antes + 1);
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad", "EsUsuarioTecnico"),
  );
  expect(await permisosDe(quien, p.id, APLICACION.noConformidades)).toEqual(
    guardados("EsUsuarioAdministrador"),
  );
  expect(await permisosDe(quien, p.id, APLICACION.condor)).toEqual(
    guardados("EsUsuarioCalidadAvisos"),
  );
  const todas = await (await quien.get(`/api/admin/personas/${p.id}/permisos`)).json();
  const conFila = todas.aplicaciones
    .filter((a: { valores: unknown }) => a.valores !== null)
    .map((a: { idAplicacion: number }) => a.idAplicacion)
    .sort((a: number, b: number) => a - b);
  expect(conFila).toEqual([8, 19, 23]);

  // Al entrar, su menú los refleja: dos aplicaciones abiertas y Condor sin acceso.
  const { pagina } = await entrarPorLaPagina(browser, p);
  const abiertas = aplicacionesAbiertas(pagina);
  await expect(abiertas.getByRole("link", { name: /Expedientes/ })).toHaveAttribute(
    "href",
    "/expedientes/",
  );
  await expect(abiertas.getByRole("link", { name: /No Conformidades/ })).toHaveAttribute(
    "href",
    "/no-conformidades/",
  );
  const cerradas = aplicacionesCerradas(pagina);
  await expect(cerradas.getByText("Condor")).toBeVisible();
  await expect(cerradas.locator("li").filter({ hasText: "Condor" })).toContainText("Sin acceso");
  await expect(menu(pagina).getByRole("link", { name: /Condor/ })).toHaveCount(0);
  const me = await (await pagina.request.get("/api/me")).json();
  expect(me.aplicaciones.map((a: { clave: string }) => a.clave).sort()).toEqual([
    "expedientes",
    "nc",
  ]);
  expect(me.otrasAplicaciones.map((a: { clave: string }) => a.clave)).toContain("condor");
  await captura(pagina, "UAT-28");
  await quien.dispose();
});

caso("UAT-29", async ({ browser }) => {
  const quien = await sesionAdmin();
  const sin = await anonimo();
  const p = await conAcceso(quien, "Persona Prueba26");
  const abierta = await sesion(p.email, p.password);
  expect((await abierta.get("/api/me")).status()).toBe(200);
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");

  // La administradora le crea un enlace desde su fila.
  await fila(pagina, p.nombre)
    .getByRole("button", { name: /^Enlace de acceso de / })
    .click();
  const direccion = await crearEnlaceEnPantalla(pagina, p.nombre, "UAT-29-enlace");

  // La persona lo usa y cambia de contraseña: la de antes ya no entra, la nueva sí y su sesión abierta se cierra.
  const { pagina: suya } = await paginaNueva(browser, direccion);
  const nueva = claveNueva();
  await elegirClave(suya, nueva);
  await expect(suya.getByRole("heading", { level: 1, name: "Contraseña guardada" })).toBeVisible();
  const vieja = await sin.post("/api/auth/login", {
    data: { email: p.email, password: p.password },
  });
  expect(vieja.status()).toBe(401);
  expect((await abierta.get("/api/me")).status()).toBe(401);
  const entra = await sin.post("/api/auth/login", { data: { email: p.email, password: nueva } });
  expect(entra.status()).toBe(204);
  await captura(suya, "UAT-29-restablecida");

  // Para ninguna persona administradora (tampoco la propia) hay botón ni el servidor crea el enlace.
  await expect(fila(pagina, otraAdmin.correo)).toContainText("Administrador global");
  await expect(
    fila(pagina, otraAdmin.correo).getByRole("button", { name: /^Enlace de acceso de / }),
  ).toHaveCount(0);
  await expect(
    fila(pagina, "Persona Prueba01").getByRole("button", { name: /^Enlace de acceso de / }),
  ).toHaveCount(0);
  await captura(pagina, "UAT-29-sin-enlace");
  const enlacesDe = (id: number) =>
    sql(`SELECT count(*) FROM lanzadera.enlaces_acceso WHERE usuario_id = ${id}`);
  const r = await quien.post(`/api/admin/personas/${otraAdmin.id}/enlace`, { data: {} });
  expect(r.status()).toBe(403);
  expect((await r.json()).error).toContain("otra persona administradora");
  expect(enlacesDe(otraAdmin.id)).toBe("0");
  const propio = await quien.post(`/api/admin/personas/${admin().id}/enlace`, { data: {} });
  expect(propio.status()).toBe(403);
  expect((await propio.json()).error).toContain("enlace-admin");
  expect(enlacesDe(admin().id)).toBe("0");
  // Una persona sin permisos de administración tampoco crea enlaces, ni para otra persona normal.
  const comun = await sesion(normal.email, normal.password);
  const antesDelIntento = enlacesDe(p.id);
  const sinPermiso = await comun.post(`/api/admin/personas/${p.id}/enlace`, { data: {} });
  expect(sinPermiso.status()).toBe(403);
  expect(enlacesDe(p.id)).toBe(antesDelIntento);
  await Promise.all([quien.dispose(), sin.dispose(), abierta.dispose(), comun.dispose()]);
});
