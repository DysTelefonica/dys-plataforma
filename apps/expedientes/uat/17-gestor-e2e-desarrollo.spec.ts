import { readdirSync } from "node:fs";
import type { APIResponse, Page } from "@playwright/test";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT del Gestor E2E: casos de desarrollo (ED*). Datos de uat/datos/preparacion-gestor-e2e.sql (familias
 * UATGE01 a UATGE07, ids 9601-9653). Los casos que escriben (ED02, ED03) usan familias distintas de las de los
 * casos de usuario (EU08, EU09), de modo que se pueden ejecutar solos y en cualquier orden.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-gestor-e2e.sql"));

const COLA = "expedientes_legacy.tbe2ecola";
const ENLACES = "expedientes_legacy.tbe2eenlaces";
const EXPEDIENTES = "expedientes_legacy.tbexpedientes";

const enlace = (page: Page, nemotecnico: string) =>
  page
    .getByRole("table", { name: "Enlaces E2E (expedientes raíz)" })
    .getByRole("row", { name: new RegExp(nemotecnico) });

const carpetaE2e = () => {
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  return carpeta;
};

async function cuerpo(res: APIResponse): Promise<string> {
  return (await res.body()).toString("utf8");
}

async function iniciarVerComo(page: Page, motivo: string) {
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill(motivo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();
}

test(titulo("ED01"), async ({ page }) => {
  const reg = new Registro("ED01");
  const fila = `SELECT idexpediente, tipoorigen, estado, estadoimportacion, idusuarioorigen, hashdetectado ~ '^\\d{10}$' AS con_hash, jsongenerado IS NOT NULL AS con_json, ordinale2e FROM ${COLA} WHERE idexpediente = 9601 ORDER BY idcola;`;
  const hashes = `SELECT hashactual IS NULL, hashultimaexportacion IS NULL FROM ${EXPEDIENTES} WHERE idexpediente = 9601;`;

  reg.nota("Paso 1: cola de la raíz 9601, carpeta de entrada de E2E y hashes antes de exportar");
  const antes = psql(reg, fila);
  const ficheros = readdirSync(carpetaE2e());
  reg.literal("ls <carpeta de entrada de E2E>", ficheros.join("\n") || "(vacía)");
  const hashesAntes = psql(reg, hashes).filas;

  reg.nota("Paso 2: «Exportar a E2E ahora» sobre UATGE01 desde la pantalla");
  await iniciarSesion(page, "tramitadora");
  await page.getByRole("link", { name: "Gestor E2E" }).click();
  await page.getByLabel("Buscar", { exact: true }).fill("UATGE01");
  await enlace(page, "UATGE01").click();
  await page.getByRole("button", { name: "Exportar a E2E ahora", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "encolado" })).toBeVisible();

  reg.nota("Paso 3: una fila nueva con los valores del contrato y los cuatro miembros en el JSON");
  const despues = psql(reg, fila);
  expect(despues.filas).toHaveLength(antes.filas.length + 1);
  const nueva = despues.filas[despues.filas.length - 1] ?? [];
  expect(nueva.slice(0, 7)).toEqual([
    "9601",
    "Manual",
    "Pendiente",
    "Pendiente",
    "900003",
    "t",
    "t",
  ]);
  const json = psql(
    reg,
    `SELECT jsongenerado FROM ${COLA} WHERE idexpediente = 9601 ORDER BY idcola DESC LIMIT 1;`,
  ).texto;
  for (const miembro of ["UATGE01", "UATGE01_L01", "UATGE01_L01_B01", "UATGE01_L02"]) {
    expect(json).toContain(miembro);
  }

  reg.nota("Paso 4: ni fichero en la carpeta ni hashes tocados");
  expect(readdirSync(carpetaE2e())).toEqual(ficheros);
  expect(psql(reg, hashes).filas).toEqual(hashesAntes);

  reg.nota("Paso 5: una segunda exportación inserta otra fila con otro ordinal (sin deduplicar)");
  await page.getByRole("button", { name: "Exportar a E2E ahora", exact: true }).click();
  await expect.poll(() => psql(reg, fila).filas.length).toBe(antes.filas.length + 2);
  const ordinales = psql(reg, fila).filas.map((f) => f[7]);
  expect(new Set(ordinales).size).toBe(ordinales.length);
});

