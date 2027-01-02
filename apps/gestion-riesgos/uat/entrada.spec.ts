import { expect, type Page } from "@playwright/test";
import { captura, constancia, respuestaDeMe, test, titulo } from "./ayudas.js";

const NOMBRE = "Persona Prueba01";

const inicio = (p: Page) => p.getByRole("heading", { name: "Inicio", level: 1 });
const entrado = (p: Page, nombre = NOMBRE) =>
  p.locator(".me-datos").getByText(nombre, { exact: true });
const lanzadera = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const menu = (p: Page) =>
  p.getByRole("navigation", { name: "Menú principal de Gestión de Riesgos" });

async function sinDatos(p: Page, cuerpo: string, campos = ["error"]): Promise<void> {
  expect(Object.keys(JSON.parse(cuerpo))).toEqual(campos);
  await expect(menu(p)).toHaveCount(0);
  await expect(p.locator(".me")).toHaveCount(0);
  await expect(p.locator("body")).not.toContainText(NOMBRE);
}

test(`${titulo("EU01")} [GR-139/perfiles-y-lo-que-ve-cada-uno]`, async ({ page: p, abrir }) => {
  const puertaCalidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  const meCalidad = await respuestaDeMe(p, () => p.goto(`${puertaCalidad.url}/riesgos/`));
  expect([meCalidad.estado, JSON.parse(meCalidad.cuerpo)]).toEqual([
    200,
    { nombre: NOMBRE, rol: "calidad", tablero: true },
  ]);
  await expect(inicio(p)).toBeVisible();
  await expect(entrado(p)).toBeVisible();
  await expect(menu(p)).toBeVisible();
  await expect(p.getByRole("heading", { name: "Actividad inmediata", level: 2 })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Gestiones y seguimiento", level: 2 })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Gobierno y referencia", level: 2 })).toBeVisible();
  await expect(menu(p).getByRole("link", { name: "Mejoras y propuestas" })).toBeVisible();
  await expect(p.getByRole("note", { name: "Entorno de pruebas" })).toHaveCount(0);
  await captura(p, "EU01", "-calidad");
  constancia("EU01-calidad", p, puertaCalidad, meCalidad);

  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  const meTecnico = await respuestaDeMe(p, () => p.goto(`${puertaTecnico.url}/riesgos/`));
  expect([meTecnico.estado, JSON.parse(meTecnico.cuerpo)]).toEqual([
    200,
    { nombre: NOMBRE, rol: "tecnico", tablero: false },
  ]);
  await expect(inicio(p)).toBeVisible();
  await expect(p.getByRole("heading", { name: "Actividad inmediata", level: 2 })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Gestiones y seguimiento", level: 2 })).toBeVisible();
  await expect(p.getByRole("heading", { name: "Gobierno y referencia", level: 2 })).toHaveCount(0);
  await expect(menu(p).getByRole("link", { name: "Mejoras y propuestas" })).toHaveCount(0);
  await captura(p, "EU01", "-tecnico");
  constancia("EU01-tecnico", p, puertaTecnico, meTecnico);
});

for (const [id, pase] of [
  ["EU02", "sin pase"],
  ["EU05", { cambios: { aud: "expedientes" } }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir(pase);
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/riesgos/`));
    expect(me.estado).toBe(401);
    await expect(p.getByRole("alert")).toHaveText(
      "No ha iniciado sesión. Entre desde la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  });
}

for (const [id, permisos] of [
  ["EU03", {}],
  ["EU04", { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir({ permisos });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/riesgos/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No tiene acceso a Gestión de Riesgos. Pídalo a quien administra la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await expect(lanzadera(p)).toBeVisible();
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
  });
}

test(titulo("EU06"), async ({ page: p, abrir }) => {
  const nombre = "Persona Prueba02";
  const puerta = await abrir({ permisos: {}, cambios: { admin_general: true, nombre } });
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/riesgos/`));
  expect([me.estado, JSON.parse(me.cuerpo)]).toEqual([
    200,
    { nombre, rol: "administrador", tablero: true },
  ]);
  await expect(entrado(p, nombre)).toBeVisible();
  await captura(p.locator("main"), "EU06");
  constancia("EU06", p, puerta, me);
});

test(titulo("EU07"), async ({ page: p, abrir }) => {
  for (const [sufijo, modo] of [
    ["-a-viendo", "ver"],
    ["-b-actuando", "actuar"],
  ] as const) {
    const suplantacion = { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo };
    const puerta = await abrir({ cambios: { suplantacion } });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/riesgos/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No se puede entrar en Gestión de Riesgos con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo, ["error", "codigo"]);
    await captura(p.locator("main"), "EU07", sufijo);
    constancia(`EU07${sufijo}`, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  }
});

test(`${titulo("EU08")} [GR-014/abrir-la-ayuda]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  await p.goto(`${puerta.url}/riesgos/`);
  await expect(inicio(p)).toBeVisible();
  await p.getByRole("button", { name: /ayuda de esta pantalla/i }).click();
  await expect(p.getByRole("complementary", { name: "Ayuda de esta pantalla" })).toBeVisible();
  await captura(p, "EU08", "-drawer");
  await p.getByRole("link", { name: /centro de ayuda|ver toda la ayuda/i }).click();
  await expect(p).toHaveURL(`${puerta.url}/riesgos/ayuda`);
  await expect(p.getByRole("heading", { name: /centro de ayuda|ayuda/i, level: 1 })).toBeVisible();
  await captura(p, "EU08", "-pagina");
});

test(titulo("EU09"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const interior = `${puerta.url}/riesgos/interior/123`;
  await p.goto(interior);
  await expect(entrado(p)).toBeVisible();
  const me = await respuestaDeMe(p, () => p.reload());
  expect(me.estado).toBe(200);
  await expect(inicio(p)).toBeVisible();
  await expect(entrado(p)).toBeVisible();
  expect(p.url()).toBe(interior);
  await captura(p.locator("main"), "EU09");
  constancia("EU09", p, puerta, me);
});
