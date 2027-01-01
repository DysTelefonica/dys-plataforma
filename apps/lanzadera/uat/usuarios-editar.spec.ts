import { type APIRequestContext, expect, type Locator, type Page } from "@playwright/test";
import {
  APLICACION,
  admin,
  anonimo,
  aplicacionesAbiertas,
  aplicacionesCerradas,
  captura,
  caso,
  claveNueva,
  conAcceso,
  correoNuevo,
  entrarPorLaPagina,
  menu,
  modificarFila,
  type Persona,
  paginaConSesion,
  paginaDeAcceso,
  personas,
  sesion,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * Modificar los datos de una persona desde su ficha. El nombre del fichero lo deja después de los demás: las
 * personas que registra y cambia no deben aparecer en los casos que cuentan las de la lista.
 */
const NOMBRE = "El nombre es obligatorio y admite hasta 200 caracteres, sin caracteres de control.";
const MATRICULA_VACIADA = "La matrícula no se puede vaciar: indique otra o deje la actual.";
const MATRICULA_OBLIGATORIA = "La matrícula es obligatoria.";
const USUARIO_OBLIGATORIO = "El usuario de red es obligatorio.";
const USUARIO_FIJO = "El usuario de red ya está asignado: no se puede cambiar ni vaciar.";
const REPETIDO_NOMBRE = "Ya hay otra persona con ese nombre.";
const REPETIDO_USUARIO = "Ya hay otra persona con ese usuario de red.";
const REPETIDA_MATRICULA = "Ya hay otra persona con esa matrícula.";
const CAMBIADOS =
  "Los datos de esta persona han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";
const PROPIA_ADMINISTRACION = "No puede cambiar su propia condición de administrador global.";
const PROPIA_ACTIVACION = "No puede cambiar su propia activación.";
const CON_BAJA =
  "Esa persona tiene fecha de baja en el legacy: solo se reactiva desde su ficha, en la Lanzadera, confirmando esa fecha.";
const SOLO_ADMINISTRADORAS = "Solo las personas administradoras pueden hacer esto.";

/** Como una fila antigua de Access, de antes de exigir la matrícula y el usuario de red. */
const SIN_OBLIGATORIOS = "matricula = NULL, usuariored = NULL";

type Datos = Record<string, string | boolean | null>;

const ruta = (id: number) => `/api/admin/personas/${id}/datos`;
/** Los datos que se pueden modificar de una persona, tal como los da la API. */
async function datosDe(quien: APIRequestContext, id: number): Promise<Datos> {
  const r = await quien.get(ruta(id));
  expect(r.status()).toBe(200);
  return (await r.json()).datos;
}
/** Guarda sobre lo que hay ahora, con los cambios dados. */
async function guardarApi(quien: APIRequestContext, id: number, cambios: Datos) {
  const anterior = await datosDe(quien, id);
  return quien.put(ruta(id), { data: { anterior, nuevo: { ...anterior, ...cambios } } });
}
/** Lo guardado en la tabla, sin pasar por la web: «Sí» o «No», `-1` o `0`. */
const crudo = (correo: string) =>
  sql(
    `SELECT esadministrador || '|' || activado FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${correo}'`,
  );

const lista = (p: Page) => p.getByRole("table", { name: "Personas de la Lanzadera" });
const fila = (p: Page, nombre: string) => lista(p).locator("tbody tr").filter({ hasText: nombre });
const dato = (donde: Locator, etiqueta: string) =>
  donde
    .locator("dt")
    .filter({ hasText: new RegExp(`^${etiqueta}$`) })
    .locator("xpath=following-sibling::dd[1]");
const formulario = (p: Page, nombre: string) =>
  p.getByRole("dialog", { name: `Modificar a ${nombre}` });
const campo = (f: Locator, nombre: string) =>
  f.getByRole("textbox", { name: new RegExp(`^${nombre}`) });
const grupo = (f: Locator, nombre: string) => f.getByRole("group", { name: nombre, exact: true });
const guardar = (f: Locator) => f.getByRole("button", { name: "Guardar", exact: true });
const confirmacion = (p: Page) => p.getByRole("dialog", { name: "Confirmar el cambio" });
const noConfirmar = (p: Page) => confirmacion(p).getByRole("button", { name: "No", exact: true });
const siConfirmar = (p: Page) => confirmacion(p).getByRole("button", { name: "Sí, guardar" });

async function abrirFicha(pagina: Page, nombre: string) {
  await pagina.getByRole("button", { name: `Ficha de ${nombre}`, exact: true }).click();
  const ficha = pagina.getByRole("dialog", { name: `Ficha de ${nombre}` });
  await expect(ficha).toBeVisible();
  return ficha;
}
async function abrirFormulario(pagina: Page, nombre: string) {
  const ficha = await abrirFicha(pagina, nombre);
  return { ficha, f: await modificar(pagina, ficha, nombre) };
}
/** Pulsa «Modificar» en una ficha abierta y espera al formulario, con el foco en el primer campo. */
async function modificar(pagina: Page, ficha: Locator, nombre: string) {
  await ficha.getByRole("button", { name: "Modificar", exact: true }).click();
  const f = formulario(pagina, nombre);
  await expect(campo(f, "Nombre")).toBeFocused();
  return f;
}
const paginaAdmin = async (browser: Parameters<typeof paginaConSesion>[0]) =>
  (await paginaConSesion(browser, admin(), "/admin/personas")).pagina;

caso("UAT-35", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba60");
  modificarFila(p.email, SIN_OBLIGATORIOS);
  const nuevoNombre = "Persona Prueba70";
  const pagina = await paginaAdmin(browser);
  // Una marca en la página: si se recargase, desaparecería.
  await pagina.evaluate(() => {
    (window as unknown as { marca: boolean }).marca = true;
  });
  const { f } = await abrirFormulario(pagina, p.nombre);

  const correo = campo(f, "Correo electrónico");
  await expect(correo).toHaveValue(p.email);
  await expect(correo).toHaveAttribute("readonly", "");
  await expect(f.getByText("El correo no se puede modificar desde aquí.")).toBeVisible();
  // Sin cambios no hay nada que guardar.
  await expect(guardar(f)).toBeDisabled();

  await campo(f, "Nombre").fill(`  ${nuevoNombre} `);
  await campo(f, "Matrícula").fill("M-0060");
  await campo(f, "Usuario de red").fill("uprueba60");
  await campo(f, "Teléfono").fill("900 000 060");
  await campo(f, "Móvil").fill("600 000 060");
  await f.getByLabel("Responsable").selectOption({ label: "Persona Prueba01 (uprueba01)" });
  await captura(pagina, "UAT-35-formulario");

  // Cambiar el nombre avisa antes de guardar; «No» deja el formulario como estaba.
  await guardar(f).click();
  const aviso = confirmacion(pagina);
  await expect(aviso).toContainText(
    "Va a cambiar el nombre. Lo que otras aplicaciones ya hayan guardado con el nombre anterior no cambia.",
  );
  await expect(noConfirmar(pagina)).toBeFocused();
  await captura(pagina, "UAT-35-aviso");
  await noConfirmar(pagina).click();
  await expect(aviso).toHaveCount(0);
  await expect(f).toBeVisible();
  expect((await datosDe(quien, p.id)).nombre).toBe(p.nombre);

  await guardar(f).click();
  await siConfirmar(pagina).click();
  await expect(f).toHaveCount(0);

  // La ficha y la lista enseñan los datos nuevos, sin recargar, y el foco vuelve a «Modificar».
  const nueva = pagina.getByRole("dialog", { name: `Ficha de ${nuevoNombre}` });
  await expect(nueva).toBeVisible();
  await expect(nueva.getByText("Datos guardados.")).toBeVisible();
  await expect(dato(nueva, "Nombre")).toHaveText(nuevoNombre);
  await expect(dato(nueva, "Correo electrónico")).toHaveText(p.email);
  await expect(dato(nueva, "Matrícula")).toHaveText("M-0060");
  await expect(dato(nueva, "Usuario de red")).toHaveText("uprueba60");
  await expect(dato(nueva, "Teléfono")).toHaveText("900 000 060");
  await expect(dato(nueva, "Móvil")).toHaveText("600 000 060");
  await expect(dato(nueva, "Responsable")).toHaveText("Persona Prueba01");
  await expect(nueva.getByRole("button", { name: "Modificar", exact: true })).toBeFocused();
  await captura(pagina, "UAT-35-ficha");
  await expect(fila(pagina, nuevoNombre)).toBeVisible();
  await expect(fila(pagina, p.nombre)).toHaveCount(0);
  expect(await pagina.evaluate(() => (window as unknown as { marca?: boolean }).marca)).toBe(true);
  expect(await datosDe(quien, p.id)).toMatchObject({
    nombre: nuevoNombre,
    matricula: "M-0060",
    usuarioRed: "uprueba60",
    telefono: "900 000 060",
    movil: "600 000 060",
    responsable: "uprueba01",
    administrador: false,
    activado: true,
  });

  // La persona ve sus datos nuevos en «Mi perfil», que dice «Cargando…» mientras llegan.
  const suya = await paginaConSesion(browser, p, "/");
  let soltar = () => {};
  const puerta = new Promise<void>((r) => {
    soltar = r;
  });
  await suya.pagina.route("**/api/perfil", async (llamada) => {
    await puerta;
    await llamada.continue();
  });
  await suya.pagina.getByRole("banner").getByRole("link", { name: "Mi perfil" }).click();
  const principal = suya.pagina.getByRole("main");
  await expect(principal.getByText("Cargando…")).toBeVisible();
  soltar();
  await expect(dato(principal, "Nombre")).toHaveText(nuevoNombre);
  await expect(dato(principal, "Teléfono")).toHaveText("900 000 060");
  await expect(principal.getByText("Cargando…")).toHaveCount(0);
  await quien.dispose();
});

