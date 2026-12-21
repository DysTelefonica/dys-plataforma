import type { Page } from "@playwright/test";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT del informe de la tarea: casos de desarrollo (ID*). Datos de docs/uat/preparacion-informe-tarea.sql
 * (ids 9801-9811). Ningún caso escribe datos.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-informe-tarea.sql"));

const E = "expedientes_legacy.tbexpedientes e";
/** El día de hoy en Madrid, como lo calcula el servidor. */
const HOY = "(now() AT TIME ZONE 'Europe/Madrid')::date";
const HITOS = "expedientes_legacy.tbexpedienteshitos h";
const VENTANA_HITO = `h.fechahito >= ${HOY} AND h.fechahito < ${HOY} + 15`;

type Informe = {
  tipo: number;
  hoy: string;
  titulo: string;
  columnas: string[];
  filas: string[][];
};

async function informe(page: Page, tipo: number): Promise<Informe> {
  const res = await page.request.get(`/api/tareas/${tipo}/informe`);
  expect(res.status(), `tipo ${tipo}`).toBe(200);
  return (await res.json()) as Informe;
}

/** Los ids de cada tipo con las condiciones de `constructor.bas` (el tipo 3, uno por hito). */
const IDS: Record<number, string> = {
  1: `SELECT e.idexpediente FROM ${E} WHERE lower(e.aplicaestado) = 'sí' AND lower(e.estado) = 'desconocido' ORDER BY 1`,
  2: `SELECT e.idexpediente FROM ${E}
      WHERE e.fechafincontrato >= ${HOY} AND e.fechafincontrato < ${HOY} + 15
        AND (lower(e.esbasado) = 'sí' OR lower(e.esexpediente) = 'sí') ORDER BY 1`,
  3: `SELECT e.idexpediente FROM ${E} JOIN ${HITOS} ON h.idexpediente = e.idexpediente
      WHERE ${VENTANA_HITO} ORDER BY e.idexpediente, h.fechahito, h.idhitoexpediente`,
  4: `SELECT e.idexpediente FROM ${E}
      WHERE e.fechainiciocontrato IS NULL AND e.garantiameses IS NULL AND e.fechafincontrato IS NULL
        AND e.fechaadjudicacion IS NOT NULL AND lower(e.aplicaestado) <> 'no' ORDER BY 1`,
  5: `SELECT e.idexpediente FROM ${E}
      WHERE lower((SELECT string_agg(coalesce(nullif(s.nemotecnico, ''), s.nombre, ''), '|'
                                     ORDER BY x.idexpedientesuministrador)
                   FROM expedientes_legacy.tbexpedientessuministradores x
                   JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
                   WHERE x.idexpediente = e.idexpediente AND x.idpadre IS NULL
                     AND lower(x.contratistaprincipal) = 'sí')) = 'tsol'
        AND lower(e.adjudicado) = 'sí' AND e.cods4h IS NULL AND lower(e.aplicatareas4h) <> 'no'
      ORDER BY 1`,
  6: `SELECT e.idexpediente FROM ${E}
      WHERE e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL AND e.fechaoferta < ${HOY} - 44 ORDER BY 1`,
};

test(titulo("ID01"), async ({ page }) => {
  const reg = new Registro("ID01");
  await iniciarSesion(page, "tramitadora");
  for (const tipo of [1, 2, 3, 4, 5, 6]) {
    reg.nota(`Tipo ${tipo}`);
    const esperado = psql(reg, IDS[tipo] as string).filas.map((f) => f[0]);
    const { titulo: t, columnas, filas } = await informe(page, tipo);
    reg.literal(
      `GET /api/tareas/${tipo}/informe -> 200`,
      `título: ${t}\ncabeceras (${columnas.length}): ${columnas.join(" | ")}\nIDExp (${filas.length}): ${filas.map((f) => f[0]).join(", ")}`,
    );
    expect(filas.map((f) => f[0])).toEqual(esperado);
    for (const fila of filas) expect(fila).toHaveLength(columnas.length);
    const ids = filas.map((f) => Number(f[0]));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  }
});

test(titulo("ID02"), async ({ page }) => {
  const reg = new Registro("ID02");
  reg.nota("Paso 1: días para el fin con SQL (la mayor de certificación y fin, menos hoy)");
  const sql = `SELECT e.idexpediente, CASE WHEN e.fechafincontrato IS NOT NULL AND e.garantiameses IS NOT NULL
      THEN (greatest(e.fechafincontrato, coalesce(e.fechacertificacion, e.fechafincontrato))::date - ${HOY})::text
      ELSE '' END AS dias
    FROM ${E}
    WHERE e.fechafincontrato >= ${HOY} AND e.fechafincontrato < ${HOY} + 15
      AND (lower(e.esbasado) = 'sí' OR lower(e.esexpediente) = 'sí') ORDER BY 1;`;
  const esperado = psql(reg, sql).filas.map(([id, dias]) => [id, dias ?? ""]);
  expect(esperado.filter(([id]) => id && Number(id) >= 9802 && Number(id) <= 9804)).toEqual([
    ["9802", "9"],
    ["9803", "5"],
    ["9804", ""],
  ]);
  reg.nota("Paso 2: última columna del informe del tipo 2");
  await iniciarSesion(page, "tramitadora");
  const { columnas, filas } = await informe(page, 2);
  expect(columnas.at(-1)).toBe("Días para el FIN");
  const obtenido = filas.map((f) => [f[0], f.at(-1) ?? ""]);
  reg.literal("IDExp\tDías para el FIN", obtenido.map((f) => f.join("\t")).join("\n"));
  expect(obtenido).toEqual(esperado);
});

