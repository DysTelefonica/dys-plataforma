import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { PENDIENTES, pendientesDe, seccionesPara } from "../src/web/pendientes/lista.js";
import { EVIDENCIAS, test, titulo } from "./ayudas.js";

const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de AGEDYS" });
const enPantalla = (p: Page) =>
  p
    .getByRole("main")
    .locator("[data-pendiente]")
    .evaluateAll((botones) => botones.map((b) => b.getAttribute("data-pendiente")));

/** Opens a page as a person would: through its entry in the menu. */
async function entrar(p: Page, ruta: string, nombre: string) {
  await menu(p).getByRole("link", { name: nombre, exact: true }).click();
  await expect(p.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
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
      await expect(boton).toHaveAttribute("aria-disabled", "true");
      await expect(boton.locator("span")).toHaveText(pendiente.nombre);
      await expect(boton.locator("small.pd")).toHaveText("Próximamente");
      if (pendiente.condicion) await expect(boton).toContainText(pendiente.condicion);
      vistas += 1;
    }
    expect((await enPantalla(p)).length, pagina.ruta).toBe(
      pendientesDe(pagina.ruta, "administrador").length,
    );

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