caso("UAT-36", async ({ browser }) => {
  const quien = await sesionAdmin();
  const a = await conAcceso(quien, "Persona Prueba61");
  const b = await conAcceso(quien, "Persona Prueba62");
  const c = await conAcceso(quien, "Persona Prueba63");
  modificarFila(b.email, "matricula = 'M-0062', usuariored = 'uprueba62'");
  modificarFila(c.email, SIN_OBLIGATORIOS);
  const pagina = await paginaAdmin(browser);
  let envios = 0;
  pagina.on("request", (r) => {
    if (r.method() === "PUT") envios++;
  });

  // Nombre vacío y matrícula vaciada: el error sale junto al campo y no se envía nada.
  const { ficha, f } = await abrirFormulario(pagina, a.nombre);
  await expect(campo(f, "Usuario de red")).toHaveAttribute("readonly", "");
  await expect(f.getByText("Ya está asignado: no se puede cambiar ni vaciar.")).toBeVisible();
  await campo(f, "Nombre").fill("   ");
  await guardar(f).click();
  const errorNombre = f.getByText(NOMBRE);
  await expect(errorNombre).toBeVisible();
  await expect(errorNombre).toHaveAttribute("role", "alert");
  await expect(campo(f, "Nombre")).toHaveAttribute("aria-invalid", "true");
  await expect(campo(f, "Nombre")).toHaveAccessibleDescription(NOMBRE);
  await expect(campo(f, "Nombre")).toBeFocused();
  await captura(pagina, "UAT-36-nombre");
  await campo(f, "Nombre").fill(a.nombre);
  await expect(errorNombre).toHaveCount(0);
  await campo(f, "Matrícula").fill("");
  await guardar(f).click();
  await expect(f.getByText(MATRICULA_VACIADA)).toBeVisible();
  expect(envios).toBe(0);
  await f.getByRole("button", { name: "Cancelar" }).click();
  await expect(f).toHaveCount(0);
  await expect(ficha.getByRole("button", { name: "Modificar", exact: true })).toBeFocused();
  await ficha.getByRole("button", { name: "Cerrar" }).last().click();

  // El servidor dice lo mismo a quien se salta la pantalla, y no cambia nada.
  const antes = await datosDe(quien, a.id);
  for (const [cambios, mensaje] of [
    [{ usuarioRed: "otro" }, USUARIO_FIJO],
    [{ usuarioRed: null }, USUARIO_FIJO],
    [{ matricula: null }, MATRICULA_VACIADA],
    [{ nombre: "  " }, NOMBRE],
  ] as [Datos, string][]) {
    const r = await guardarApi(quien, a.id, cambios);
    expect(r.status(), JSON.stringify(cambios)).toBe(400);
    expect((await r.json()).error).toBe(mensaje);
  }
  expect(await datosDe(quien, a.id)).toEqual(antes);

  // Sin matrícula ni usuario de red guardados, hay que indicarlos para guardar cualquier cambio.
  const otra = await abrirFormulario(pagina, c.nombre);
  await campo(otra.f, "Teléfono").fill("900 000 063");
  await guardar(otra.f).click();
  await expect(otra.f.locator("p.err")).toHaveText([MATRICULA_OBLIGATORIA, USUARIO_OBLIGATORIO]);
  await expect(campo(otra.f, "Matrícula")).toBeFocused();
  await captura(pagina, "UAT-36-obligatorios");
  expect(envios).toBe(0);
  const sinDatos = await guardarApi(quien, c.id, { telefono: "900 000 063" });
  expect(sinDatos.status()).toBe(400);
  expect((await sinDatos.json()).campos).toEqual({
    matricula: MATRICULA_OBLIGATORIA,
    usuarioRed: USUARIO_OBLIGATORIO,
  });
  expect(await datosDe(quien, c.id)).toMatchObject({
    telefono: null,
    matricula: null,
    usuarioRed: null,
  });

  // Nombre, usuario de red y matrícula de otra persona, con otras mayúsculas: se rechazan sin decir de quién.
  const f2 = otra.f;
  await campo(f2, "Nombre").fill(b.nombre.toUpperCase());
  await campo(f2, "Usuario de red").fill(" UPRUEBA62 ");
  await campo(f2, "Matrícula").fill("m-0062");
  await guardar(f2).click();
  await siConfirmar(pagina).click();
  await expect(f2.getByText(REPETIDO_NOMBRE)).toBeVisible();
  await expect(f2.getByText(REPETIDO_USUARIO)).toBeVisible();
  await expect(f2.getByText(REPETIDA_MATRICULA)).toBeVisible();
  await expect(campo(f2, "Nombre")).toHaveAttribute("aria-invalid", "true");
  await expect(campo(f2, "Nombre")).toBeFocused();
  // Los mensajes no dicen de quién son los datos repetidos.
  await expect(f2.locator("p.err")).toHaveText([
    REPETIDO_NOMBRE,
    REPETIDA_MATRICULA,
    REPETIDO_USUARIO,
  ]);
  await captura(pagina, "UAT-36-repetidos");
  expect(envios).toBe(1);
  expect(await datosDe(quien, c.id)).toMatchObject({ nombre: c.nombre, usuarioRed: null });

  // Con valores propios se guarda.
  await campo(f2, "Nombre").fill("Persona Prueba73");
  await campo(f2, "Usuario de red").fill("uprueba63");
  await campo(f2, "Matrícula").fill("M-0063");
  await guardar(f2).click();
  await siConfirmar(pagina).click();
  await expect(f2).toHaveCount(0);
  expect(await datosDe(quien, c.id)).toMatchObject({
    nombre: "Persona Prueba73",
    usuarioRed: "uprueba63",
    matricula: "M-0063",
  });

  // Sin los dos datos se puede desactivar; reactivar sí los exige.
  const d = await conAcceso(quien, "Persona Prueba74");
  modificarFila(d.email, SIN_OBLIGATORIOS);
  const paginaD = await paginaAdmin(browser);
  const baja = await abrirFormulario(paginaD, d.nombre);
  await grupo(baja.f, "Activado").getByLabel("No").check();
  await guardar(baja.f).click();
  await siConfirmar(paginaD).click();
  await expect(baja.f).toHaveCount(0);
  const desactivada = { activado: false, matricula: null, usuarioRed: null };
  expect(await datosDe(quien, d.id)).toMatchObject(desactivada);
  const alta = await modificar(paginaD, baja.ficha, d.nombre);
  await grupo(alta, "Activado").getByLabel("Sí").check();
  await guardar(alta).click();
  await expect(alta.locator("p.err")).toHaveText([MATRICULA_OBLIGATORIA, USUARIO_OBLIGATORIO]);
  expect(await datosDe(quien, d.id)).toMatchObject(desactivada);
  await quien.dispose();
});

