import { expect, type Page } from "@playwright/test";
import { captura, respuestaDeMe, test, titulo } from "./ayudas.js";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de Condor" });
const grupoGestion = (p: Page) => menu(p).getByRole("list", { name: "Gestión", exact: true });

test(titulo("MU01"), async ({ page: p, abrir }) => {
  const perfiles = [
    {
      sufijo: "-a-admin",
      permisos: { EsUsuarioAdministrador: true },
      abiertas: ["Solicitudes", "Tareas pendientes", "Peticiones de sub-suministradores"],
      visibles: ["Administración"],
      ocultas: ["Mis solicitudes"],
    },
    {
      sufijo: "-b-calidad",
      permisos: { EsUsuarioCalidad: true },
      abiertas: ["Solicitudes", "Tareas pendientes", "Peticiones de sub-suministradores"],
      visibles: [],
      ocultas: ["Mis solicitudes", "Administración"],
    },
    {
      sufijo: "-c-tecnico",
      permisos: { EsUsuarioTecnico: true },
      abiertas: ["Mis solicitudes", "Tareas pendientes", "Peticiones de sub-suministradores"],
      visibles: [],
      ocultas: ["Solicitudes", "Administración"],
    },
  ] as const;

  for (const perfil of perfiles) {
    const puerta = await abrir({ permisos: perfil.permisos });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/`));
    expect(me.estado).toBe(200);
    await expect(menu(p)).toBeVisible();
    await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await expect(grupoGestion(p).getByRole("link")).toHaveText([...perfil.abiertas]);
    for (const nombre of perfil.abiertas) {
      await expect(
        p.getByRole("main").getByRole("link", { name: new RegExp(`^${nombre}`) }),
      ).toBeVisible();
    }

    for (const nombre of perfil.visibles) {
      const entrada = grupoGestion(p).getByRole("button", {
        name: `${nombre} Próximamente`,
        exact: true,
      });
      await expect(entrada).toBeVisible();
      await expect(entrada).toHaveAttribute("aria-disabled", "true");
      const tarjeta = p.getByRole("main").getByRole("button", { name: new RegExp(nombre) });
      await expect(tarjeta).toBeVisible();
      await expect(tarjeta).toHaveAttribute("aria-disabled", "true");
    }

    for (const oculta of perfil.ocultas) {
      await expect(grupoGestion(p).getByText(oculta, { exact: true })).toHaveCount(0);
      await expect(p.getByRole("main").getByText(oculta, { exact: true })).toHaveCount(0);
    }

    await expect(menu(p).getByRole("link", { name: "Ayuda", exact: true })).toBeVisible();
    await expect(menu(p).getByRole("link", { name: "Catálogo de funciones" })).toBeVisible();
    await expect(menu(p).getByRole("link", { name: "Mejoras y propuestas" })).toBeVisible();
    await captura(p, "MU01", perfil.sufijo);
  }
});

test(titulo("MU02"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/condor/`);
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const casilla = panel.getByRole("checkbox", { name: "Activar atajo de teclado «?»" });

  await boton.click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Primeros pasos en Condor");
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
  await p.goto(`${puerta.url}/condor/`);
  await menu(p).getByRole("link", { name: "Ayuda", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Ayuda de Condor", level: 1 })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}/condor/ayuda`);

  const buscador = p.getByRole("searchbox");
  await buscador.fill("perfiles");
  await expect(p.getByText("Perfiles y acceso en Condor")).toBeVisible();
  await expect(
    p.getByRole("link", { name: "Abrir el tablero de mejoras y propuestas" }),
  ).toHaveAttribute("href", "/desarrollo/tareas/condor");
  await captura(p, "MU03");
});

test(titulo("MU04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  for (const [nombre, width, height] of [
    ["-360", 360, 740],
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    await p.goto(`${puerta.url}/condor/`);
    await expect(menu(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "MU04", nombre);
  }
});

test(titulo("MU05"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/condor/`);
  await menu(p).getByRole("link", { name: "Catálogo de funciones" }).click();
  await expect(p.getByText("Dirección: /desarrollo/catalogo/condor")).toBeVisible();

  await p.goto(`${puerta.url}/condor/`);
  await menu(p).getByRole("link", { name: "Mejoras y propuestas" }).click();
  await expect(p.getByText("Dirección: /desarrollo/tareas/condor")).toBeVisible();
  await captura(p, "MU05");
});
