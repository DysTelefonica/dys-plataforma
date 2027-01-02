import type { Page } from "@playwright/test";
import {
  abrirFicha,
  expect,
  foto,
  iniciarSesion,
  pestana,
  test,
  titulo,
  valorCampo,
} from "./ayudas";

const BOTONES_EDICION = /^(Editar|Añadir hito|Registrar|Eliminar|Añadir empresa|Mover|Quitar)/;

test(`${titulo("U01")} [EXP-077/consultar-el-expediente-en-solo-lectura]`, async ({ page }) => {
  await iniciarSesion(page, "tecnico");
  await foto(page, "U01", "sesion-iniciada");
  await abrirFicha(page, 31);
  const panel = page.getByRole("tabpanel");
  for (const nombre of [
    "General",
    "Fechas",
    "Entidades",
    "Suministradores",
    "Hitos",
    "Modificados",
  ]) {
    await pestana(page, nombre).click();
    await expect(pestana(page, nombre)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: BOTONES_EDICION })).toHaveCount(0);
    if (nombre === "Hitos") {
      await expect(panel.locator("form")).toHaveCount(0);
      await expect(panel.locator("table")).toBeVisible();
      await foto(page, "U01", "hitos-solo-tabla");
    }
    if (nombre === "Modificados") {
      await expect(panel.locator("form")).toHaveCount(0);
      await expect(panel.locator("table")).toBeVisible();
      await foto(page, "U01", "modificados-solo-tabla");
    }
    if (nombre === "Suministradores") {
      await expect(panel).toContainText(
        "Solo lectura. Las empresas del expediente se consultan aquí; para modificarlas utilice, por ahora, la aplicación de Access.",
      );
      await expect(panel.locator(".fi-arbol")).toBeVisible();
      await foto(page, "U01", "suministradores-solo-lectura");
    }
  }
  // Por otra vía, el servidor lo rechaza.
  const respuesta = await page.request.put("/api/expedientes/31", { data: {} });
  expect(respuesta.status()).toBe(403);
  expect(await respuesta.text()).toContain(
    "Solo las personas tramitadoras pueden modificar la cabecera del expediente.",
  );
  await foto(page, "U01", "estado-final");
});

test(titulo("U02"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 31);
  const panel = page.getByRole("tabpanel");
  for (const nombre of ["General", "Fechas"]) {
    await pestana(page, nombre).click();
    await expect(page.getByRole("button", { name: "Editar", exact: true })).toBeVisible();
    await foto(page, "U02", `${nombre.toLowerCase()}-editar`);
  }

  await pestana(page, "Hitos").click();
  await expect(panel.getByRole("button", { name: "Añadir hito" })).toBeVisible();
  const filasHitos = panel.locator("tbody tr");
  const nHitos = await filasHitos.count();
  expect(nHitos).toBeGreaterThan(0);
  await expect(panel.getByRole("button", { name: /^Eliminar/ })).toHaveCount(nHitos);
  await foto(page, "U02", "hitos");

  await pestana(page, "Modificados").click();
  await expect(panel.getByRole("button", { name: "Registrar", exact: true })).toBeVisible();
  const nMod = await panel.locator("tbody tr").count();
  expect(nMod).toBeGreaterThan(0);
  await expect(panel.getByRole("button", { name: /^Editar/ })).toHaveCount(nMod);
  await expect(panel.getByRole("button", { name: /^Eliminar/ })).toHaveCount(nMod);
  await foto(page, "U02", "modificados");

  await pestana(page, "Suministradores").click();
  await expect(panel.getByLabel("Buscar empresa")).toBeVisible();
  const nEmpresas = await panel.locator(".fi-nodo").count();
  expect(nEmpresas).toBeGreaterThan(0);
  await expect(panel.getByRole("button", { name: "Quitar de expediente" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Mover", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Ver detalle" })).toBeVisible();
  await foto(page, "U02", "suministradores");

  await pestana(page, "Entidades").click();
  await expect(panel.getByRole("combobox", { name: /^Añadir / })).toHaveCount(5);
  await expect(panel.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Añadir responsable", exact: true }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Añadir anualidad" })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Quitar/ }).first()).toBeVisible();
  await expect(
    panel.getByRole("checkbox", { name: /^Jefe de proyecto para / }).first(),
  ).toBeEnabled();
  await foto(page, "U02", "entidades-editable");
});

async function empezarVerComo(page: Page, id: string) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT de la ficha");
  await expect(dialogo.getByLabel("30 min")).toBeChecked();
  await foto(page, id, "dialogo-ver-como");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

test(titulo("U03"), async ({ page }) => {
  await empezarVerComo(page, "U03");
  const aviso = page.getByLabel("Suplantación activa: solo lectura");
  await expect(aviso).toContainText(
    "Está viendo como Tramitadora 01 · Motivo: Prueba UAT de la ficha · Solo lectura · quedan",
  );
  await foto(page, "U03", "aviso-ver-como");
  await abrirFicha(page, 31);
  const panel = page.getByRole("tabpanel");
  for (const nombre of ["General", "Fechas", "Hitos", "Modificados", "Suministradores"]) {
    await pestana(page, nombre).click();
    await expect(page.getByRole("button", { name: BOTONES_EDICION })).toHaveCount(0);
    if (nombre === "Hitos" || nombre === "Modificados") {
      await expect(panel.locator("form")).toHaveCount(0);
    }
    if (nombre === "Suministradores") {
      await expect(panel).toContainText("Solo lectura en «Ver como».");
      await expect(panel).toContainText(
        "Las empresas del expediente no se pueden modificar mientras se consulta con la identidad de otra persona.",
      );
      await foto(page, "U03", "suministradores-solo-lectura");
    }
  }
  const respuesta = await page.request.put("/api/expedientes/31", { data: {} });
  expect(respuesta.status()).toBe(403);
  expect(await respuesta.text()).toContain("Solo lectura: está viendo como otra persona");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toHaveCount(0);
  await foto(page, "U03", "sesion-terminada");
});

test(titulo("U04"), async ({ page }) => {
  await empezarVerComo(page, "U04");
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toContainText(
    "Podrá hacer cambios en su nombre. Necesitamos un segundo motivo.",
  );
  await expect(dialogo).toContainText("hecho por Administradora 01 actuando como Tramitadora 01");
  await dialogo.getByLabel("Motivo para actuar").fill("Cambio UAT actuando como Tramitadora");
  await foto(page, "U04", "dialogo-actuar-como");
  await dialogo.getByRole("button", { name: "Empezar a actuar como Tramitadora" }).click();
  const aviso = page.getByLabel("Suplantación activa: actuando como otra persona");
  await expect(aviso).toContainText(
    "Actuando como Tramitadora 01 · cada acción queda firmada con su usuario",
  );
  await abrirFicha(page, 50);
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Observaciones").fill("Cambio UAT actuando como Tramitadora");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(valorCampo(page, "Observaciones")).toHaveText(
    "Cambio UAT actuando como Tramitadora",
  );
  await foto(page, "U04", "expediente-registrado");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  await expect(aviso).toHaveCount(0);
});

test(titulo("U35"), async ({ page }) => {
  await page.goto("/expedientes/31");
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("EXP-");
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toHaveCount(0);
  await foto(page, "U35", "sin-sesion-pide-acceso");
  const lectura = await page.request.get("/api/expedientes/31");
  expect(lectura.status()).toBe(401);
  expect(await lectura.text()).toContain("Sesión no iniciada.");
});