caso("UAT-37", async ({ browser }) => {
  const quien = await sesionAdmin();
  const x = await conAcceso(quien, "Persona Prueba64");
  // La persona está dentro desde antes: su menú cambia con la sesión que ya tenía abierta.
  const suya = await paginaConSesion(browser, x, "/");
  const enMenu = menu(suya.pagina).getByRole("link", { name: "Personas" });
  await expect(menu(suya.pagina)).toBeVisible();
  await expect(enMenu).toHaveCount(0);

  const pagina = await paginaAdmin(browser);
  const { ficha, f } = await abrirFormulario(pagina, x.nombre);
  const administrador = grupo(f, "Administrador global");
  await expect(administrador.getByLabel("No")).toBeChecked();
  await administrador.getByLabel("Sí").check();
  await guardar(f).click();
  await expect(confirmacion(pagina)).toContainText(
    `¿Dar a ${x.nombre} la administración global? Podrá ver todas las aplicaciones, gestionar personas y permisos y ver la Lanzadera como otra persona.`,
  );
  await expect(noConfirmar(pagina)).toBeFocused();
  await captura(pagina, "UAT-37-confirmar");
  await noConfirmar(pagina).click();
  await expect(confirmacion(pagina)).toHaveCount(0);
  expect(crudo(x.email)).toBe("No|-1");

  await guardar(f).click();
  await siConfirmar(pagina).click();
  await expect(f).toHaveCount(0);
  expect(crudo(x.email)).toBe("Sí|-1");
  await expect(dato(ficha, "Administrador global")).toHaveText("Sí");
  await expect(fila(pagina, x.nombre)).toContainText("Administrador global");
  // Sin recargar, la sesión de esa persona ya es de administradora; al refrescar, su menú lo enseña.
  expect((await suya.contexto.request.get(ruta(x.id))).status()).toBe(200);
  await suya.pagina.reload();
  await expect(enMenu).toBeVisible();

  const quitar = await modificar(pagina, ficha, x.nombre);
  await grupo(quitar, "Administrador global").getByLabel("No").check();
  await guardar(quitar).click();
  await expect(confirmacion(pagina)).toContainText(
    `¿Quitar a ${x.nombre} la administración global? Dejará de poder gestionar personas y permisos y de ver todas las aplicaciones: solo verá aquellas en las que tenga permisos.`,
  );
  await siConfirmar(pagina).click();
  await expect(quitar).toHaveCount(0);
  expect(crudo(x.email)).toBe("No|-1");
  expect((await suya.contexto.request.get(ruta(x.id))).status()).toBe(403);
  await suya.pagina.reload();
  await expect(menu(suya.pagina)).toBeVisible();
  await expect(enMenu).toHaveCount(0);
  await expect(fila(pagina, x.nombre)).not.toContainText("Administrador global");
  await quien.dispose();
});

caso("UAT-38", async ({ browser }) => {
  const quien = await sesionAdmin();
  const yo = admin();
  const nombre = "Persona Prueba01";
  const pagina = await paginaAdmin(browser);
  const { ficha, f } = await abrirFormulario(pagina, nombre);

  for (const [etiqueta, motivo] of [
    ["Administrador global", PROPIA_ADMINISTRACION],
    ["Activado", PROPIA_ACTIVACION],
  ] as [string, string][]) {
    await expect(grupo(f, etiqueta).getByLabel("Sí")).toBeDisabled();
    await expect(grupo(f, etiqueta).getByLabel("No")).toBeDisabled();
    await expect(f.getByText(motivo)).toBeVisible();
  }
  await captura(pagina, "UAT-38-propia");
  // El resto de sus datos sí se guarda, sin avisos.
  await campo(f, "Teléfono").fill("900 000 001");
  await guardar(f).click();
  await expect(f).toHaveCount(0);
  await expect(dato(ficha, "Teléfono")).toHaveText("900 000 001");

  const antes = await datosDe(quien, yo.id);
  for (const [cambios, mensaje] of [
    [{ administrador: false }, PROPIA_ADMINISTRACION],
    [{ activado: false }, PROPIA_ACTIVACION],
  ] as [Datos, string][]) {
    const r = await guardarApi(quien, yo.id, cambios);
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe(mensaje);
  }
  expect(await datosDe(quien, yo.id)).toEqual(antes);
  expect(crudo(yo.email)).toBe("Sí|-1");
  await quien.dispose();
});

caso("UAT-39", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba66");
  // Con fecha de baja, desde antes de abrir la lista.
  const q = await conAcceso(quien, "Persona Prueba67");
  modificarFila(q.email, "activado = 0, fechabaja = '2029-03-15 00:00:00'");
  const suya = await paginaConSesion(browser, p, "/");
  await expect(menu(suya.pagina)).toBeVisible();
  expect((await suya.contexto.request.get("/api/me")).status()).toBe(200);

  const pagina = await paginaAdmin(browser);
  const { ficha, f } = await abrirFormulario(pagina, p.nombre);
  await grupo(f, "Activado").getByLabel("No").check();
  await guardar(f).click();
  await expect(confirmacion(pagina)).toContainText(
    `¿Desactivar a ${p.nombre}? Se cerrarán sus sesiones abiertas y no podrá entrar en la Lanzadera hasta que se la reactive.`,
  );
  await expect(noConfirmar(pagina)).toBeFocused();
  await siConfirmar(pagina).click();
  await expect(f).toHaveCount(0);

  expect(crudo(p.email)).toBe("No|0");
  expect(
    sql(
      `SELECT (fechabloqueo IS NOT NULL)::text || '|' || (fechabaja IS NULL)::text FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${p.email}'`,
    ),
  ).toBe("true|true");
  await expect(dato(ficha, "Activado")).toHaveText(/^Bloqueada desde el \d\d\/\d\d\/\d{4}$/);
  await expect(fila(pagina, p.nombre)).toContainText("Desactivada");
  // Su sesión abierta se cierra y no puede volver a entrar.
  expect((await suya.contexto.request.get("/api/me")).status()).toBe(401);
  await suya.pagina.reload();
  await expect(paginaDeAcceso(suya.pagina)).toBeVisible();
  const sin = await anonimo();
  const intento = await sin.post("/api/auth/login", {
    data: { email: p.email, password: p.password },
  });
  expect(intento.status()).toBe(401);

  // Reactivar: vuelve a entrar y la fecha de bloqueo desaparece.
  const reactivar = await modificar(pagina, ficha, p.nombre);
  await grupo(reactivar, "Activado").getByLabel("Sí").check();
  await guardar(reactivar).click();
  await expect(confirmacion(pagina)).toContainText(
    `¿Reactivar a ${p.nombre}? Podrá volver a entrar en la Lanzadera y usar las aplicaciones en las que tenga permisos.`,
  );
  await siConfirmar(pagina).click();
  await expect(reactivar).toHaveCount(0);
  expect(crudo(p.email)).toBe("No|-1");
  expect(
    sql(
      `SELECT (fechabloqueo IS NULL)::text FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${p.email}'`,
    ),
  ).toBe("true");
  await expect(fila(pagina, p.nombre)).not.toContainText("Desactivada");
  const vuelve = await anonimo();
  expect(
    (
      await vuelve.post("/api/auth/login", { data: { email: p.email, password: p.password } })
    ).status(),
  ).toBe(204);

  // Con fecha de baja, el servidor no la reactiva sin la confirmación que la enseña (UAT-103).
  const r = await guardarApi(quien, q.id, { activado: true });
  expect(r.status()).toBe(409);
  expect((await r.json()).error).toBe(CON_BAJA);
  expect(
    sql(
      `SELECT to_char(fechabaja, 'YYYY-MM-DD') || '|' || activado FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${q.email}'`,
    ),
  ).toBe("2029-03-15|0");
  await quien.dispose();
});

