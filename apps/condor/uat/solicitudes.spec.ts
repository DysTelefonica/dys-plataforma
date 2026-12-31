import { expect, type Page } from "@playwright/test";
import { captura, respuestaDeMe, testConBase as test, titulo } from "./ayudas.js";

const CALIDAD = { permisos: { EsUsuarioCalidad: true }, cambios: { sub: "900002" } };
const ADMIN = { permisos: { EsUsuarioAdministrador: true }, cambios: { sub: "900001" } };
const TECNICO = { permisos: { EsUsuarioTecnico: true }, cambios: { sub: "900003" } };

const lista = (p: Page) => p.getByRole("region", { name: "Resultados de solicitudes" });
const rail = (p: Page) =>
  p.getByRole("complementary", { name: "Filtros de búsqueda de solicitudes" });
const detalle = (p: Page) => p.getByRole("complementary", { name: "Vista previa de la solicitud" });
const items = (p: Page) => lista(p).locator(".sol-item");

test(titulo("SO01"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/condor/solicitudes`));
  expect(me.estado).toBe(200);
  await expect(p.getByRole("heading", { name: "Solicitudes", level: 1 })).toBeVisible();
  await expect(rail(p)).toBeVisible();
  await expect(lista(p)).toContainText("4 solicitudes");
  await expect(items(p)).toHaveCount(4);

  const primera = items(p).first();
  await expect(primera).toHaveAttribute("aria-pressed", "true");
  await expect(primera).toContainText("CDCASUB-2026-0019");

  await expect(detalle(p)).toBeVisible();
  await expect(
    detalle(p).getByRole("heading", { name: "CDCASUB-2026-0019", level: 2 }),
  ).toBeVisible();
  await expect(detalle(p)).toContainText("EXP-2026-0210");
  await expect(detalle(p)).toContainText("Subcontratista Prueba D");
  await expect(detalle(p)).toContainText("1 fichero en 1 etapa");
  await expect(detalle(p)).toContainText("Ninguna");
  await expect(detalle(p)).toContainText("Modificación: pendiente de subsanar");

  await items(p).filter({ hasText: "PC-2026-0142" }).click();
  await expect(detalle(p).getByRole("heading", { name: "PC-2026-0142", level: 2 })).toBeVisible();
  await expect(detalle(p)).toContainText("Suministrador Prueba A");
  await expect(detalle(p)).toContainText("2 ficheros en 1 etapa");
  await expect(detalle(p)).toContainText("NC-2026-0041 (id 41)");

  await detalle(p).getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(detalle(p)).toHaveCount(0);
  await items(p).filter({ hasText: "PC-2026-0142" }).click();
  await expect(detalle(p)).toBeVisible();

  await captura(p, "SO01");
});

test(titulo("SO02"), async ({ page: p, abrir }) => {
  const puerta = await abrir(ADMIN);
  await p.goto(`${puerta.url}/condor/solicitudes`);

  await rail(p).getByRole("radio", { name: "Todas las solicitudes" }).check();
  await expect(items(p)).toHaveCount(6);

  // The checkbox state comes from the URL, so it settles after the click: `check()` reads it too early.
  const tipoPcSub = rail(p).getByRole("checkbox", { name: /PC_SUB · Concesión Subcontratista/ });
  await tipoPcSub.click();
  await expect(tipoPcSub).toBeChecked();
  await expect(lista(p)).toContainText("1 solicitud");
  await expect(items(p)).toHaveCount(1);
  await expect(items(p).first()).toContainText("PCSUB-2026-0031");
  await expect(
    detalle(p).getByRole("heading", { name: "PCSUB-2026-0031", level: 2 }),
  ).toBeVisible();
  await expect(detalle(p)).toContainText("Desarrollo técnico: pendiente de completar");
  expect(new URL(p.url()).searchParams.get("tipos")).toBe("PC_SUB");

  await captura(p, "SO02");
});

test(titulo("SO03"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  await p.goto(`${puerta.url}/condor/solicitudes`);
  await expect(items(p)).toHaveCount(4);

  await rail(p).getByLabel("Código, expediente o nemotécnico").fill("ZZZ-SIN-RESULTADOS");
  await rail(p).getByRole("button", { name: "Buscar" }).click();
  await expect(lista(p)).toContainText("No hay solicitudes que coincidan con estos filtros.");
  await expect(detalle(p)).toHaveCount(0);

  await lista(p).getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(items(p)).toHaveCount(4);
  await expect(detalle(p)).toBeVisible();

  await captura(p, "SO03");
});

test(titulo("SO04"), async ({ page: p, abrir }) => {
  const puerta = await abrir(TECNICO);
  await p.goto(`${puerta.url}/condor/solicitudes`);

  await expect(lista(p)).toContainText("1 solicitud");
  await expect(items(p)).toHaveCount(1);
  await expect(items(p).first()).toContainText("PCSUB-2026-0031");

  await rail(p).getByRole("radio", { name: "Todas las solicitudes" }).check();
  await expect(lista(p)).toContainText("4 solicitudes");
  await expect(items(p)).toHaveCount(4);
  await expect(lista(p)).toContainText("CDCA-2026-0074");
  await expect(lista(p)).not.toContainText("CDCASUB-2026-0019");
  await expect(lista(p)).not.toContainText("PC-2026-0118");

  await captura(p, "SO04");
});

test(titulo("SO05"), async ({ page: p, abrir }) => {
  const puerta = await abrir(CALIDAD);
  await p.goto(`${puerta.url}/condor/solicitudes`);
  await expect(items(p)).toHaveCount(4);

  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Exportar Excel" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^solicitudes-condor(?:-.*)?\.xlsx$/);
  const ruta = await descarga.path();
  expect(ruta).toBeTruthy();
  const { statSync } = await import("node:fs");
  expect(statSync(ruta as string).size).toBeGreaterThan(500);

  await captura(p, "SO05");
});

test(titulo("SO06"), async ({ page: p, abrir }) => {
  const puerta = await abrir({
    permisos: { EsUsuarioCalidad: true },
    cambios: {
      sub: "900002",
      suplantacion: {
        actor_id_lanzadera: "7",
        actor_nombre: "Persona Prueba09",
        modo: "ver",
      },
    },
  });
  await p.goto(`${puerta.url}/condor/solicitudes`);
  const franja = p.getByLabel("Suplantación activa: solo lectura");
  await expect(franja).toBeVisible();
  await expect(franja).toContainText("Persona Prueba01");
  await expect(p.getByText("Quien mira es Persona Prueba09")).toBeVisible();
  await expect(franja).toContainText("Solo lectura");
  await expect(items(p)).toHaveCount(4);
  await expect(detalle(p)).toBeVisible();

  await captura(p, "SO06");
});