test(titulo("ED02"), async ({ page }) => {
  const reg = new Registro("ED02");
  const ordinales = `SELECT idexpediente, ordinale2e FROM ${EXPEDIENTES} WHERE idexpediente IN (9641, 9642) ORDER BY idexpediente;`;
  const resto = `SELECT (SELECT count(*) FROM ${COLA} WHERE idexpediente IN (9641, 9642)) AS cola, (SELECT count(*) FROM ${ENLACES} WHERE idexpediente IN (9641, 9642)) AS enlaces, (SELECT count(*) FROM ${EXPEDIENTES} WHERE idexpediente = 9641 AND (hashactual IS NOT NULL OR hashultimaexportacion IS NOT NULL)) AS hashes;`;

  reg.nota("Paso 1: ordinales de la familia 9641 y estado de la cola, los enlaces y los hashes");
  const antes = psql(reg, ordinales).filas;
  expect(antes).toEqual([
    ["9641", "5641"],
    ["9642", ""],
  ]);
  const restoAntes = psql(reg, resto).filas;

  reg.nota("Paso 2: POST /api/expedientes/9641/e2e/json como tramitadora");
  await iniciarSesion(page, "tramitadora");
  const res = await page.request.post("/api/expedientes/9641/e2e/json");
  reg.literal(
    "POST /api/expedientes/9641/e2e/json",
    `HTTP ${res.status()}\ncontent-type: ${res.headers()["content-type"]}\ncontent-disposition: ${res.headers()["content-disposition"]}`,
  );
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(
    /^attachment; filename="E2E_Expediente_9641_\d{14}\.json"$/,
  );

  reg.nota("Paso 3: sin BOM y JSON válido con los dos miembros");
  const bytes = await res.body();
  reg.literal("primeros bytes", [...bytes.subarray(0, 8)].map((b) => b.toString(16)).join(" "));
  expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  const texto = await cuerpo(res);
  expect(() => JSON.parse(texto)).not.toThrow();
  expect(texto).toContain("UATGE06");
  expect(texto).toContain("UATGE06_L01");

  reg.nota("Paso 4: el lote sin ordinal lo recibe y queda guardado; lo demás no cambia");
  const despues = psql(reg, ordinales).filas;
  expect(despues[0]).toEqual(["9641", "5641"]);
  expect(despues[1]?.[1]).toMatch(/^\d+$/);
  expect(psql(reg, resto).filas).toEqual(restoAntes);
});

test(titulo("ED03"), async ({ page }) => {
  const reg = new Registro("ED03");
  const enlaces = `SELECT idexpediente, ordinale2e, fechabaja IS NOT NULL AS baja, idusuariobaja, motivobaja FROM ${ENLACES} WHERE idexpediente IN (9651, 9652, 9653) ORDER BY idexpediente;`;
  const intacto = `SELECT (SELECT count(*) FROM ${COLA}) AS cola, (SELECT string_agg(idexpediente || ':' || coalesce(ordinale2e::text, '-'), ',' ORDER BY idexpediente) FROM ${EXPEDIENTES} WHERE idexpediente IN (9651, 9652, 9653)) AS ordinales;`;

  reg.nota("Paso 1: enlaces vivos de la familia 9651, cola y ordinales antes de desvincular");
  const antes = psql(reg, enlaces).filas;
  expect(antes.map((f) => f[2])).toEqual(["f", "f", "f"]);
  const intactoAntes = psql(reg, intacto).filas;

  reg.nota("Paso 2: pulsar «Desvincular» sobre UATGE07 y cancelar la confirmación");
  await iniciarSesion(page, "tramitadora");
  await page.getByRole("link", { name: "Gestor E2E" }).click();
  await page.getByLabel("Buscar", { exact: true }).fill("UATGE07");
  await enlace(page, "UATGE07").click();
  await page.getByRole("button", { name: "Desvincular", exact: true }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toContainText("3 expedientes");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  expect(psql(reg, enlaces).filas).toEqual(antes);

  reg.nota("Paso 3: confirmar: los tres enlaces quedan de baja con el motivo del Gestor");
  await page.getByRole("button", { name: "Desvincular", exact: true }).click();
  await dialogo.getByRole("button", { name: "Desvincular", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "desvinculados de E2E" })).toBeVisible();
  const despues = psql(reg, enlaces).filas;
  expect(despues).toEqual([
    ["9651", "5651", "t", "900003", "Baja desde form de Gestión"],
    ["9652", "5652", "t", "900003", "Baja desde form de Gestión"],
    ["9653", "5653", "t", "900003", "Baja desde form de Gestión"],
  ]);

  reg.nota(
    "Paso 4: la cola no cambia; el ordinal de cada expediente de la familia queda a NULL (como DesvincularFamilia del Access) y el del enlace se conserva",
  );
  expect(psql(reg, intacto).filas).toEqual([[intactoAntes[0]?.[0], "9651:-,9652:-,9653:-"]]);
});