caso("UAT-103", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba103");
  modificarFila(
    p.email,
    "activado = 0, fechabaja = '2029-03-15 00:00:00', fechabloqueo = '2029-05-03 08:15:00'",
  );
  const acceso = () =>
    sql(
      `SELECT activado || '|' || coalesce(fechabaja::text, '') || '|' || coalesce(fechabloqueo::text, '') FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${p.email}'`,
    );
  const entrar = async () => {
    const sin = await anonimo();
    const r = await sin.post("/api/auth/login", { data: { email: p.email, password: p.password } });
    await sin.dispose();
    return r.status();
  };
  expect(await entrar()).toBe(401);

  const pagina = await paginaAdmin(browser);
  const { f } = await abrirFormulario(pagina, p.nombre);
  await expect(grupo(f, "Activado")).toHaveAccessibleDescription(
    "Tiene fecha de baja (15/03/2029): para reactivarla, marque «Sí» y guarde.",
  );
  await grupo(f, "Activado").getByLabel("Sí").check();
  await guardar(f).click();
  const d = confirmacion(pagina);
  for (const texto of [
    `¿Reactivar a ${p.nombre}?`,
    "Tiene fecha de baja: 15/03/2029.",
    "También está bloqueada desde el 03/05/2029",
    "volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones",
  ]) {
    await expect(d).toContainText(texto);
  }
  await expect(noConfirmar(pagina)).toBeFocused();
  for (const [ancho, alto] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    await expect(siConfirmar(pagina)).toBeInViewport({ ratio: 1 });
    expect(await sinDesbordar(pagina)).toBe(0);
    expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await captura(pagina, `UAT-103-confirmacion-${ancho}`);
  }
  await noConfirmar(pagina).click();
  expect(acceso()).toBe("0|2029-03-15 00:00:00|2029-05-03 08:15:00");

  // La fecha cambia con el formulario abierto: no se guarda, y la confirmación siguiente enseña la nueva.
  modificarFila(p.email, "fechabaja = '2029-04-01 00:00:00'");
  await guardar(f).click();
  await siConfirmar(pagina).click();
  await expect(f.getByText(CAMBIADOS)).toBeVisible();
  expect(acceso()).toBe("0|2029-04-01 00:00:00|2029-05-03 08:15:00");
  await expect(f.getByText("Tiene fecha de baja (01/04/2029)")).toBeVisible();
  await guardar(f).click();
  await expect(d).toContainText("Tiene fecha de baja: 01/04/2029.");
  await siConfirmar(pagina).click();
  await expect(f).toHaveCount(0);

  expect(acceso()).toBe("-1||");
  expect(
    JSON.parse(
      sql(
        `SELECT detalle->'anterior' FROM lanzadera.auditoria_administracion WHERE accion = 'persona_activada' AND sujeto_id = ${p.id}`,
      ),
    ),
  ).toEqual({
    activado: 0,
    fechabaja: "2029-04-01T00:00:00",
    fechabloqueo: "2029-05-03T08:15:00",
  });
  await captura(pagina, "UAT-103-reactivada-390");
  expect(await entrar()).toBe(204);
  await quien.dispose();
});

caso("UAT-40", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba68");
  const pagina = await paginaAdmin(browser);
  const { f } = await abrirFormulario(pagina, p.nombre);

  // Otra administradora cambia el teléfono antes de que se guarde.
  expect((await guardarApi(quien, p.id, { telefono: "900 000 068" })).status()).toBe(200);
  await campo(f, "Móvil").fill("600 000 068");
  await guardar(f).click();
  await expect(f.getByText(CAMBIADOS)).toBeVisible();
  await captura(pagina, "UAT-40-conflicto");
  // No se ha pisado lo del otro, y el formulario enseña lo que hay ahora.
  await expect(campo(f, "Teléfono")).toHaveValue("900 000 068");
  await expect(campo(f, "Móvil")).toHaveValue("");
  expect(await datosDe(quien, p.id)).toMatchObject({ telefono: "900 000 068", movil: null });

  // El servidor dice lo mismo a quien manda lo que ya no es lo guardado.
  const rancio = await quien.put(ruta(p.id), {
    data: {
      anterior: { ...(await datosDe(quien, p.id)), telefono: null },
      nuevo: { ...(await datosDe(quien, p.id)), movil: "600" },
    },
  });
  expect(rancio.status()).toBe(409);
  expect((await rancio.json()).error).toBe(CAMBIADOS);

  // Revisados los datos actuales, se puede guardar sobre ellos.
  await campo(f, "Móvil").fill("600 000 068");
  await guardar(f).click();
  await expect(f).toHaveCount(0);
  expect(await datosDe(quien, p.id)).toMatchObject({
    telefono: "900 000 068",
    movil: "600 000 068",
  });
  await quien.dispose();
});

caso("UAT-106", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba106");
  const pagina = await paginaAdmin(browser);
  const { f } = await abrirFormulario(pagina, p.nombre);
  await campo(f, "Teléfono").fill("900 000 106");

  await pagina.context().setOffline(true);
  await guardar(f).click();
  // `soft`: si no lo dice, interesa ver también si se envía solo.
  await expect
    .soft(f.getByText("No se han podido guardar los cambios. Inténtelo de nuevo."))
    .toBeVisible();
  // Al volver la conexión no se envía nada sin que la persona lo pida, y lo escrito sigue ahí.
  await pagina.context().setOffline(false);
  await pagina.waitForTimeout(2_000);
  expect(await datosDe(quien, p.id)).toMatchObject({ telefono: null });
  await expect(campo(f, "Teléfono")).toHaveValue("900 000 106");

  await guardar(f).click();
  await expect(f).toHaveCount(0);
  expect(await datosDe(quien, p.id)).toMatchObject({ telefono: "900 000 106" });
  await quien.dispose();
});

caso("UAT-41", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba69");
  const deAplicacion: Persona = JSON.parse(process.env.UAT_APLICACION ?? "{}");
  const antes = await datosDe(quien, p.id);
  const cuerpo = { anterior: antes, nuevo: { ...antes, telefono: "900 000 069" } };

  // Con sesión pero sin ser administradora global, también quien administra una aplicación.
  for (const persona of [p, deAplicacion]) {
    const cliente = await sesion(persona.email, persona.password);
    const ver = await cliente.get(ruta(p.id));
    expect(ver.status(), persona.nombre).toBe(403);
    expect(await ver.json()).toEqual({ error: SOLO_ADMINISTRADORAS });
    const poner = await cliente.put(ruta(p.id), { data: cuerpo });
    expect(poner.status(), persona.nombre).toBe(403);
    expect(await poner.json()).toEqual({ error: SOLO_ADMINISTRADORAS });
    await cliente.dispose();
  }
  // Sin sesión.
  const sin = await anonimo();
  expect((await sin.get(ruta(p.id))).status()).toBe(401);
  expect((await sin.put(ruta(p.id), { data: cuerpo })).status()).toBe(401);

  // La página no ofrece nada.
  const suya = await paginaConSesion(browser, p, "/admin/personas");
  await expect(suya.pagina.getByText("Solo para personas administradoras")).toBeVisible();
  await expect(suya.pagina.getByRole("button", { name: /^Ficha de/ })).toHaveCount(0);
  await expect(suya.pagina.getByRole("button", { name: "Modificar" })).toHaveCount(0);
  await captura(suya.pagina, "UAT-41");
  expect(await datosDe(quien, p.id)).toEqual(antes);
  await quien.dispose();
});