test(titulo("ID03"), async ({ page }) => {
  const reg = new Registro("ID03");
  reg.nota("Paso 1: hitos de la ventana de aviso");
  const hitos = psql(
    reg,
    `SELECT h.idexpediente, h.descripcion FROM ${HITOS} WHERE ${VENTANA_HITO} ORDER BY h.idexpediente, h.fechahito, h.idhitoexpediente;`,
  ).filas;
  const del9805 = psql(
    reg,
    `SELECT descripcion, fechahito::date - ${HOY} AS dias FROM ${HITOS} WHERE h.idexpediente = 9805 ORDER BY h.fechahito;`,
  ).filas;
  expect(del9805.map((f) => f[0])).toEqual([
    "Entrega de documentación",
    "Recepción parcial",
    "Hito fuera del plazo de aviso",
  ]);
  reg.nota("Paso 2: informe del tipo 3");
  await iniciarSesion(page, "tramitadora");
  const { columnas, filas } = await informe(page, 3);
  const i = columnas.indexOf("DESC. HITO");
  reg.literal(
    "GET /api/tareas/3/informe -> 200",
    `filas: ${filas.length}\n${filas.map((f) => `${f[0]}\t${f[i]}`).join("\n")}`,
  );
  expect(filas.map((f) => [f[0], f[i]])).toEqual(hitos.map(([id, d]) => [id, d ?? ""]));
  const suyas = filas.filter((f) => f[0] === "9805");
  expect(suyas.map((f) => [f[i], f.at(-1)])).toEqual([
    ["Entrega de documentación", "2"],
    ["Recepción parcial", "10"],
  ]);
});

test(titulo("ID04"), async ({ page }) => {
  const reg = new Registro("ID04");
  reg.nota("Paso 1: ofertas sin resolución y adjudicados de TSOL");
  const ofertas = psql(reg, IDS[6] as string).filas.map((f) => f[0]);
  const tsol = psql(reg, IDS[5] as string).filas.map((f) => f[0]);
  expect(tsol).toContain("9807");
  expect(ofertas).toEqual(expect.arrayContaining(["9808", "9811"]));
  reg.nota("Paso 2: informes de los tipos 5 y 6");
  await iniciarSesion(page, "tramitadora");
  const seis = await informe(page, 6);
  const cinco = await informe(page, 5);
  reg.literal(
    "IDExp de los informes",
    `tipo 6: ${seis.filas.map((f) => f[0]).join(", ")}\ntipo 5: ${cinco.filas.map((f) => f[0]).join(", ")}`,
  );
  expect(seis.filas.map((f) => f[0])).toEqual(ofertas);
  expect(cinco.filas.map((f) => f[0])).toEqual(tsol);
  expect(seis.filas.map((f) => f[0])).not.toContain("9807");
  expect(seis.titulo).toBe("EXPEDIENTES EN FASE DE OFERTA SIN RESOLUCIÓN POR MÁS DE 45 DÍAS");
});

test(titulo("ID05"), async ({ page }) => {
  const reg = new Registro("ID05");
  reg.nota("Paso 1: sin sesión");
  const sinSesion = await page.request.get("/api/tareas/2/informe");
  reg.literal("GET /api/tareas/2/informe (sin sesión)", `-> ${sinSesion.status()}`);
  expect(sinSesion.status()).toBe(401);

  reg.nota("Paso 2: recuentos antes y después de pedir los seis tipos");
  const cuenta = () =>
    psql(
      reg,
      "SELECT (SELECT count(*) FROM expedientes_legacy.tbexpedientes) AS expedientes, (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos) AS hitos;",
    ).filas[0];
  const antes = cuenta();
  await iniciarSesion(page, "tecnico");
  const tecnico = await informe(page, 2);
  for (const tipo of [1, 3, 4, 5, 6]) await informe(page, tipo);
  expect(cuenta()).toEqual(antes);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "tramitadora");
  expect(await informe(page, 2)).toEqual(tecnico);

  reg.nota("Paso 3: pruebas de Vitest de permisos, solo lectura y lista vacía");
  const resumen = vitest(
    reg,
    "tests/informe-tarea.test.ts",
    "-t",
    "sin sesión|es de lectura|lo ve una persona técnica|con la lista vacía",
  );
  expect(resumen).toMatch(/passed/);
  expect(resumen).not.toMatch(/failed/);
});

test(titulo("ID06"), async () => {
  const reg = new Registro("ID06");
  reg.nota("Paso 1: pruebas de la API y de las reglas de fechas y días");
  const resumen = vitest(reg, "tests/informe-tarea.test.ts", "src/shared/informe-tarea.test.ts");
  expect(resumen).toMatch(/passed/);
  expect(resumen).not.toMatch(/failed/);
});
