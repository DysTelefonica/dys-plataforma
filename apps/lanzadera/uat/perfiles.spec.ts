import { expect } from "@playwright/test";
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
  marcar,
  menu,
  permisosDe,
  sesion,
  sesionAdmin,
} from "./comun.js";

/* El menú según el perfil. No provoca fallos de contraseña. */
const SOLO_ADMINISTRADORAS = "Solo para personas administradoras";

caso("UAT-33", async ({ browser }) => {
  const { pagina } = await entrarPorLaPagina(browser, admin());
  const seccion = menu(pagina).getByRole("list", { name: "Administración" });
  await expect(menu(pagina).getByText("Administración", { exact: true })).toBeVisible();
  await expect(seccion.getByRole("link")).toHaveText([
    "Personas",
    "Fichas de aplicaciones",
    "Historial de suplantaciones",
  ]);
  await captura(pagina, "UAT-33");

  await seccion.getByRole("link", { name: "Personas" }).click();
  await expect(pagina).toHaveURL(/\/admin\/personas$/);
  await expect(pagina.getByRole("heading", { level: 1, name: "Personas" })).toBeVisible();
  await expect(pagina.getByText(SOLO_ADMINISTRADORAS)).toHaveCount(0);
  await seccion.getByRole("link", { name: "Historial de suplantaciones" }).click();
  await expect(pagina).toHaveURL(/\/admin\/suplantaciones$/);
  await expect(
    pagina.getByRole("heading", { level: 1, name: "Historial de suplantaciones" }),
  ).toBeVisible();
  await expect(pagina.getByText(SOLO_ADMINISTRADORAS)).toHaveCount(0);

  // Ve todas las aplicaciones como accesibles, aunque no tenga fila en alguna, y el servidor le contesta.
  await expect(aplicacionesCerradas(pagina)).toHaveCount(0);
  const me = await (await pagina.request.get("/api/me")).json();
  expect(me.esAdmin).toBe(true);
  expect(me.aplicaciones).toHaveLength(12);
  expect(me.otrasAplicaciones).toEqual([]);
  expect((await pagina.request.get("/api/personas")).status()).toBe(200);
  expect((await pagina.request.get("/api/suplantaciones")).status()).toBe(200);
  expect((await pagina.request.get(`/api/admin/personas/${admin().id}/ficha`)).status()).toBe(200);
});

caso("UAT-34", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba44", [
    { idAplicacion: APLICACION.expedientes, permisos: marcar("EsUsuarioCalidad") },
    // Solo «Avisos de calidad» no da acceso a la aplicación.
    { idAplicacion: APLICACION.condor, permisos: marcar("EsUsuarioCalidadAvisos") },
  ]);
  const { pagina } = await entrarPorLaPagina(browser, p);

  // Sin «Administración» ni sus enlaces.
  await expect(menu(pagina).getByText("Administración", { exact: true })).toHaveCount(0);
  await expect(menu(pagina).getByRole("link", { name: "Personas", exact: true })).toHaveCount(0);
  await expect(menu(pagina).getByRole("link", { name: "Historial de suplantaciones" })).toHaveCount(
    0,
  );

  // Con permiso, la aplicación se abre; sin él (sin fila, o solo con avisos), sale como «Sin acceso» y no es un enlace.
  await expect(
    aplicacionesAbiertas(pagina).getByRole("link", { name: /Expedientes/ }),
  ).toHaveAttribute("href", "/expedientes/");
  const cerradas = aplicacionesCerradas(pagina);
  for (const nombre of ["No Conformidades", "Condor"]) {
    const entrada = cerradas.locator("li").filter({ hasText: nombre });
    await expect(entrada).toContainText("Sin acceso");
    await expect(entrada.getByRole("link")).toHaveCount(0);
    await expect(menu(pagina).getByRole("link", { name: new RegExp(nombre) })).toHaveCount(0);
  }
  await expect(cerradas.getByRole("link")).toHaveCount(0);
  await expect(aplicacionesAbiertas(pagina).getByText("No Conformidades")).toHaveCount(0);
  await captura(pagina, "UAT-34-menu");
  // Pulsarla no lleva a ninguna parte.
  const direccion = pagina.url();
  await cerradas.locator("li").filter({ hasText: "No Conformidades" }).click();
  await pagina.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  await expect(pagina).toHaveURL(direccion);

  // El servidor lo ve igual: el marco que usan las demás aplicaciones solo trae la que puede abrir.
  const me = await (await pagina.request.get("/api/me")).json();
  expect(me.esAdmin).toBe(false);
  expect(me.aplicaciones.map((a: { clave: string }) => a.clave)).toEqual(["expedientes"]);
  expect(me.otrasAplicaciones.map((a: { clave: string }) => a.clave)).toEqual(
    expect.arrayContaining(["nc", "condor"]),
  );
  const marco = await (await pagina.request.get("/api/marco")).json();
  expect(marco.aplicaciones.map((a: { clave: string }) => a.clave)).toEqual(["expedientes"]);

  // Las páginas de administración se lo dicen y no enseñan nada.
  for (const ruta of ["/admin/personas", "/admin/suplantaciones"]) {
    await pagina.goto(ruta);
    await expect(pagina.getByText(SOLO_ADMINISTRADORAS)).toBeVisible();
    await expect(pagina.getByRole("table")).toHaveCount(0);
    await expect(pagina.getByText(admin().email)).toHaveCount(0);
  }
  await captura(pagina, "UAT-34-sin-administracion");

  // Y la API le dice que no, sin datos; lo mismo para escribir, aunque sea sobre sí misma.
  const propia = await sesion(p.email, p.password);
  for (const ruta of [
    "/api/personas",
    "/api/suplantaciones",
    `/api/admin/personas/${admin().id}/ficha`,
    `/api/admin/personas/${p.id}/permisos`,
  ]) {
    const r = await propia.get(ruta);
    expect(r.status(), ruta).toBe(403);
    expect(await r.text(), ruta).not.toContain(admin().email);
  }
  const intento = await propia.put(
    `/api/admin/personas/${p.id}/permisos/${APLICACION.noConformidades}`,
    { data: { anterior: null, nuevo: marcar("EsUsuarioAdministrador") } },
  );
  expect(intento.status()).toBe(403);
  expect(await permisosDe(quien, p.id, APLICACION.noConformidades)).toBeNull();
  expect(await permisosDe(quien, p.id, APLICACION.expedientes)).toEqual(
    guardados("EsUsuarioCalidad"),
  );
  await Promise.all([quien.dispose(), propia.dispose()]);
});