caso("UAT-42", async () => {
  const quien = await sesionAdmin();
  const y1 = await conAcceso(quien, "Persona Prueba75");
  const y2 = await conAcceso(quien, "Persona Prueba76");
  const activas = () =>
    sql(
      `SELECT count(*) FROM lanzadera_legacy.tbusuariosaplicaciones WHERE esadministrador = 'Sí' AND activado = -1`,
    );
  // Las demás administradoras se apartan mientras dura el caso y se devuelven al terminar.
  const apartadas = sql(
    `SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones WHERE esadministrador = 'Sí' AND activado = -1 AND correousuario NOT IN ('${y1.email}', '${y2.email}')`,
  )
    .split("\n")
    .filter(Boolean);
  expect(apartadas.length).toBeGreaterThan(0);
  const reponer = (y: Persona) =>
    modificarFila(y.email, "esadministrador = 'Sí', activado = -1, fechabloqueo = NULL");
  try {
    for (const cambio of [{ administrador: false }, { activado: false }] as Datos[]) {
      reponer(y1);
      reponer(y2);
      const [c1, c2] = [await sesion(y1.email, y1.password), await sesion(y2.email, y2.password)];
      const [d1, d2] = [await datosDe(c2, y1.id), await datosDe(c1, y2.id)];
      for (const correo of apartadas) modificarFila(correo, "activado = 0");
      expect(activas()).toBe("2");
      // Cada una intenta, a la vez, quitar la administración a la otra o desactivarla.
      const [a, b] = await Promise.all([
        c1.put(ruta(y2.id), { data: { anterior: d2, nuevo: { ...d2, ...cambio } } }),
        c2.put(ruta(y1.id), { data: { anterior: d1, nuevo: { ...d1, ...cambio } } }),
      ]);
      const estados = [a.status(), b.status()].sort();
      expect(estados[0], JSON.stringify(cambio)).toBe(200);
      expect([401, 403, 409]).toContain(estados[1]);
      expect(activas(), JSON.stringify(cambio)).toBe("1");
      for (const correo of apartadas) modificarFila(correo, "activado = -1");
      await c1.dispose();
      await c2.dispose();
    }
  } finally {
    for (const correo of apartadas) {
      sql(
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = -1 WHERE correousuario = '${correo}'`,
      );
    }
  }
  expect(Number(activas())).toBeGreaterThan(1);
  await quien.dispose();
});

type MedidaFila = {
  botones: number;
  lineas: number;
  fuera: string[];
  desborda: boolean;
  derechaBoton: number;
  derechaContenedor: number;
  separacion: number;
  alturaMinima: number;
};

/**
 * Mide las acciones de cada fila contra el cuadro visible del contenedor más cercano que recorta o desplaza, no
 * contra la pantalla: lo que ese contenedor tapa no se ve.
 */
const medirAcciones = (pagina: Page): Promise<MedidaFila[]> =>
  pagina.evaluate(() => {
    const recorta = (e: Element): HTMLElement | null => {
      for (let a = e.parentElement; a; a = a.parentElement) {
        const c = getComputedStyle(a);
        if (c.overflowX !== "visible" || c.overflowY !== "visible") return a;
      }
      return null;
    };
    return [...document.querySelectorAll("tbody tr")].flatMap((tr) => {
      const celda = tr.querySelector(".acciones");
      if (!celda) return [];
      const botones = [...celda.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
      const contenedor = recorta(celda);
      const caja = contenedor?.getBoundingClientRect();
      const limite =
        caja && contenedor
          ? caja.left + contenedor.clientLeft + contenedor.clientWidth
          : innerWidth;
      const fuera = [...celda.querySelectorAll("button, p")]
        .filter((e) => (e.textContent ?? "").trim() !== "" && !e.classList.contains("sr"))
        .filter((e) => e.getBoundingClientRect().right > limite + 0.5)
        .map((e) => (e.textContent ?? "").trim());
      let separacion = Number.POSITIVE_INFINITY;
      for (const [n, a] of botones.entries()) {
        for (const b of botones.slice(n + 1)) {
          const dx = Math.max(a.left - b.right, b.left - a.right);
          const dy = Math.max(a.top - b.bottom, b.top - a.bottom);
          separacion = Math.min(separacion, Math.max(dx, dy));
        }
      }
      return [
        {
          botones: botones.length,
          lineas: new Set(botones.map((b) => Math.round(b.top))).size,
          fuera,
          desborda: contenedor ? contenedor.scrollWidth > contenedor.clientWidth : false,
          derechaBoton: Math.max(...botones.map((b) => b.right)),
          derechaContenedor: limite,
          separacion,
          alturaMinima: Math.min(...botones.map((b) => b.height)),
        },
      ];
    });
  });

type MedidaPersona = {
  lineasNombre: number;
  lineasCorreo: number;
  alturaFila: number;
  conAviso: boolean;
  anchoCelda: number;
  anchoFila: number;
};

/** Cuántas líneas ocupan el nombre y el correo de cada persona (altura del texto entre su altura de línea). */
const medirPersonas = (pagina: Page): Promise<MedidaPersona[]> =>
  pagina.evaluate(() =>
    [...document.querySelectorAll("tbody tr")].map((tr) => {
      const lineas = (e: Element | null) => {
        if (!e) return 0;
        const alto = getComputedStyle(e).lineHeight;
        const linea =
          alto === "normal"
            ? Number.parseFloat(getComputedStyle(e).fontSize) * 1.2
            : Number.parseFloat(alto);
        return Math.round(e.getBoundingClientRect().height / linea);
      };
      const celda = tr.querySelector('td[data-l="Persona"]');
      return {
        lineasNombre: lineas(tr.querySelector(".nm2 b")),
        lineasCorreo: lineas(tr.querySelector(".nm2 small")),
        alturaFila: tr.getBoundingClientRect().height,
        conAviso: tr.querySelector(".acciones .nobar") !== null,
        anchoCelda: celda?.getBoundingClientRect().width ?? 0,
        anchoFila: tr.getBoundingClientRect().width,
      };
    }),
  );

caso("UAT-43", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba77");
  const pagina = await paginaAdmin(browser);
  const sobra = () =>
    pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  await expect(
    pagina.getByText("Desde aquí puede buscar personas, ver y modificar su ficha"),
  ).toBeVisible();
  await expect(fila(pagina, p.nombre)).toBeVisible();

  // Pantallas anchas: nada de las acciones queda tapado por el contenedor de la tabla; a 1280 y 1440, en una línea.
  for (const ancho of [1024, 1200, 1279, 1280, 1440]) {
    await pagina.setViewportSize({ width: ancho, height: 900 });
    await expect
      .poll(async () => {
        const filas = await medirAcciones(pagina);
        return {
          filas: filas.length > 0,
          tapado: filas.flatMap((m) => m.fuera),
          desborda: filas.some((m) => m.desborda),
          // A 1024 se admite en dos líneas; recortar, nunca.
          unaLinea: ancho < 1280 || filas.every((m) => m.lineas === 1),
          pagina: await sobra(),
        };
      }, `ancho ${ancho}`)
      .toEqual({ filas: true, tapado: [], desborda: false, unaLinea: true, pagina: 0 });
    if (ancho >= 1280) {
      // Nombre y correo (33 caracteres, como los de los datos de prueba) en una línea, y filas bajas.
      await expect
        .poll(async () => {
          const personas = await medirPersonas(pagina);
          return {
            nombres: personas.every((m) => m.lineasNombre === 1),
            correos: personas.every((m) => m.lineasCorreo === 1),
            bajas: personas.filter((m) => !m.conAviso).every((m) => m.alturaFila <= 80),
          };
        }, `personas a ${ancho}`)
        .toEqual({ nombres: true, correos: true, bajas: true });
      const personas = await medirPersonas(pagina);
      console.log(
        `MEDIDA ${ancho}: altura máxima de fila sin aviso ${Math.max(...personas.filter((m) => !m.conAviso).map((m) => m.alturaFila)).toFixed(1)}`,
      );
    }
    const filas = await medirAcciones(pagina);
    const ultima = filas.reduce((a, b) => (b.derechaBoton > a.derechaBoton ? b : a));
    console.log(
      `MEDIDA ${ancho}: borde derecho del último botón ${ultima.derechaBoton.toFixed(1)}, del contenedor ${ultima.derechaContenedor.toFixed(1)}`,
    );
    if (ancho === 1280) await captura(pagina, "UAT-43-personas-1280");
  }

  // Textos cortos; el nombre accesible empieza por el texto visible y lleva a la persona.
  await pagina.setViewportSize({ width: 1280, height: 900 });
  const suya = fila(pagina, p.nombre);
  for (const [visible, accesible] of [
    ["Ficha", `Ficha de ${p.nombre}`],
    ["Permisos", `Permisos de ${p.nombre}`],
    ["Enlace de acceso", `Enlace de acceso de ${p.nombre}`],
    ["Ver como", `Ver como ${p.nombre}`],
  ]) {
    const boton = suya.getByRole("button", { name: accesible, exact: true });
    await expect(boton).toBeVisible();
    await expect(boton).toContainText(visible as string);
  }
  // Una sola frase de solo lectura, fuera de las filas, a la que apuntan todos los «Ver como».
  await expect(suya.getByText("Solo lectura")).toHaveCount(0);
  const aviso = suya.getByRole("button", { name: `Ver como ${p.nombre}`, exact: true });
  const id = await aviso.getAttribute("aria-describedby");
  expect(id).toBeTruthy();
  await expect(pagina.locator(`#${id}`)).toHaveCount(1);
  await expect(pagina.locator(`#${id}`)).toContainText("solo lectura");
  await expect(aviso).toHaveAccessibleDescription(/solo lectura/);
  // Quien no se puede suplantar: el motivo, corto y en una línea, junto al botón desactivado.
  const admin1 = fila(pagina, "Persona Prueba01");
  const desactivado = admin1.getByRole("button", {
    name: "Ver como Persona Prueba01",
    exact: true,
  });
  await expect(desactivado).toHaveAttribute("aria-disabled", "true");
  const motivo = admin1.getByText("No disponible: es administrador global");
  await expect(motivo).toBeVisible();
  await expect(desactivado).toHaveAccessibleDescription("No disponible: es administrador global");
  expect(await motivo.evaluate((e) => e.getClientRects().length)).toBe(1);
  await captura(pagina, "UAT-43-motivo-1280");

  const { f } = await abrirFormulario(pagina, p.nombre);
  await captura(pagina, "UAT-43-formulario-1280");
  await f.getByRole("button", { name: "Cancelar" }).click();
  await pagina.keyboard.press("Escape");

  // Pantalla estrecha: los botones en filas que se parten, separados y con altura táctil, sin desbordar.
  await pagina.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () => {
      const filas = await medirAcciones(pagina);
      return {
        tapado: filas.flatMap((m) => m.fuera),
        desborda: filas.some((m) => m.desborda),
        separados: filas.every((m) => m.separacion >= 7.5),
        altos: filas.every((m) => m.alturaMinima >= 39.5),
        pagina: await sobra(),
      };
    })
    .toEqual({ tapado: [], desborda: false, separados: true, altos: true, pagina: 0 });
  const estrecha = await medirAcciones(pagina);
  const mayor = estrecha.reduce((a, b) => (b.derechaBoton > a.derechaBoton ? b : a));
  console.log(
    `MEDIDA 390: borde derecho del último botón ${mayor.derechaBoton.toFixed(1)}, del contenedor ${mayor.derechaContenedor.toFixed(1)}; líneas por fila ${Math.max(...estrecha.map((m) => m.lineas))}`,
  );
  // El bloque de la persona usa todo el ancho de la fila.
  const anchas = await medirPersonas(pagina);
  expect(anchas.every((m) => m.anchoCelda >= m.anchoFila - 20)).toBe(true);
  expect(anchas.every((m) => m.lineasCorreo === 1)).toBe(true);
  await captura(pagina, "UAT-43-personas-390");
  await pagina.getByLabel("Buscar por nombre").fill("prueba77");
  await expect(lista(pagina).locator("tbody tr")).toHaveCount(1);
  expect(await sobra()).toBe(0);
  await captura(pagina, "UAT-43-busqueda-390");
  const movil = await abrirFormulario(pagina, p.nombre);
  expect(await sobra()).toBe(0);
  expect(await movil.f.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await captura(pagina, "UAT-43-formulario-390");
  await quien.dispose();
});

caso("UAT-50", async ({ browser }) => {
  const quien = await sesionAdmin();
  const AVISO_ACCESS =
    "Mientras se siga usando la Lanzadera de Access, esta persona podría seguir entrando en ella desde algunos equipos";
  const p = await conAcceso(quien, "Persona Prueba78");
  const pagina = await paginaAdmin(browser);

  // Desactivar avisa de Access; reactivar no.
  const { ficha, f } = await abrirFormulario(pagina, p.nombre);
  await grupo(f, "Activado").getByLabel("No").check();
  await guardar(f).click();
  await expect(confirmacion(pagina)).toContainText(AVISO_ACCESS);
  await captura(pagina, "UAT-50-aviso-access");
  await siConfirmar(pagina).click();
  await expect(f).toHaveCount(0);
  expect(crudo(p.email)).toBe("No|0");
  const reactivar = await modificar(pagina, ficha, p.nombre);
  await grupo(reactivar, "Activado").getByLabel("Sí").check();
  await guardar(reactivar).click();
  await expect(confirmacion(pagina)).toContainText("¿Reactivar a");
  await expect(confirmacion(pagina)).not.toContainText("Lanzadera de Access");
  await siConfirmar(pagina).click();
  await expect(reactivar).toHaveCount(0);
  await ficha.getByRole("button", { name: "Cerrar" }).last().click();

  // Access la bloquea escribiendo la fecha y deja «activado» a -1.
  const q = await conAcceso(quien, "Persona Prueba79");
  modificarFila(q.email, "activado = -1, fechabloqueo = '2029-05-03 08:15:00'");
  expect(crudo(q.email)).toBe("No|-1");
  const anonima = await anonimo();
  const entrar = () =>
    anonima.post("/api/auth/login", { data: { email: q.email, password: q.password } });
  expect((await entrar()).status()).toBe(401);

  await pagina.reload();
  await expect(fila(pagina, q.nombre)).toContainText("Desactivada");
  const abierta = await abrirFicha(pagina, q.nombre);
  // La ficha dice lo mismo que la lista, y conserva la fila de la fecha de bloqueo.
  await expect(dato(abierta, "Activado")).toHaveText("Bloqueada desde el 03/05/2029");
  await expect(dato(abierta, "Fecha de bloqueo")).toHaveText("03/05/2029");
  await captura(pagina, "UAT-50-ficha-bloqueada");
  await abierta.getByRole("button", { name: "Cerrar" }).last().click();

  // El aviso está arriba del formulario y a la vista al abrirlo, con pantalla ancha y estrecha.
  const dentro = async (aviso: Locator, f: Locator) => {
    const cuerpo = f.locator(".db");
    const [a, c] = [await aviso.boundingBox(), await cuerpo.boundingBox()];
    const visible = pagina.viewportSize()?.height ?? 0;
    expect(a && c, "el aviso y el cuerpo tienen caja").toBeTruthy();
    if (!a || !c) return;
    expect(a.y).toBeGreaterThanOrEqual(c.y - 0.5);
    expect(a.y + a.height).toBeLessThanOrEqual(Math.min(c.y + c.height, visible) + 0.5);
  };
  for (const [ancho, alto] of [
    [1280, 900],
    [390, 844],
  ]) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    const abre = await abrirFormulario(pagina, q.nombre);
    const aviso = abre.f.getByRole("alert").filter({ hasText: "Bloqueada desde el 03/05/2029" });
    await expect(aviso).toBeVisible();
    await dentro(aviso, abre.f);
    // Está antes del primer campo.
    const [y1, y2] = [
      (await aviso.boundingBox())?.y ?? Number.POSITIVE_INFINITY,
      (await campo(abre.f, "Correo electrónico").boundingBox())?.y ?? 0,
    ];
    expect(y1).toBeLessThan(y2);
    await captura(pagina, `UAT-50-bloqueada-${ancho}`);
    await abre.f.getByRole("button", { name: "Cancelar" }).click();
    await abre.ficha.getByRole("button", { name: "Cerrar" }).last().click();
  }
  await pagina.setViewportSize({ width: 1280, height: 900 });
  const bloqueada = await abrirFormulario(pagina, q.nombre);
  const activado = grupo(bloqueada.f, "Activado");
  await expect(activado.getByLabel("No")).toBeChecked();
  // El grupo remite a un texto corto, sin repetir el aviso.
  await expect(activado).toHaveAccessibleDescription(/marque «Sí» y guarde para desbloquearla/i);
  await expect(guardar(bloqueada.f)).toBeDisabled();

  await activado.getByLabel("Sí").check();
  await expect(guardar(bloqueada.f)).toBeEnabled();
  await guardar(bloqueada.f).click();
  await expect(confirmacion(pagina)).toContainText(`¿Reactivar a ${q.nombre}?`);
  await expect(noConfirmar(pagina)).toBeFocused();
  await siConfirmar(pagina).click();
  await expect(bloqueada.f).toHaveCount(0);
  // Activada con el valor de Access y sin fecha de bloqueo, y ya puede entrar.
  expect(crudo(q.email)).toBe("No|-1");
  expect(
    sql(
      `SELECT (fechabloqueo IS NULL)::text FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${q.email}'`,
    ),
  ).toBe("true");
  expect((await entrar()).status()).toBe(204);

  // Con fecha de baja no se desbloquea sin la confirmación que la enseña.
  const r = await conAcceso(quien, "Persona Prueba80");
  modificarFila(
    r.email,
    "activado = -1, fechabloqueo = '2029-05-03 08:15:00', fechabaja = '2029-06-01 00:00:00'",
  );
  const rb = await guardarApi(quien, r.id, { activado: true });
  expect(rb.status()).toBe(409);
  expect((await rb.json()).error).toBe(CON_BAJA);
  await quien.dispose();
});

caso("UAT-108", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba108");
  const casilla = (f: Locator) =>
    f.getByRole("checkbox", { name: "Contraseña: nunca caduca", exact: true });
  const guardada = () =>
    sql(
      `SELECT passwordnuncacaduca FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${p.email}'`,
    );
  const suya = await paginaConSesion(browser, p, "/perfil");
  const pagina = await paginaAdmin(browser);
  for (const [ancho, alto] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    await pagina.setViewportSize({ width: ancho, height: alto });
    const foto = async (paso: string, d: Locator) => {
      expect(await sinDesbordar(pagina), `${paso} ${ancho}`).toBe(0);
      expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), `${paso} ${ancho}`).toBe(0);
      await captura(pagina, `UAT-108-${paso}-${ancho}`);
    };
    const ficha = await abrirFicha(pagina, p.nombre);
    const valor = dato(ficha, "Contraseña: nunca caduca");
    await expect(valor).toHaveText("No");
    await valor.scrollIntoViewIfNeeded();
    await foto("ver", ficha);

    const marcar = await modificar(pagina, ficha, p.nombre);
    await expect(casilla(marcar)).not.toBeChecked();
    await expect(casilla(marcar)).toHaveAccessibleDescription(
      "Vale para las dos Lanzaderas, la web y la de Access: si está marcada, la contraseña no caduca en ninguna.",
    );
    await casilla(marcar).check();
    await foto("marcar", marcar);
    await guardar(marcar).click();
    await expect(marcar).toHaveCount(0);
    await expect(valor).toHaveText("Sí");
    expect(guardada()).toBe("-1");
    const aviso = ficha.getByText("Datos guardados.");
    await aviso.scrollIntoViewIfNeeded();
    const abajo = await aviso.evaluate((e) => e.getBoundingClientRect().bottom);
    const primera = ficha.locator("dt").first();
    expect(await primera.evaluate((e) => e.getBoundingClientRect().top)).toBe(abajo + 12);
    await foto("guardar", ficha);
    await suya.pagina.reload();
    await expect(dato(suya.pagina.getByRole("main"), "Contraseña: nunca caduca")).toHaveText("Sí");

    const quitar = await modificar(pagina, ficha, p.nombre);
    await casilla(quitar).uncheck();
    await foto("desmarcar", quitar);
    await guardar(quitar).click();
    await expect(quitar).toHaveCount(0);
    await expect(valor).toHaveText("No");
    expect(guardada()).toBe("0");

    // Otra administradora la marca con el formulario abierto: no se pisa y se enseña lo que hay ahora.
    const f = await modificar(pagina, ficha, p.nombre);
    expect((await guardarApi(quien, p.id, { nuncaCaduca: true })).status()).toBe(200);
    await campo(f, "Teléfono").fill("900 000 108");
    await guardar(f).click();
    await expect(f.getByText(CAMBIADOS)).toBeVisible();
    await expect(casilla(f)).toBeChecked();
    await expect(campo(f, "Teléfono")).toHaveValue("");
    await f.getByText(CAMBIADOS).scrollIntoViewIfNeeded();
    await foto("conflicto", f);
    expect(guardada()).toBe("-1");
    await casilla(f).uncheck();
    await guardar(f).click();
    await expect(f).toHaveCount(0);
    expect(guardada()).toBe("0");
    await ficha.getByRole("button", { name: "Cerrar" }).last().click();
  }
  await quien.dispose();
});

