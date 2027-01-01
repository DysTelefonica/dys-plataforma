import { expect, type Page } from "@playwright/test";
import { captura, respuestaDeMe, test, titulo } from "./ayudas.js";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de APGEDYS" });
const grupoTecnico = (p: Page) =>
  menu(p).getByRole("list", { name: "Ámbito técnico", exact: true });
const grupoEconomico = (p: Page) =>
  menu(p).getByRole("list", { name: "Ámbito económico", exact: true });
const grupoPlataforma = (p: Page) => menu(p).getByRole("list", { name: "Plataforma", exact: true });

test(titulo("MU01"), async ({ page: p, abrir }) => {
  const tecnicas = [
    "DPDs",
    "Facturación y visado técnico",
    "Expedientes, ofertas y visado documental",
    "Consultas, informes y anexos técnicos",
  ];
  const economicas = [
    "Proyectos y pedidos",
    "Cestas, condicionamientos y adjudicación",
    "Facturación, pagos NoDYS y GTV",
    "Suministradores, provisiones y tareas",
  ];

  const perfiles = [
    { sufijo: "-a-admin", permisos: { EsUsuarioAdministrador: true } },
    { sufijo: "-b-economia", permisos: { EsUsuarioEconomia: true } },
    { sufijo: "-c-tecnico", permisos: { EsUsuarioTecnico: true } },
  ] as const;

  for (const perfil of perfiles) {
    const puerta = await abrir({ permisos: perfil.permisos });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/apgedys/`));
    expect(me.estado).toBe(200);
    await expect(menu(p)).toBeVisible();
    await expect(menu(p).getByRole("link", { name: "Inicio", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    for (const nombre of tecnicas) {
      const entrada = grupoTecnico(p).getByRole("button", {
        name: `${nombre} Próximamente`,
        exact: true,
      });
      await expect(entrada).toBeVisible();
      await expect(entrada).toHaveAttribute("aria-disabled", "true");
    }

    for (const nombre of economicas) {
      const entrada = grupoEconomico(p).getByRole("button", {
        name: `${nombre} Próximamente`,
        exact: true,
      });
      await expect(entrada).toBeVisible();
      await expect(entrada).toHaveAttribute("aria-disabled", "true");
    }

    await expect(
      grupoPlataforma(p).getByRole("link", { name: "Catálogo de funciones" }),
    ).toBeVisible();
    await expect(
      grupoPlataforma(p).getByRole("link", { name: "Mejoras y propuestas" }),
    ).toBeVisible();
    await expect(
      grupoPlataforma(p).getByRole("link", { name: "Ayuda", exact: true }),
    ).toBeVisible();

    if (perfil.sufijo === "-a-admin") {
      const botonPlegar = menu(p).getByRole("button", { name: "Plegar el lateral" });
      await expect(botonPlegar).toHaveAttribute("aria-expanded", "true");
      await botonPlegar.click();
      await expect(p.locator(".shell")).toHaveAttribute("data-plegado", "si");
      await captura(p, "MU01", "-a-plegado");
      const botonDesplegar = menu(p).getByRole("button", { name: "Desplegar el lateral" });
      await expect(botonDesplegar).toHaveAttribute("aria-expanded", "false");
      await botonDesplegar.click();
      await expect(p.locator(".shell")).toHaveAttribute("data-plegado", "no");
    }

    await captura(p, "MU01", perfil.sufijo);
  }
});

test(titulo("MU02"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/apgedys/`);
  const boton = p.locator("header.top").getByRole("button", { name: "Ayuda de esta pantalla" });
  const panel = p.locator("#panel-ayuda-contextual");
  const casilla = panel.getByRole("checkbox", { name: "Activar atajo de teclado «?»" });

  await boton.click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Primeros pasos en APGEDYS");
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
  await p.goto(`${puerta.url}/apgedys/`);
  await grupoPlataforma(p).getByRole("link", { name: "Ayuda", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Ayuda de APGEDYS", level: 1 })).toBeVisible();
  expect(p.url()).toBe(`${puerta.url}/apgedys/ayuda`);

  const buscador = p.getByRole("searchbox");
  await buscador.fill("perfiles");
  await expect(p.getByText("Perfiles y acceso en APGEDYS")).toBeVisible();
  await expect(
    p.getByRole("link", { name: "Abrir el tablero de mejoras y propuestas" }),
  ).toHaveAttribute("href", "/desarrollo/tareas/apgedys");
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
    await p.goto(`${puerta.url}/apgedys/`);
    await expect(menu(p)).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "MU04", nombre);
  }
});

test(titulo("MU05"), async ({ page: p, abrir }) => {
  const puerta = await abrir({});
  await p.goto(`${puerta.url}/apgedys/`);
  await grupoPlataforma(p).getByRole("link", { name: "Catálogo de funciones" }).click();
  await expect(p.getByText("Dirección: /desarrollo/catalogo/apgedys")).toBeVisible();

  await p.goto(`${puerta.url}/apgedys/`);
  await grupoPlataforma(p).getByRole("link", { name: "Mejoras y propuestas" }).click();
  await expect(p.getByText("Dirección: /desarrollo/tareas/apgedys")).toBeVisible();
  await captura(p, "MU05");
});
