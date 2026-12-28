import { expect, type Locator, type Page } from "@playwright/test";
import {
  APLICACION,
  admin,
  aplicacionesAbiertas,
  aplicacionesCerradas,
  captura,
  caso,
  conAcceso,
  entrarPorLaPagina,
  guardados,
  MENSAJE_SIN_MARCAR,
  marcar,
  paginaConSesion,
  permisosDe,
  sesionAdmin,
} from "./comun.js";

/* Pantalla de permisos de una persona. No provoca fallos de contraseña. */
const CAMBIADOS =
  "Los permisos de esta aplicación han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";

const lista = (p: Page) => p.getByRole("table", { name: "Personas con acceso a la Lanzadera" });
const fila = (p: Page, nombre: string) => lista(p).locator("tbody tr").filter({ hasText: nombre });
const grupo = (d: Locator, aplicacion: string) =>
  d.getByRole("group", { name: aplicacion, exact: true });
const casilla = (g: Locator, nombre: string) => g.getByLabel(nombre, { exact: true });
const guardar = (g: Locator) => g.getByRole("button", { name: "Guardar", exact: true });

async function abrirPermisos(pagina: Page, nombre: string) {
  await fila(pagina, nombre)
    .getByRole("button", { name: `Permisos de ${nombre}`, exact: true })
    .click();
  const d = pagina.getByRole("dialog", { name: `Permisos de ${nombre}` });
  await expect(grupo(d, "Expedientes")).toBeVisible();
  return d;
}

caso("UAT-30", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba41");
  // La persona está dentro desde antes: su menú cambia al refrescar.
  const suya = await paginaConSesion(browser, p);
  const expedientesEnSuMenu = (pagina: Page) =>
    aplicacionesAbiertas(pagina).getByRole("link", { name: /Expedientes/ });
  await expect(
    aplicacionesCerradas(suya.pagina).locator("li").filter({ hasText: "Expedientes" }),
  ).toContainText("Sin acceso");
  await expect(expedientesEnSuMenu(suya.pagina)).toHaveCount(0);

  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const d = await abrirPermisos(pagina, p.nombre);

  // Ver: todas las aplicaciones del catálogo, sin nada guardado todavía.
  await expect(d.getByRole("group")).toHaveCount(12);
  await expect(d.getByRole("button", { name: "Quitar permisos" })).toHaveCount(0);
  await expect(guardar(grupo(d, "Expedientes"))).toBeDisabled();
  await expect(d.locator('input[type="checkbox"]:checked')).toHaveCount(0);
  await captura(pagina, "UAT-30-ver");

  // Conceder, en una aplicación.
  const expedientes = grupo(d, "Expedientes");
  await casilla(expedientes, "Calidad").check();
  await casilla(expedientes, "Técnico").check();
  await guardar(expedientes).click();
  await expect(expedientes.getByRole("status")).toHaveText("Permisos guardados.");
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad", "EsUsuarioTecnico"),
  );
  // Cada aplicación se guarda por separado: en las demás no hay nada.
  expect(await permisosDe(quien, p.id, APLICACION.condor)).toBeNull();
  expect(await permisosDe(quien, p.id, APLICACION.noConformidades)).toBeNull();
  await captura(pagina, "UAT-30-concedido");
  // El menú de la persona lo refleja al refrescar.
  await suya.pagina.reload();
  await expect(expedientesEnSuMenu(suya.pagina)).toHaveAttribute("href", "/expedientes/");
  await expect(
    aplicacionesCerradas(suya.pagina).locator("li").filter({ hasText: "Expedientes" }),
  ).toHaveCount(0);

  // Cambiar: se desmarca una casilla y se marca otra.
  await casilla(expedientes, "Técnico").uncheck();
  await casilla(expedientes, "Economía").check();
  await guardar(expedientes).click();
  await expect(expedientes.getByRole("status")).toHaveText("Permisos guardados.");
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad", "EsUsuarioEconomia"),
  );

  // Otra aplicación, con otro permiso, sin tocar la primera.
  const condor = grupo(d, "Condor");
  await casilla(condor, "Tramita todas las funciones").check();
  await guardar(condor).click();
  await expect(condor.getByRole("status")).toHaveText("Permisos guardados.");
  expect(await permisosDe(quien, p.id, APLICACION.condor)).toEqual(
    guardados("EsUsuarioAdministrador"),
  );
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad", "EsUsuarioEconomia"),
  );

  // Quitar: primero hay que confirmar, y «No» es lo que tiene el foco.
  await expedientes.getByRole("button", { name: "Quitar permisos" }).click();
  const confirmar = pagina.getByRole("dialog", { name: "Quitar permisos" });
  await expect(confirmar).toContainText(p.nombre);
  await expect(confirmar.getByRole("button", { name: "No", exact: true })).toBeFocused();
  await captura(pagina, "UAT-30-quitar");
  await confirmar.getByRole("button", { name: "No", exact: true }).click();
  await expect(confirmar).toHaveCount(0);
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad", "EsUsuarioEconomia"),
  );
  await expedientes.getByRole("button", { name: "Quitar permisos" }).click();
  await confirmar.getByRole("button", { name: "Sí, quitar" }).click();
  await expect(expedientes.getByRole("status")).toHaveText("Permisos quitados.");
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toBeNull();
  expect(await permisosDe(quien, p.id, APLICACION.condor)).toEqual(
    guardados("EsUsuarioAdministrador"),
  );
  await expect(expedientes.getByRole("button", { name: "Quitar permisos" })).toHaveCount(0);

  // Al volver a entrar, Expedientes ya no se abre y Condor sí (aún solo en Access).
  const { pagina: vuelta } = await entrarPorLaPagina(browser, p);
  await expect(
    aplicacionesCerradas(vuelta).locator("li").filter({ hasText: "Expedientes" }),
  ).toContainText("Sin acceso");
  await expect(expedientesEnSuMenu(vuelta)).toHaveCount(0);
  await expect(
    aplicacionesAbiertas(vuelta).locator("li").filter({ hasText: "Condor" }),
  ).toContainText("En Access");
  await captura(vuelta, "UAT-30-menu-de-la-persona");
  await quien.dispose();
});