const dialogoDeAlta = (p: Page) => p.getByRole("dialog", { name: "Registrar a una persona" });
const aplicacionEnAlta = (d: Locator, nombre: string) =>
  d.locator("details.perm-app").filter({ hasText: nombre });
/** Despliega una aplicación en el diálogo de alta y marca esos permisos. */
async function marcarEnAlta(d: Locator, aplicacion: string, ...permisos: string[]) {
  const bloque = aplicacionEnAlta(d, aplicacion);
  await bloque.locator("summary").click();
  for (const permiso of permisos) await bloque.getByLabel(permiso, { exact: true }).check();
}
/** Los enlaces de «Sus aplicaciones» que son aplicaciones: sin «Inicio», que lleva cualquier persona. */
const aplicacionesDe = (p: Page) =>
  aplicacionesAbiertas(p).getByRole("link").filter({ hasNotText: "Inicio" });
const SIN_PERMISOS = "Sin permisos, podrá entrar en la Lanzadera pero no abrir ninguna aplicación.";
const sinDesbordar = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Con el diálogo del enlace abierto tras registrar, lo crea y deja elegida la contraseña de la persona. */
async function elegirContrasenaDesdeElEnlace(pagina: Page, p: { nombre: string; email: string }) {
  const d = pagina.getByRole("dialog", { name: `Enlace de acceso para ${p.nombre}` });
  await expect(d).toBeVisible();
  await d.getByRole("button", { name: "Crear enlace" }).click();
  const direccion = await d.getByLabel("Dirección del enlace").inputValue();
  const token = direccion.split("#")[1] ?? "";
  expect(token.length).toBeGreaterThan(20);
  const password = claveNueva();
  const sin = await anonimo();
  expect((await sin.post("/api/acceso", { data: { token, password } })).status()).toBe(204);
  await d.getByRole("button", { name: "Cerrar" }).last().click();
  return password;
}

