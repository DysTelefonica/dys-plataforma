import { expect } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

const RESPUESTA_INDICADORES = {
  titulo: "Indicadores agregados",
  columnas: [
    { id: "indicador", etiqueta: "Indicador" },
    { id: "valor", etiqueta: "Total" },
  ],
  filas: [
    { indicador: "Usuarios HPS activos", valor: 3 },
    { indicador: "Caducidades en 90 días", valor: 1 },
  ],
};

const RESPUESTA_GRADO = {
  titulo: "Personal activo · grado Nacional Secreto",
  columnas: [
    { id: "persona", etiqueta: "Persona" },
    { id: "grado", etiqueta: "Grado" },
    { id: "curso", etiqueta: "Curso" },
  ],
  filas: [{ persona: "Persona Prueba01", grado: "Secreto", curso: "Vigente" }],
};

test(titulo("CO01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  await p.route("**/hps/api/consultas/indicadores*", (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(RESPUESTA_INDICADORES),
    }),
  );
  await p.route("**/hps/api/consultas/grado*", (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(RESPUESTA_GRADO),
    }),
  );

  let rutaExcel = "";
  await p.route("**/hps/api/consultas/grado/exportar.xlsx*", (ruta) => {
    rutaExcel = ruta.request().url();
    return ruta.fulfill({
      status: 200,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      headers: { "content-disposition": 'attachment; filename="hps-consulta-grado.xlsx"' },
      body: Buffer.from("PK\x03\x04"),
    });
  });

  await p.goto(`${url}/hps/`);
  await p
    .getByRole("navigation", { name: "Menú principal de HPS" })
    .getByRole("link", { name: "Consultas (9 filtros)" })
    .click();

  await expect(p.getByRole("heading", { name: "Consultas", level: 1 })).toBeVisible();
  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await expect(rail.getByRole("button", { name: /^\d+\./ })).toHaveCount(9);
  await expect(p.getByText("2 registros encontrados")).toBeVisible();

  await rail.getByLabel("Grado Nacional").selectOption("Secreto");
  await rail.getByRole("button", { name: "Ejecutar consulta" }).click();

  await expect(p.getByRole("heading", { name: RESPUESTA_GRADO.titulo, level: 2 })).toBeVisible();
  await expect(p.getByText("1 registro encontrado")).toBeVisible();
  await expect(p.getByRole("cell", { name: "Persona Prueba01" })).toBeVisible();
  await expect(p.getByText("● Secreto")).toBeVisible();
  await expect(p.getByText("● Vigente")).toBeVisible();
  const botonExcel = p.getByRole("button", { name: "Exportar resultado a Excel" });
  await expect(botonExcel).toBeEnabled();
  await botonExcel.click();
  await expect.poll(() => rutaExcel).toContain("/hps/api/consultas/grado/exportar.xlsx");
  await captura(p, "CO01");
});

test(titulo("CO02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.route("**/hps/api/consultas/indicadores*", (ruta) =>
    ruta.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Base de datos no disponible." }),
    }),
  );

  await p.goto(`${url}/hps/consultas`);
  await expect(p.getByRole("alert")).toContainText("Base de datos no disponible.");

  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await rail.getByRole("button", { name: "3. Por nombre y DNI" }).click();
  await expect(p.getByRole("status")).toContainText("Complete los parámetros obligatorios");

  for (const [nombre, width, height] of [
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await captura(p, "CO02", nombre);
  }
});