caso("UAT-31", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba42");
  const ruta = (id: number) => `/api/admin/personas/${p.id}/permisos/${id}`;
  const dado = await quien.put(ruta(APLICACION.expedientes), {
    data: { anterior: null, nuevo: marcar("EsUsuarioCalidad") },
  });
  expect(dado.status()).toBe(200);
  const antes = guardados("EsUsuarioCalidad");

  // En pantalla: con algo guardado, desmarcarlo todo impide guardar y lo explica; sin nada guardado, tampoco.
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const d = await abrirPermisos(pagina, p.nombre);
  const expedientes = grupo(d, "Expedientes");
  await expect(casilla(expedientes, "Calidad")).toBeChecked();
  await expect(guardar(expedientes)).toBeEnabled();
  await casilla(expedientes, "Calidad").uncheck();
  await expect(guardar(expedientes)).toBeDisabled();
  await expect(
    expedientes.getByText("Marque al menos un permiso para guardar, o quite los permisos."),
  ).toBeVisible();
  await expect(expedientes.getByRole("button", { name: "Quitar permisos" })).toBeVisible();
  await expect(guardar(grupo(d, "Condor"))).toBeDisabled();
  await captura(pagina, "UAT-31");

  // En el servidor: con nada marcado, con o sin fila previa, se rechaza con su mensaje y no cambia nada.
  const sinMarcar = await quien.put(ruta(APLICACION.expedientes), {
    data: { anterior: antes, nuevo: marcar() },
  });
  expect(sinMarcar.status()).toBe(400);
  expect(await sinMarcar.json()).toEqual({ error: MENSAJE_SIN_MARCAR });
  const sinFila = await quien.put(ruta(APLICACION.condor), {
    data: { anterior: null, nuevo: marcar() },
  });
  expect(sinFila.status()).toBe(400);
  expect(await sinFila.json()).toEqual({ error: MENSAJE_SIN_MARCAR });
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(antes);
  expect(await permisosDe(quien, p.id, APLICACION.condor)).toBeNull();
  await quien.dispose();
});

caso("UAT-32", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba43");
  const ruta = (id: number) => `/api/admin/personas/${p.id}/permisos/${id}`;
  const inicial = guardados("EsUsuarioCalidad");
  expect(
    (
      await quien.put(ruta(APLICACION.expedientes), {
        data: { anterior: null, nuevo: marcar("EsUsuarioCalidad") },
      })
    ).status(),
  ).toBe(200);

  // La administradora tiene los permisos en pantalla...
  const { pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const d = await abrirPermisos(pagina, p.nombre);
  const expedientes = grupo(d, "Expedientes");
  await expect(casilla(expedientes, "Calidad")).toBeChecked();

  // ... y otra persona administradora los cambia antes de que guarde.
  const ajeno = await quien.put(ruta(APLICACION.expedientes), {
    data: { anterior: inicial, nuevo: marcar("EsUsuarioTecnico") },
  });
  expect(ajeno.status()).toBe(200);
  const delOtro = guardados("EsUsuarioTecnico");

  await casilla(expedientes, "Economía").check();
  await guardar(expedientes).click();
  await expect(expedientes.getByRole("alert")).toHaveText(CAMBIADOS);
  await captura(pagina, "UAT-32-conflicto");
  // No se ha pisado lo del otro, y la pantalla enseña lo que hay ahora.
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(delOtro);
  await expect(casilla(expedientes, "Técnico")).toBeChecked();
  await expect(casilla(expedientes, "Calidad")).not.toBeChecked();
  await expect(casilla(expedientes, "Economía")).not.toBeChecked();
  await expect(expedientes.getByRole("status")).toHaveText("");

  // El servidor dice lo mismo a quien manda valores que ya no son los guardados, también si creía que no había fila.
  const rancio = await quien.put(ruta(APLICACION.expedientes), {
    data: { anterior: inicial, nuevo: marcar("EsUsuarioEconomia") },
  });
  expect(rancio.status()).toBe(409);
  expect(await rancio.json()).toEqual({ error: CAMBIADOS, actual: delOtro });
  const sinVer = await quien.put(ruta(APLICACION.expedientes), {
    data: { anterior: null, nuevo: marcar("EsUsuarioEconomia") },
  });
  expect(sinVer.status()).toBe(409);
  expect(await sinVer.json()).toEqual({ error: CAMBIADOS, actual: delOtro });
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(delOtro);

  // Revisados los valores actuales, se puede guardar sobre ellos.
  await casilla(expedientes, "Economía").check();
  await guardar(expedientes).click();
  await expect(expedientes.getByRole("status")).toHaveText("Permisos guardados.");
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioTecnico", "EsUsuarioEconomia"),
  );
  await quien.dispose();
});