caso("UAT-51", async ({ browser }) => {
  const quien = await sesionAdmin();
  const pagina = await paginaAdmin(browser);
  const correo = correoNuevo();
  const nombre = "Persona Prueba81";
  await pagina.getByRole("button", { name: "Registrar a una persona" }).click();
  const d = dialogoDeAlta(pagina);
  await expect(d.getByText(SIN_PERMISOS)).toBeVisible();
  await d.getByLabel("Correo electrónico").fill(correo);
  await d.getByLabel("Nombre y apellidos").fill(nombre);
  await campo(d, "Matrícula").fill("M-0081");
  await campo(d, "Usuario de red").fill("uprueba81");
  await campo(d, "Teléfono").fill("900 000 081");
  await campo(d, "Móvil").fill("600 000 081");
  await d.getByLabel("Responsable").selectOption({ label: "Persona Prueba01 (uprueba01)" });
  await marcarEnAlta(d, "Expedientes", "Técnico");
  await marcarEnAlta(d, "No Conformidades", "Calidad", "Economía");
  await expect(d.getByText("Se darán permisos en 2 aplicaciones.")).toBeVisible();
  await expect(d.getByText(SIN_PERMISOS)).toHaveCount(0);
  await captura(pagina, "UAT-51-registro-1280");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();

  const password = await elegirContrasenaDesdeElEnlace(pagina, { nombre, email: correo });
  const id = (await personas(quien)).find((x) => x.email === correo)?.id ?? 0;
  expect(id).toBeGreaterThan(0);
  expect(await datosDe(quien, id)).toMatchObject({
    nombre,
    matricula: "M-0081",
    usuarioRed: "uprueba81",
    telefono: "900 000 081",
    movil: "600 000 081",
    responsable: "uprueba01",
    administrador: false,
    activado: true,
  });
  expect(
    sql(
      `SELECT string_agg(idaplicacion::text, ',' ORDER BY idaplicacion) FROM lanzadera_legacy.tbusuariosaplicacionespermisos WHERE correousuario = '${correo}'`,
    ),
  ).toBe(`${APLICACION.noConformidades},${APLICACION.expedientes}`);

  // La persona entra y ve exactamente esas aplicaciones.
  const suya = await entrarPorLaPagina(browser, { email: correo, password });
  await expect(aplicacionesDe(suya.pagina)).toHaveCount(2);
  await expect(
    aplicacionesAbiertas(suya.pagina).getByRole("link", { name: /Expedientes/ }),
  ).toBeVisible();
  await expect(
    aplicacionesAbiertas(suya.pagina).getByRole("link", { name: /No Conformidades/ }),
  ).toBeVisible();
  await expect(
    aplicacionesCerradas(suya.pagina).locator("li").filter({ hasText: "Condor" }),
  ).toContainText("Sin acceso");
  await quien.dispose();
});