test(titulo("ED04"), async ({ page }) => {
  const reg = new Registro("ED04");
  const exportar = "/api/expedientes/9601/e2e/exportar";
  const filas = () => psql(reg, `SELECT count(*) FROM ${COLA};`).filas[0]?.[0];
  const registrar = (nombre: string, res: APIResponse, texto: string) =>
    reg.literal(`${nombre} -> ${res.status()}`, texto);

  reg.nota("Paso 1: persona técnica");
  await iniciarSesion(page, "tecnico");
  const base = filas();
  for (const [nombre, res] of [
    ["GET /api/e2e/enlaces", await page.request.get("/api/e2e/enlaces")],
    ["GET /api/e2e/cola", await page.request.get("/api/e2e/cola")],
    [`POST ${exportar}`, await page.request.post(exportar)],
  ] as const) {
    const texto = await cuerpo(res);
    registrar(nombre, res, texto);
    expect(res.status()).toBe(403);
    expect(JSON.parse(texto)).toEqual({
      error: "Solo las personas tramitadoras pueden usar el Gestor E2E.",
    });
  }
  expect(filas()).toBe(base);
  await page.context().clearCookies();

  reg.nota("Paso 2: administradora en «Ver como Tramitadora»: lectura sí, escritura no");
  await iniciarVerComo(page, "Prueba UAT ED04");
  const lectura = await page.request.get("/api/e2e/enlaces");
  registrar("GET /api/e2e/enlaces (Ver como)", lectura, "(lista)");
  expect(lectura.status()).toBe(200);
  const escritura = await page.request.post(exportar);
  const textoVerComo = await cuerpo(escritura);
  registrar(`POST ${exportar} (Ver como)`, escritura, textoVerComo);
  expect(escritura.status()).toBe(403);
  expect(textoVerComo).toContain("Solo lectura: estás viendo como otra persona");
  expect(filas()).toBe(base);

  reg.nota(
    "Paso 3: «Actuar como Tramitadora»: sin confirmación 428, con ella 200 y una fila nueva",
  );
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  await page.getByRole("dialog").getByLabel("Motivo para actuar").fill("Prueba UAT ED04 actuando");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a actuar como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
  const sin = await page.request.post(exportar);
  registrar(`POST ${exportar} (Actuar, sin X-Confirmar-Actuar)`, sin, await cuerpo(sin));
  expect(sin.status()).toBe(428);
  expect(filas()).toBe(base);
  const con = await page.request.post(exportar, { headers: { "X-Confirmar-Actuar": "1" } });
  registrar(`POST ${exportar} (Actuar, con X-Confirmar-Actuar: 1)`, con, await cuerpo(con));
  expect(con.status()).toBe(200);
  expect(Number(filas())).toBe(Number(base) + 1);
});

test(titulo("ED05"), async ({ page }) => {
  const reg = new Registro("ED05");
  reg.nota("Paso 1: filas de la cola según SQL (sembradas 8001-8003 y las de ED01)");
  psql(
    reg,
    `SELECT idcola, idexpediente, ordinale2e, estado, estadoimportacion FROM ${COLA} ORDER BY idcola DESC LIMIT 60;`,
  );
  const sql = psql(
    reg,
    `SELECT idcola, ordinale2e FROM ${COLA} ORDER BY fechadeteccion DESC, idcola DESC LIMIT 50;`,
  ).filas;

  reg.nota("Paso 2: GET /api/e2e/cola como tramitadora");
  await iniciarSesion(page, "tramitadora");
  const res = await page.request.get("/api/e2e/cola");
  expect(res.status()).toBe(200);
  const panel = (await res.json()) as {
    ayer: {
      totales: Record<string, number>;
      filas: { idCola: number; ordinal: number; estado: string; estadoImportacion: string }[];
    };
    ahora: { filas: { idCola: number; ordinal: number }[] };
  };
  reg.literal(
    "GET /api/e2e/cola (ayer.totales y filas de ayer)",
    JSON.stringify({ totales: panel.ayer.totales, filas: panel.ayer.filas }, null, 1),
  );

  reg.nota("Paso 3: AHORA lleva el ordinal de la fila de la cola, con 50 filas como máximo");
  expect(panel.ahora.filas.length).toBeLessThanOrEqual(50);
  expect(panel.ahora.filas.map((f) => [String(f.idCola), String(f.ordinal)])).toEqual(sql);

  reg.nota("Paso 4: AYER devuelve 8001 y 8002 una vez cada una y totales coherentes");
  const ids = panel.ayer.filas.map((f) => f.ordinal).sort();
  expect(ids).toEqual([8001, 8002]);
  expect(panel.ayer.totales).toEqual({ total: 2, pendientes: 0, procesadas: 1, fallidas: 1 });
});

test(titulo("ED06"), async () => {
  const reg = new Registro("ED06");
  reg.nota("Paso 1: pruebas de la API del Gestor E2E y de la lógica de la pantalla");
  const resumen = vitest(reg, "tests/e2e-gestor.test.ts", "src/web/gestor-e2e.test.ts");
  expect(resumen).toMatch(/passed/);
  expect(resumen).not.toMatch(/failed/);
});
