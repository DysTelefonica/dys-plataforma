import { expect, type Page } from "@playwright/test";
import { captura, respuestaDeMe, test, titulo } from "./ayudas.js";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Seguridad" });
const grupoConsulta = (p: Page) => menu(p).getByRole("list", { name: "Consulta", exact: true });

const ACTIVAS = [
  { nombre: "Buscador unificado", href: "/seguridad/buscador" },
  { nombre: "Búsqueda avanzada por tipo", href: "/seguridad/buscador?modo=avanzada" },
] as const;

const PROXIMAS = ["Registros con relaciones", "Anexos inalcanzables"] as const;

test(titulo("MU01"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/seguridad/`));
  expect(me.estado).toBe(200);
  await expect(menu(p)).toBeVisible();

  await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  for (const { nombre, href } of ACTIVAS) {
    const entrada = grupoConsulta(p).getByRole("link", { name: nombre, exact: true });
    await expect(entrada).toBeVisible();
    await expect(entrada).toHaveAttribute("href", href);
    const tarjeta = p.getByRole("main").getByRole("link", { name: new RegExp(nombre) });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toHaveAttribute("href", href);
  }
  for (const nombre of PROXIMAS) {
    const entrada = grupoConsulta(p).getByRole("button", {
      name: `${nombre} Próximamente`,
      exact: true,
    });
    await expect(entrada).toBeVisible();
    await expect(entrada).toHaveAttribute("aria-disabled", "true");
    const tarjeta = p.getByRole("main").getByRole("button", { name: new RegExp(nombre) });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toHaveAttribute("aria-disabled", "true");
  }
  await expect(menu(p).getByRole("link", { name: "Ayuda", exact: true })).toBeVisible();
  await expect(menu(p).getByRole("link", { name: "Catálogo de funciones" })).toBeVisible();
  await expect(menu(p).getByRole("link", { name: "Mejoras y propuestas" })).toBeVisible();
  await captura(p, "MU01");
});

test(titulo("MU02"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/seguridad/`);
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const casilla = panel.getByRole("checkbox", { name: "Activar atajo de teclado «?»" });

  await boton.click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Primeros pasos en Seguridad");
  await captura(p, "MU02", "-abierto");
  await p.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await p.keyboard.press("?");
  await expect(panel).toBeVisible();
  await expect(casilla).toBeChecked();

  await casilla.uncheck();
  await p.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);

  await p.reload();
  await expect(menu(p)).toBeVisible();
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);

  await boton.click();
  await expect(panel).toBeVisible();
  await casilla.check();
  await expect(casilla).toBeFocused();
  await p.keyboard.press("?");
  await expect(panel).toHaveCount(0);
});

test(titulo("MU03"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/seguridad/`);
  await menu(p).getByRole("link", { name: "Ayuda", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Ayuda de Seguridad", level: 1 })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}/seguridad/ayuda`);

  const buscador = p.getByRole("searchbox");
  await buscador.fill("perfiles");
  await expect(p.getByText("Perfiles y acceso en Seguridad")).toBeVisible();
  await expect(
    p.getByRole("link", { name: "Abrir el tablero de mejoras y propuestas" }),
  ).toHaveAttribute("href", "/desarrollo/tareas/seguridad");
  await captura(p, "MU03");
});

test(titulo("MU04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  for (const [nombre, width, height] of [
    ["-360", 360, 740],
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    await p.goto(`${puerta.url}/seguridad/`);
    await expect(menu(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "MU04", nombre);
  }
});

test(titulo("MU05"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/seguridad/`);
  await menu(p).getByRole("link", { name: "Catálogo de funciones" }).click();
  await expect(p.getByText("Dirección: /desarrollo/catalogo/seguridad")).toBeVisible();

  await p.goto(`${puerta.url}/seguridad/`);
  await menu(p).getByRole("link", { name: "Mejoras y propuestas" }).click();
  await expect(p.getByText("Dirección: /desarrollo/tareas/seguridad")).toBeVisible();
  await captura(p, "MU05");
});