caso("UAT-52", async ({ browser }) => {
  const quien = await sesionAdmin();
  const pagina = await paginaAdmin(browser);
  const correo = correoNuevo();
  const nombre = "Persona Prueba82";
  await pagina.getByRole("button", { name: "Registrar a una persona" }).click();
  const d = dialogoDeAlta(pagina);
  await d.getByLabel("Correo electrónico").fill(correo);
  await d.getByLabel("Nombre y apellidos").fill(nombre);
  await campo(d, "Matrícula").fill("M-0082");
  await campo(d, "Usuario de red").fill("uprueba82");
  await expect(d.getByText(SIN_PERMISOS)).toBeVisible();
  await captura(pagina, "UAT-52-sin-permisos");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  const password = await elegirContrasenaDesdeElEnlace(pagina, { nombre, email: correo });
  const id = (await personas(quien)).find((x) => x.email === correo)?.id ?? 0;
  expect(await datosDe(quien, id)).toMatchObject({
    nombre,
    matricula: "M-0082",
    usuarioRed: "uprueba82",
  });
  const suya = await entrarPorLaPagina(browser, { email: correo, password });
  await expect(aplicacionesDe(suya.pagina)).toHaveCount(0);
  await quien.dispose();
});

caso("UAT-53", async ({ browser }) => {
  const quien = await sesionAdmin();
  const otra = await conAcceso(quien, "Persona Prueba83");
  modificarFila(otra.email, "matricula = 'M-0083', usuariored = 'uprueba83'");
  const antes = (await personas(quien)).length;
  const pagina = await paginaAdmin(browser);
  const correo = correoNuevo();
  await pagina.getByRole("button", { name: "Registrar a una persona" }).click();
  const d = dialogoDeAlta(pagina);
  await d.getByLabel("Correo electrónico").fill(correo);
  await d.getByLabel("Nombre y apellidos").fill("Persona Prueba84");
  await campo(d, "Usuario de red").fill(" UPRUEBA83 ");
  await campo(d, "Matrícula").fill("M-0084");
  await campo(d, "Teléfono").fill("900 000 084");
  await marcarEnAlta(d, "Expedientes", "Técnico");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();

  const error = d.getByText("Ya hay otra persona con ese usuario de red.");
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(campo(d, "Usuario de red")).toBeFocused();
  await expect(campo(d, "Usuario de red")).toHaveAttribute("aria-invalid", "true");
  // El mensaje no dice de quién es el usuario de red.
  await expect(d.locator("p.err")).toHaveText(["Ya hay otra persona con ese usuario de red."]);
  // El nombre de otra persona, con otras mayúsculas y espacios, también se rechaza junto a su campo.
  await campo(d, "Usuario de red").fill("uprueba84");
  await d.getByLabel("Nombre y apellidos").fill(" PERSONA prueba83 ");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(d.locator("p.err")).toHaveText(["Ya hay otra persona con ese nombre."]);
  await expect(d.getByLabel("Nombre y apellidos")).toBeFocused();
  await expect(d.getByLabel("Nombre y apellidos")).toHaveAttribute("aria-invalid", "true");
  await captura(pagina, "UAT-53-nombre-repetido");
  // Se conserva lo escrito, incluidos los permisos marcados.
  await expect(campo(d, "Teléfono")).toHaveValue("900 000 084");
  await expect(d.getByText("Se darán permisos en 1 aplicación.")).toBeVisible();
  await captura(pagina, "UAT-53-repetido");
  expect((await personas(quien)).length).toBe(antes);
  expect(
    sql(
      `SELECT count(*) FROM lanzadera_legacy.tbusuariosaplicaciones WHERE lower(correousuario) = '${correo}'`,
    ),
  ).toBe("0");
  expect(
    sql(
      `SELECT count(*) FROM lanzadera_legacy.tbusuariosaplicacionespermisos WHERE correousuario = '${correo}'`,
    ),
  ).toBe("0");
  expect(sql(`SELECT count(*) FROM lanzadera.usuarios WHERE email = '${correo}'`)).toBe("0");

  // Corregido, se registra.
  await d.getByLabel("Nombre y apellidos").fill("Persona Prueba84");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(
    pagina.getByRole("dialog", { name: "Enlace de acceso para Persona Prueba84" }),
  ).toBeVisible();
  expect((await personas(quien)).length).toBe(antes + 1);
  await pagina.keyboard.press("Escape");

  // La ayuda de «Modificar» explica cómo cambiar un correo.
  const { f } = await abrirFormulario(pagina, otra.nombre);
  await expect(
    f.getByText(
      "Para cambiarlo, registre la cuenta nueva y desactive la anterior; los permisos hay que darlos de nuevo.",
    ),
  ).toBeVisible();
  await quien.dispose();
});

caso("UAT-54", async ({ browser }) => {
  const quien = await sesionAdmin();
  const otra = await conAcceso(quien, "Persona Prueba85");
  expect((await guardarApi(quien, otra.id, { matricula: "M-0085" })).status()).toBe(200);
  const pagina = await paginaAdmin(browser);
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.getByRole("button", { name: "Registrar a una persona" }).click();
  const d = dialogoDeAlta(pagina);
  await expect(d).toBeVisible();
  expect(await sinDesbordar(pagina)).toBe(0);
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(d.getByRole("button", { name: "Registrar", exact: true })).toBeInViewport();
  // Los permisos van plegados, una aplicación por bloque.
  const bloques = d.locator("details.perm-app");
  expect(await bloques.count()).toBeGreaterThanOrEqual(10);
  await expect(bloques.locator("[open]")).toHaveCount(0);
  // El cuerpo se desplaza y los botones siguen a la vista.
  const cuerpo = d.locator(".db");
  expect(await cuerpo.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  await cuerpo.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await expect(d.getByRole("button", { name: "Registrar", exact: true })).toBeInViewport();
  await captura(pagina, "UAT-54-registro-390");

  // Un error lleva el foco al campo, que queda a la vista.
  await cuerpo.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await d.getByLabel("Correo electrónico").fill(correoNuevo());
  await d.getByLabel("Nombre y apellidos").fill("Persona Prueba86");
  await campo(d, "Matrícula").fill("m-0085");
  await campo(d, "Usuario de red").fill("uprueba86");
  await d.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(d.getByText("Ya hay otra persona con esa matrícula.")).toBeVisible();
  await expect(campo(d, "Matrícula")).toBeFocused();
  await expect(campo(d, "Matrícula")).toBeInViewport();
  expect(await sinDesbordar(pagina)).toBe(0);
  await captura(pagina, "UAT-54-error-390");
  await quien.dispose();
});
