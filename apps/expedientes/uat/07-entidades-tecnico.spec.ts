import type { Locator, Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion } from "./desarrollo";

/*
 * Alta de un usuario técnico desde el «+» de Responsables (EXP-104, casos U43-U49). La preparación crea los usuarios
 * de la Lanzadera que necesitan los casos (uat/datos/preparacion-ficha-tecnico.sql, idempotente).
 */

const EXPEDIENTE = 120;

test.beforeAll(() => {
  aplicarPreparacion("preparacion-ficha-tecnico.sql");
});

/** El grupo Responsables de la pestaña Entidades. */
const responsables = (page: Page) =>
  page
    .getByRole("tabpanel")
    .locator(".fi-grupo")
    .filter({ has: page.getByRole("heading", { name: /^Responsables \d+$/ }) });

const personas = (grupo: Locator) => grupo.getByLabel("Persona");

async function abrirEntidades(page: Page, cuenta: "tramitadora2" | "tecnico" = "tramitadora2") {
  await iniciarSesion(page, cuenta);
  await abrirFicha(page, EXPEDIENTE, "entidades");
  return responsables(page);
}

/** Espera a que el desplegable «Persona» tenga sus opciones y devuelve cuántas hay. */
async function opcionesDePersona(grupo: Locator) {
  const opciones = personas(grupo).locator("option");
  await expect.poll(() => opciones.count()).toBeGreaterThan(1);
  return opciones.count();
}

async function abrirAlta(page: Page, grupo: Locator) {
  await grupo.getByRole("button", { name: "Nuevo técnico" }).click();
  const ventana = page.getByRole("dialog", { name: "Nuevo usuario técnico" });
  await expect(ventana).toBeVisible();
  return ventana;
}

async function rellenar(
  ventana: Locator,
  datos: { nombre?: string; correo?: string; matricula?: string },
) {
  if (datos.nombre !== undefined)
    await ventana.getByLabel("Nombre", { exact: true }).fill(datos.nombre);
  if (datos.correo !== undefined)
    await ventana.getByLabel("Correo", { exact: true }).fill(datos.correo);
  if (datos.matricula !== undefined) {
    await ventana.getByLabel("Matrícula", { exact: true }).fill(datos.matricula);
  }
}

const guardar = (ventana: Locator) => ventana.getByRole("button", { name: "Guardar" }).click();

