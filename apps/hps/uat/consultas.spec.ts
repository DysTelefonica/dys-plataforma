import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";

const RESPUESTA_INDICADORES = {
  titulo: "Indicadores agregados",
  columnas: [
    { id: "indicador", etiqueta: "Indicador" },
    { id: "valor", etiqueta: "Total" },
  ],
  filas: [
    { indicador: "Usuarios HPS activos", valor: 3 },
    { indicador: "Personas con HPS a punto de caducar (9 meses)", valor: 1 },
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
    .getByRole("link", { name: "Consultas especializadas" })
    .click();

  await expect(p.getByRole("heading", { name: "Consultas", level: 1 })).toBeVisible();
  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await expect(rail.getByRole("button", { name: /^\d+\./ })).toHaveCount(10);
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

const RESPUESTA = {
  titulo: "Resultado de prueba",
  columnas: [{ id: "persona", etiqueta: "Persona" }],
  filas: [{ persona: "Persona Prueba01" }],
};

/** Answers one preset with a fixed row and records the query string that the page sends. */
const registrarPeticiones = async (p: Page, preset: string, respuesta: object = RESPUESTA) => {
  const peticiones: string[] = [];
  await p.route("**/hps/api/consultas/indicadores*", (ruta) =>
    ruta.fulfill({ json: RESPUESTA_INDICADORES }),
  );
  await p.route(`**/hps/api/consultas/${preset}*`, (ruta) => {
    peticiones.push(new URL(ruta.request().url()).search);
    return ruta.fulfill({ json: respuesta });
  });
  return peticiones;
};

test(titulo("CO03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const peticiones = await registrarPeticiones(p, "persona");

  await p.goto(`${url}/hps/consultas`);
  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await rail.getByRole("button", { name: "3. Por nombre y DNI" }).click();
  const poblacion = rail.getByLabel("Población");
  await expect(poblacion).toHaveCount(1);
  await expect(poblacion).toHaveValue("");
  await rail.getByLabel("Nombre, apellidos o DNI").fill("Prueba01");
  await rail.getByRole("button", { name: "Ejecutar consulta" }).click();
  await expect.poll(() => peticiones).toEqual(["?q=Prueba01"]);

  await poblacion.selectOption("activo");
  await rail.getByRole("button", { name: "Ejecutar consulta" }).click();
  await expect.poll(() => peticiones).toEqual(["?q=Prueba01", "?q=Prueba01&poblacion=activo"]);

  await p.getByRole("button", { name: "Copiar filtros (URL)" }).click();
  await expect(p.getByRole("status")).toContainText("Filtros copiados");
  const enlace = await p.evaluate(() => navigator.clipboard.readText());
  expect(enlace).toBe(`${url}/hps/consultas?preset=persona&q=Prueba01&poblacion=activo`);

  await p.goto(enlace);
  await expect(p.getByRole("cell", { name: "Persona Prueba01" })).toBeVisible();
  await expect(rail.getByLabel("Nombre, apellidos o DNI")).toHaveValue("Prueba01");
  await expect(poblacion).toHaveValue("activo");
  expect(peticiones.at(-1)).toBe("?q=Prueba01&poblacion=activo");
  await captura(p, "CO03");
});

test(titulo("CO04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  const peticiones = await registrarPeticiones(p, "caducidades");

  await p.goto(`${url}/hps/consultas`);
  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await rail.getByRole("button", { name: "2. Caducidades próximas" }).click();
  await expect(rail.getByLabel("Meses hacia delante")).toHaveValue("9");
  await rail.getByRole("button", { name: "Ejecutar consulta" }).click();
  await expect.poll(() => peticiones).toEqual(["?poblacion=activo&situacion=proximas&meses=9"]);

  await p.goto(
    `${url}/hps/consultas?preset=caducidades&poblacion=subcontratas&situacion=caducadas`,
  );
  await expect(p.getByRole("cell", { name: "Persona Prueba01" })).toBeVisible();
  await expect(rail.getByLabel("Población")).toHaveValue("subcontratas");
  await expect(rail.getByLabel("Situación")).toHaveValue("caducadas");
  await expect(rail.getByLabel("Meses hacia delante")).toHaveCount(0);
  expect(peticiones.at(-1)).toBe("?poblacion=subcontratas&situacion=caducadas");
  await captura(p, "CO04");
});

const FILA_ESTADO = {
  ID: 1,
  DNI: "00000001A",
  Usuario: "Persona Prueba01 Uno",
  "Empresa usuario": "Empresa Prueba01 S.A.",
  "Empresa tramitadora": "Empresa Prueba02 S.L.",
  Expediente: "EXP-2026-0012",
  "HPS Nacional": "A punto de Caducar con Renovación<>No Con Solicitud",
  "HPS OTAN": "Caducada con Renovación<>No Sin Solicitud",
  "HPS UE": "Pendiente de Renovación",
  "HPS ESA": null,
  "Requiere curso": "No",
  Semáforo: "Verde",
  "Referencia baja": "REF-PRUEBA-01",
};

test(titulo("CO05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioCalidad: true } });
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const peticiones = await registrarPeticiones(p, "estado", {
    titulo: "Personal activo por estado",
    columnas: Object.keys(FILA_ESTADO).map((c) => ({ id: c, etiqueta: c })),
    filas: [FILA_ESTADO],
  });

  await p.goto(`${url}/hps/consultas?preset=cursos&estado=caducado`);
  const rail = p.getByRole("complementary", { name: "Selector de consulta especializada" });
  await rail.getByRole("button", { name: "10. Personal activo por estado" }).click();
  const estado = rail.getByLabel("Estado", { exact: true });
  await expect(estado).toHaveValue("cualquiera");
  await expect(estado.locator("option")).toHaveCount(10);
  const ejecutar = rail.getByRole("button", { name: "Ejecutar consulta" });
  await ejecutar.click();
  await expect.poll(() => peticiones).toEqual([""]);

  await estado.selectOption("A punto de Caducar");
  await rail.getByLabel("Nombre exacto de la empresa del usuario").fill("Empresa Prueba01 S.A.");
  await rail.getByLabel("Grado OTAN").selectOption("No Posee");
  await rail.getByLabel("Grados y especialidad").selectOption("Y");
  await ejecutar.click();
  const filtros =
    "estado=A+punto+de+Caducar&empresausuario=Empresa+Prueba01+S.A.&otan=No+Posee&operador=Y";
  await expect.poll(() => peticiones).toEqual(["", `?${filtros}`]);

  await p.getByRole("button", { name: "Copiar filtros (URL)" }).click();
  await expect(p.getByRole("status")).toContainText("Filtros copiados");
  const enlace = await p.evaluate(() => navigator.clipboard.readText());
  expect(enlace).toBe(`${url}/hps/consultas?preset=estado&${filtros}`);

  await p.goto(enlace);
  await expect(p.getByRole("cell", { name: "Persona Prueba01 Uno" })).toBeVisible();
  await expect(estado).toHaveValue("A punto de Caducar");
  await expect(rail.getByLabel("Nombre exacto de la empresa del usuario")).toHaveValue(
    "Empresa Prueba01 S.A.",
  );
  await expect(rail.getByLabel("Grado OTAN")).toHaveValue("No Posee");
  await expect(rail.getByLabel("Grados y especialidad")).toHaveValue("Y");
  expect(peticiones.at(-1)).toBe(`?${filtros}`);

  for (const [nombre, width, height] of [
    ["-390", 390, 844],
    ["-1366", 1366, 768],
  ] as const) {
    await p.setViewportSize({ width, height });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // Words are never split: a DNI takes one line, and the table scrolls inside its own box.
    const lineasDni = await p.getByRole("cell", { name: FILA_ESTADO.DNI }).evaluate((celda) => {
      const texto = document.createRange();
      texto.selectNodeContents(celda);
      return texto.getClientRects().length;
    });
    expect(lineasDni).toBe(1);
    const panel = p.getByRole("region", { name: "Resultados de consulta" });
    expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await captura(p.locator("main"), "CO05", nombre);
  }

  // The values of this form are not valid in the others: they must not travel with the change.
  await rail.getByRole("button", { name: "1. Por grado y ámbito" }).click();
  await expect(rail.getByLabel("Grado OTAN")).toHaveValue("cualquiera");
});
