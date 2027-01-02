import { readFileSync } from "node:fs";
import { join } from "node:path";
import { elementosDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { expect, type Page } from "@playwright/test";
import { DESTINOS, ENTRADAS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { PENDIENTES, pendientesDe, seccionesPara } from "../src/web/pendientes/lista.js";
import { captura, EVIDENCIAS, test, titulo } from "./ayudas.js";

const PANTALLAS: Pantallas = JSON.parse(
  readFileSync(new URL("../src/web/pendientes/pantallas.json", import.meta.url), "utf8"),
);

/** The painted screen on top: the dialog, or the page. */
const pintada = (p: Page, clave: string) =>
  PANTALLAS[clave]?.dialogo ? p.getByRole("dialog") : p.locator(".pp");

/** The heading of a page: the one of its painted screen, or its own name. */
const encabezado = (ruta: string, nombre: string) => {
  const clave = Object.keys(ENTRADAS).find((id) => ENTRADAS[id] === ruta);
  return (clave && PANTALLAS[clave]?.titulo) || nombre;
};

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de AGEDYS" });
const enPantalla = (p: Page) =>
  p
    .getByRole("main")
    .locator("[data-pendiente]")
    .evaluateAll((botones) => botones.map((b) => b.getAttribute("data-pendiente")));

/** Opens a page as a person would: through its entry in the menu. */
async function entrar(p: Page, ruta: string, nombre: string) {
  await menu(p).getByRole("link", { name: nombre, exact: true }).click();
  await expect(
    p.getByRole("heading", { name: encabezado(ruta, nombre), level: 1, exact: true }),
  ).toBeVisible();
  expect(new URL(p.url()).pathname).toBe(`/apgedys${ruta}`);
}

const entera = (p: Page, nombre: string) =>
  p.screenshot({
    path: join(EVIDENCIAS, `PD01-${nombre}.png`),
    fullPage: true,
    animations: "disabled",
  });

test(titulo("PD01"), async ({ page: p, abrir }) => {
  test.setTimeout(180_000);
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.goto(`${url}/apgedys/`);
  await expect(menu(p)).toBeVisible();
  const llamadas: string[] = [];
  p.on("request", (r) => llamadas.push(`${r.method()} ${new URL(r.url()).pathname}`));

  let vistas = 0;
  const paginas = [{ ruta: "/", titulo: "Inicio" }, ...seccionesPara("administrador")];
  for (const pagina of paginas) {
    await entrar(p, pagina.ruta, pagina.titulo);
    for (const pendiente of PENDIENTES.filter((x) => x.ruta === pagina.ruta)) {
      const boton = p
        .getByRole("region", { name: pendiente.grupo, exact: true })
        .locator(`[data-pendiente="${pendiente.clave}"]`);
      await expect(boton, pendiente.clave).toBeVisible();
      const destino = rutaDePendiente(pendiente.clave);
      const enlace = boton.locator("xpath=descendant-or-self::a");
      if (destino) await expect(enlace).toHaveAttribute("href", `/apgedys${destino}`);
      else await expect(boton).toHaveAttribute("aria-disabled", "true");
      await expect(boton).toContainText(pendiente.nombre);
      await expect(boton).toContainText("Próximamente");
      if (pendiente.condicion) await expect(boton).toContainText(pendiente.condicion);
      vistas += 1;
    }
    expect((await enPantalla(p)).length, pagina.ruta).toBe(
      pendientesDe(pagina.ruta, "administrador").length,
    );

    // The ones without a painted screen do nothing.
    if (pagina.ruta !== "/") continue;
    const antes = llamadas.length;
    const primero = p.getByRole("main").locator("[data-pendiente]").first();
    await primero.focus();
    await expect(primero).toBeFocused();
    await p.keyboard.press("Enter");
    await primero.click({ force: true });
    expect(llamadas.slice(antes), `${pagina.ruta}: pulsar no llama a nada`).toEqual([]);
  }
  // The administrator sees every one of them.
  expect(vistas).toBe(PENDIENTES.length);

  for (const width of [360, 1366]) {
    await p.setViewportSize({ width, height: 900 });
    for (const pagina of paginas) {
      await entrar(p, pagina.ruta, pagina.titulo);
      const cortados = await p
        .locator("[data-pendiente], .tarjeta, h1, h2")
        .evaluateAll((es) =>
          es
            .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
            .map((e) => e.textContent),
        );
      expect(cortados, `${pagina.ruta} a ${width}`).toEqual([]);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await entera(p, `${pagina.ruta.slice(1) || "inicio"}-${width}`);
    }
  }
});

test(titulo("PD02"), async ({ page: p, abrir }) => {
  const VISAR = "visar-una-factura-y-puntuar-al-suministrador";
  const PROVISION = "dar-de-alta-una-provision-entre-dos-fechas";
  const OFERTA = "guardar-la-unidad-los-dias-de-pago-y-el-texto";
  const perfiles = [
    { permiso: "EsUsuarioAdministrador", visado: true, ve: [VISAR, PROVISION, OFERTA] },
    { permiso: "EsUsuarioCalidad", visado: true, ve: [VISAR, OFERTA] },
    { permiso: "EsUsuarioEconomia", visado: false, ve: [PROVISION, OFERTA] },
    { permiso: "EsUsuarioSecretaria", visado: false, ve: [VISAR] },
    { permiso: "EsUsuarioTecnico", visado: false, ve: [VISAR] },
  ] as const;

  for (const perfil of perfiles) {
    const { url } = await abrir({ permisos: { [perfil.permiso]: true } });
    await p.goto(`${url}/apgedys/`);
    await expect(menu(p)).toBeVisible();
    await expect(
      menu(p).getByRole("link", { name: "Visado de Calidad" }),
      perfil.permiso,
    ).toHaveCount(perfil.visado ? 1 : 0);

    const vistos: (string | null)[] = [];
    for (const [nombre, ruta] of [
      ["Facturas de proveedor", "/facturas"],
      ["Provisiones", "/provisiones"],
      ["Datos para cartas", "/datos-cartas"],
    ] as const) {
      await entrar(p, ruta, nombre);
      vistos.push(...(await enPantalla(p)));
    }
    for (const clave of [VISAR, PROVISION, OFERTA]) {
      expect(vistos.includes(clave), `${clave} para ${perfil.permiso}`).toBe(
        (perfil.ve as readonly string[]).includes(clave),
      );
    }

    // By its address, without the permission, the page of the visa is not there.
    if (!perfil.visado) {
      await p.goto(`${url}/apgedys/visado`);
      await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
    }
  }
});

test(titulo("PD03"), async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  const pedidas = new Set<string>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/apgedys/api/")) pedidas.add(pathname);
  });
  for (const ancho of [1366, 390]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      await page.goto(`${url}/apgedys${rutaDe(clave)}`);
      const zonaPintada = pintada(page, clave);
      await expect(
        zonaPintada.getByRole("heading", { name: pantalla.titulo, exact: true }).first(),
        clave,
      ).toBeVisible();
      const aviso = zonaPintada.getByRole("note", { name: "Próximamente" });
      await expect(aviso, clave).toHaveCount(1);
      await expect(aviso, clave).toBeVisible();
      await expect(zonaPintada.locator("input, select, textarea"), clave).toHaveCount(0);
      // One empty row in each list, in every tab.
      const listas = elementosDe(pantalla).filter((e) => "tabla" in e && e.columnas.length > 0);
      await expect(zonaPintada.locator("tbody tr"), clave).toHaveCount(listas.length);
      for (const pestana of pantalla.pestanas ?? []) {
        await zonaPintada.getByRole("tab", { name: pestana.titulo, exact: true }).click();
        await expect(
          zonaPintada.getByRole("tabpanel", { name: pestana.titulo, exact: true }),
          clave,
        ).toBeVisible();
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${clave} a ${ancho}`,
      ).toBeLessThanOrEqual(ancho);
      await captura(page, "PD03", `-${clave}-${ancho}`);
    }
  }
  expect([...pedidas].filter((r) => !/\/(me|marco|healthz|avisos)$/.test(r))).toEqual([]);
});

test(`${titulo("PD04")} [APG-069/abrir-la-ayuda-de-la-pantalla]`, async ({ page, abrir }) => {
  test.setTimeout(480_000);
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });

  // Every action opens its screen, which says what it was opened for and marks it.
  for (const pendiente of PENDIENTES) {
    const ruta = rutaDePendiente(pendiente.clave);
    const clave = DESTINOS[pendiente.clave]?.pantalla;
    if (!ruta || !clave) continue;
    await page.goto(`${url}/apgedys${ruta}`);
    const zonaPintada = pintada(page, clave);
    await expect(zonaPintada.getByRole("note", { name: "Próximamente" }), ruta).toContainText(
      `Aquí estará: ${pendiente.nombre}`,
    );
    if (DESTINOS[pendiente.clave]?.marca?.length) {
      await expect(zonaPintada.getByText("Señalado", { exact: true }).first(), ruta).toBeVisible();
    }
  }

  // By the same way as in the office tool: the menu, a button of the screen and its window.
  await page.goto(`${url}/apgedys/`);
  await menu(page).getByRole("link", { name: "Pedidos y cestas", exact: true }).click();
  await page.locator(".pp").getByRole("link", { name: "Pedido", exact: true }).click();
  const titular = page.getByRole("heading", { name: "Pedido", level: 1, exact: true });
  await expect(titular).toBeFocused();

  // The help of this same screen.
  await page.getByRole("button", { name: "Ayuda de esta pantalla" }).click();
  await expect(page.locator("#panel-ayuda-contextual")).toContainText("Qué hay en cada apartado");
  await page.keyboard.press("Escape");
  await expect(page.locator("#panel-ayuda-contextual")).toHaveCount(0);

  // The tabs with the keyboard.
  const pestana = (nombre: string) => page.getByRole("tab", { name: nombre, exact: true });
  await pestana("Datos").focus();
  await page.keyboard.press("ArrowRight");
  await expect(pestana("Adjudicación")).toBeFocused();
  await expect(pestana("Adjudicación")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(pestana("Datos")).toHaveAttribute("aria-selected", "true");

  // A window opens over the screen; Esc and its button return to it.
  const ventana = page.getByRole("dialog", { name: "Condicionamiento" });
  for (const cerrar of [
    () => page.keyboard.press("Escape"),
    () => ventana.getByRole("button", { name: "Cerrar" }).last().click(),
  ]) {
    await page.getByRole("link", { name: "Condicionamiento", exact: true }).click();
    await expect(ventana).toBeVisible();
    await cerrar();
    await expect(ventana).toHaveCount(0);
    await expect(titular).toBeVisible();
  }
  await page.getByRole("link", { name: "Volver a Pedidos y cestas" }).click();
  await expect(page.getByRole("heading", { name: "Pedidos y cestas", level: 1 })).toBeVisible();

  // A button that does nothing asks nothing of the server and stays.
  const antes = page.url();
  await page.locator(".pp").getByRole("button", { name: "Buscar", exact: true }).press("Enter");
  expect(page.url()).toBe(antes);
  await captura(page, "PD04");
});

test(titulo("PD05"), async ({ page, abrir }) => {
  test.setTimeout(300_000);
  let origen = "";
  for (const [permiso, rol] of [
    ["EsUsuarioCalidad", "calidad"],
    ["EsUsuarioEconomia", "economia"],
    ["EsUsuarioTecnico", "tecnico"],
  ] as const) {
    const { url } = await abrir({ permisos: { [permiso]: true } });
    origen = url;
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      const donde = `${clave} para ${rol}`;
      await page.goto(`${url}/apgedys${rutaDe(clave)}`);
      if (!loVe(rol, pantalla)) {
        // A menu entry of others leads to «Inicio»; the other screens say that they are not there.
        await expect(
          ENTRADAS[clave]
            ? page.getByRole("heading", { name: "Inicio", level: 1 })
            : page.getByText("No se ha encontrado esta pantalla."),
          donde,
        ).toBeVisible();
        await expect(page.locator(".pp, dialog"), donde).toHaveCount(0);
        continue;
      }
      const zonaPintada = pintada(page, clave);
      await expect(zonaPintada.getByRole("note", { name: "Próximamente" }), donde).toBeVisible();
      const suyos = elementosDe(pantalla).filter((e) => "boton" in e && loVe(rol, e));
      await expect(zonaPintada.locator(".pp-botones .btn"), donde).toHaveCount(suyos.length);
    }
  }
  await page.goto(`${origen}/apgedys/provisiones`);
  await expect(page.locator(".pp")).toContainText("Provisiones previas");
  await expect(page.locator(".pp")).not.toContainText("Informe (Excel)");
  await captura(page, "PD05");
});