test(`${titulo("U43")} [EXP-104/dar-de-alta-un-usuario-tecnico-nuevo] [EXP-164/alta-desde-responsables]`, async ({
  page,
}) => {
  const grupo = await abrirEntidades(page);
  const filas = grupo.locator("tbody tr");
  const antes = await filas.count();
  await opcionesDePersona(grupo);

  const ventana = await abrirAlta(page, grupo);
  await expect(
    ventana.getByText("Opcional. Si se deja vacía se asigna una matrícula T-AUT-XXX automática."),
  ).toBeVisible();
  await rellenar(ventana, {
    nombre: "Uat Técnica Nueva",
    correo: "Uat.Nueva@Telefonica.com",
    matricula: "UAT-N01",
  });
  await foto(page, "U43", "ventana-rellena");
  await guardar(ventana);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "Usuario técnico registrado. Marque sus opciones y pulse «Añadir responsable».",
  );
  await expect(personas(grupo).locator("option:checked")).toHaveText("Uat Técnica Nueva");
  await foto(page, "U43", "persona-elegida-sin-matricula-asignada");

  await grupo.getByRole("button", { name: "Añadir responsable" }).click();
  await expect(page.getByRole("status")).toContainText("Responsable añadido.");
  await expect(filas).toHaveCount(antes + 1);
  await expect(filas.filter({ hasText: "Uat Técnica Nueva" })).toHaveCount(1);
  await foto(page, "U43", "responsable-anadido");

  await grupo.getByRole("button", { name: "Quitar a Uat Técnica Nueva" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Responsable quitado.");
  await expect(filas).toHaveCount(antes);
  await foto(page, "U43", "responsable-quitado");
});

test(titulo("U44"), async ({ page }) => {
  const grupo = await abrirEntidades(page);
  await opcionesDePersona(grupo);
  const ventana = await abrirAlta(page, grupo);
  await rellenar(ventana, {
    nombre: "Uat Técnica Sin Matrícula",
    correo: "uat.sinmatricula@telefonica.com",
  });
  await guardar(ventana);

  const aviso = page.getByRole("dialog", { name: "Matrícula asignada" });
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText("Se ha asignado la matrícula T-AUT-042");
  await foto(page, "U44", "matricula-asignada");
  await aviso.getByRole("button", { name: "Aceptar" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(personas(grupo).locator("option:checked")).toHaveText("Uat Técnica Sin Matrícula");
  await foto(page, "U44", "persona-elegida");
});

test(titulo("U45"), async ({ page }) => {
  const grupo = await abrirEntidades(page);
  const antes = await opcionesDePersona(grupo);
  const ventana = await abrirAlta(page, grupo);
  const error = ventana.getByRole("alert");

  await guardar(ventana);
  await expect(error).toHaveText("Ha de indicar el nombre");
  await foto(page, "U45", "nombre-vacio");

  await rellenar(ventana, { nombre: "Uat Sin Correo" });
  await guardar(ventana);
  await expect(error).toHaveText("Ha de indicar el correo");
  await foto(page, "U45", "correo-vacio");

  await rellenar(ventana, { correo: "alguien@otro.example" });
  await guardar(ventana);
  await expect(error).toHaveText("Ha de indicar el correo con formato válido");
  await expect(ventana.getByLabel("Nombre", { exact: true })).toHaveValue("Uat Sin Correo");
  await foto(page, "U45", "correo-con-formato-no-valido");

  await ventana.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await personas(grupo).locator("option").count()).toBe(antes);
  await foto(page, "U45", "sin-personas-nuevas");
});

test(titulo("U46"), async ({ page }) => {
  const grupo = await abrirEntidades(page);
  const antes = await opcionesDePersona(grupo);
  const ventana = await abrirAlta(page, grupo);
  const error = ventana.getByRole("alert");

  await rellenar(ventana, {
    nombre: "Uat Técnica Repetida",
    correo: "uat.rep.uno@telefonica.com",
    matricula: "UAT-N99",
  });
  await guardar(ventana);
  await expect(error).toHaveText("Ya existe en la base de datos un nombre idéntico");
  await foto(page, "U46", "nombre-repetido");

  await rellenar(ventana, { nombre: "Uat Distinto Uno", matricula: "UAT-REP" });
  await guardar(ventana);
  await expect(error).toHaveText("Ya existe en la base de datos una Matricula idéntica");
  await foto(page, "U46", "matricula-repetida");

  await rellenar(ventana, { matricula: "uat.red.rep" });
  await guardar(ventana);
  await expect(error).toHaveText("Ya existe en la base de datos un Usuario de Red idéntico");
  await foto(page, "U46", "usuario-de-red-repetido");

  await ventana.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await personas(grupo).locator("option").count()).toBe(antes);
  await foto(page, "U46", "sin-personas-nuevas");
});

test(`${titulo("U47")} [EXP-165/aviso-de-correo-ya-existente]`, async ({ page }) => {
  const grupo = await abrirEntidades(page);
  await opcionesDePersona(grupo);
  const existente = personas(grupo).locator("option", { hasText: "Uat Técnica Existente" });
  await expect(existente).toHaveCount(1);

  const ventana = await abrirAlta(page, grupo);
  await rellenar(ventana, { nombre: "Otro Nombre Uat", correo: "UAT.Existente@Telefonica.com" });
  await guardar(ventana);

  const pregunta = page.getByRole("dialog", { name: "Usuario existente" });
  await expect(pregunta).toBeVisible();
  await expect(pregunta).toContainText(
    "El correo ya pertenece a Uat Técnica Existente (uat.existente). ¿Darle el permiso de técnico?",
  );
  await foto(page, "U47", "pregunta-usuario-existente");

  await pregunta.getByRole("button", { name: "No" }).click();
  await expect(pregunta).toHaveCount(0);
  await expect(ventana).toBeVisible();
  await expect(ventana.getByLabel("Nombre", { exact: true })).toHaveValue("Otro Nombre Uat");
  await expect(personas(grupo).locator("option:checked")).toHaveText("Seleccionar…");
  await foto(page, "U47", "no-no-hace-nada");

  await guardar(ventana);
  await page
    .getByRole("dialog", { name: "Usuario existente" })
    .getByRole("button", { name: "Sí" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(personas(grupo).locator("option:checked")).toHaveText("Uat Técnica Existente");
  await expect(existente).toHaveCount(1);
  await foto(page, "U47", "si-deja-elegida-a-la-persona");
});

test(titulo("U48"), async ({ page }) => {
  const grupo = await abrirEntidades(page);
  await opcionesDePersona(grupo);
  const ventana = await abrirAlta(page, grupo);
  await rellenar(ventana, { nombre: "Uat Baja Intento", correo: "uat.baja@telefonica.com" });
  await guardar(ventana);

  const pregunta = page.getByRole("dialog", { name: "Usuario existente" });
  await expect(pregunta).toContainText(
    "El correo ya pertenece a Uat Técnica de Baja (uat.baja). ¿Darle el permiso de técnico?",
  );
  await foto(page, "U48", "pregunta-usuario-de-baja");
  await pregunta.getByRole("button", { name: "Sí" }).click();

  await expect(pregunta).toHaveCount(0);
  await expect(ventana.getByRole("alert")).toHaveText(
    "El usuario está de baja en la Lanzadera; pida al administrador que lo reactive",
  );
  await foto(page, "U48", "rechazo-de-baja");

  await ventana.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(personas(grupo).locator("option", { hasText: "Uat Técnica de Baja" })).toHaveCount(
    0,
  );
  await foto(page, "U48", "el-de-baja-no-esta-en-la-lista");
});

test(titulo("U49"), async ({ page }) => {
  const sinAlta = async (id: string, slug: string) => {
    const grupo = responsables(page);
    await expect(grupo.getByRole("heading", { name: "Responsables" })).toBeVisible();
    await expect(grupo.getByRole("button", { name: "Nuevo técnico" })).toHaveCount(0);
    await expect(grupo.getByRole("button", { name: "Añadir responsable" })).toHaveCount(0);
    await expect(grupo.getByLabel("Persona")).toHaveCount(0);
    await expect(grupo.locator("table")).toBeVisible();
    await foto(page, id, slug);
  };

  await abrirEntidades(page, "tecnico");
  await sinAlta("U49", "tecnico-sin-boton");

  await page.context().clearCookies();
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT de la ficha");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
  await abrirFicha(page, EXPEDIENTE, "entidades");
  await sinAlta("U49", "ver-como-sin-boton");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
});
