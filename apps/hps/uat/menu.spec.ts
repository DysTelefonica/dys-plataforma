import { expect, type Page } from "@playwright/test";
import { captura, respuestaDeMe, test, titulo } from "./ayudas.js";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de HPS" });
const tabHps = (p: Page) => menu(p).getByRole("tab", { name: "HPS", exact: true });
const tabSolicitudes = (p: Page) => menu(p).getByRole("tab", { name: "Solicitudes", exact: true });

const PROXIMAS_HPS = [
  "Personal activo",
  "Histórico",
  "Personal SICA",
  "Subcontratas",
  "Indicadores",
] as const;

const PROXIMAS_SOLICITUDES = [
  "Bandeja general",
  "Tareas pendientes",
  "Responsables",
  "Justificaciones",
  "Informe de control",
  "Motivos y plantillas",
] as const;

test(titulo("MU01"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/hps/`));
  expect(me.estado).toBe(200);
  await expect(menu(p)).toBeVisible();

  await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(tabHps(p)).toHaveAttribute("aria-selected", "true");
  await expect(tabSolicitudes(p)).toHaveAttribute("aria-selected", "false");

  const listaHps = menu(p).getByRole("list", { name: "Personal y habilitaciones", exact: true });
  await expect(listaHps.getByRole("link", { name: "Consultas especializadas" })).toBeVisible();
  for (const nombre of PROXIMAS_HPS) {
    const entrada = listaHps.getByRole("button", { name: `${nombre} Próximamente`, exact: true });
    await expect(entrada).toBeVisible();
    await expect(entrada).toHaveAttribute("aria-disabled", "true");
  }

  // Switch sidebar module to Solicitudes
  await tabSolicitudes(p).click();
  await expect(tabSolicitudes(p)).toHaveAttribute("aria-selected", "true");
  const listaSol = menu(p).getByRole("list", { name: "Tramitación de solicitudes", exact: true });
  for (const nombre of PROXIMAS_SOLICITUDES) {
    const entrada = listaSol.getByRole("button", { name: `${nombre} Próximamente`, exact: true });
    await expect(entrada).toBeVisible();
    await expect(entrada).toHaveAttribute("aria-disabled", "true");
  }

  // Test unified search scope chip + submit feedback
  const chipSica = p.getByRole("button", { name: "SICA", exact: true });
  await chipSica.click();
  await expect(chipSica).toHaveAttribute("aria-pressed", "true");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(p.getByRole("status")).toContainText("La búsqueda global sobre «SICA»");

  await expect(menu(p).getByRole("link", { name: "Ayuda", exact: true })).toBeVisible();
  await expect(menu(p).getByRole("link", { name: "Catálogo de funciones" })).toBeVisible();
  await expect(menu(p).getByRole("link", { name: "Mejoras y propuestas" })).toBeVisible();
  await captura(p, "MU01");
});

test(titulo("MU02"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/hps/`);
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const casilla = panel.getByRole("checkbox", { name: "Activar atajo de teclado «?»" });

  await boton.click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Primeros pasos en HPS");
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
  await p.goto(`${puerta.url}/hps/`);
  await menu(p).getByRole("link", { name: "Ayuda", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Ayuda de HPS", level: 1 })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}/hps/ayuda`);

  const buscador = p.getByRole("searchbox");
  await buscador.fill("perfiles");
  await expect(p.getByText("Perfiles y acceso en HPS")).toBeVisible();
  await expect(
    p.getByRole("link", { name: "Abrir el tablero de mejoras y propuestas" }),
  ).toHaveAttribute("href", "/desarrollo/tareas/hps");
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
    await p.goto(`${puerta.url}/hps/`);
    await expect(menu(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "MU04", nombre);
  }
});

test(titulo("MU05"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/hps/`);
  await menu(p).getByRole("link", { name: "Catálogo de funciones" }).click();
  await expect(p.getByText("Dirección: /desarrollo/catalogo/hps")).toBeVisible();

  await p.goto(`${puerta.url}/hps/`);
  await menu(p).getByRole("link", { name: "Mejoras y propuestas" }).click();
  await expect(p.getByText("Dirección: /desarrollo/tareas/hps")).toBeVisible();
  await captura(p, "MU05");
});
