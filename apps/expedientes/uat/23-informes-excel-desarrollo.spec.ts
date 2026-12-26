import ExcelJS from "exceljs";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT de los informes Excel de la búsqueda: casos de desarrollo (XD*). Datos de
 * uat/datos/preparacion-informes-excel.sql (ids 9901-9910). Ningún caso escribe datos.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-informes-excel.sql"));

type Celda = ExcelJS.CellValue;
const CABECERAS_SIMPLE = [
  "Contratistas",
  "Tipo",
  "Título",
  "Nº Exp. Corto",
  "Ejército",
  "Estado",
  "Fecha Inicio",
  "Fecha Fin",
  "Jefe Proyecto",
  "Calidad",
  "Seguridad",
  "EnlazadoE2E",
  "OrdinalE2E",
];

async function libro(page: import("@playwright/test").Page, reg: Registro, ruta: string) {
  const res = await page.request.get(ruta);
  reg.literal(
    `GET ${ruta} -> ${res.status()}`,
    `Content-Disposition: ${res.headers()["content-disposition"]}`,
  );
  expect(res.status()).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await res.body()) as unknown as ArrayBuffer);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("El libro no tiene hoja");
  const cabeceras = (hoja.getRow(1).values as Celda[]).slice(1) as string[];
  const filas: Record<string, Celda>[] = [];
  hoja.eachRow((fila, n) => {
    if (n > 1) {
      filas.push(Object.fromEntries(cabeceras.map((c, i) => [c, fila.getCell(i + 1).value])));
    }
  });
  reg.literal(
    "Filas del libro",
    [
      cabeceras.join("¦"),
      ...filas.map((f) => cabeceras.map((c) => String(f[c] ?? "")).join("¦")),
    ].join("\n"),
  );
  return { hoja, cabeceras, filas };
}

test(titulo("XD01"), async ({ page }) => {
  const reg = new Registro("XD01");
  reg.nota("Paso 1: valores de 9903 y 9904 en las tablas");
  const tabla = psql(
    reg,
    `SELECT e.idexpediente, e.titulo, e.codexp, e.estado, e.fechainiciocontrato, e.fechafincontrato, uc.nombre AS calidad, coalesce(nullif(us.nombre, ''), 'N/A') AS seguridad
     FROM expedientes_legacy.tbexpedientes e
     LEFT JOIN expedientes.usuarios uc ON uc.id_lanzadera = e.idresponsablecalidad
     LEFT JOIN expedientes.usuarios us ON us.id_lanzadera = e.idresponsableseguridad
     WHERE e.idexpediente IN (9903, 9904) ORDER BY e.idexpediente;`,
  );
  expect(tabla.filas.map((f) => f[0])).toEqual(["9903", "9904"]);

  reg.nota("Paso 2: libro de la consulta simple con ids en otro orden");
  await iniciarSesion(page, "tramitadora");
  const { cabeceras, filas } = await libro(
    page,
    reg,
    "/api/busqueda/exportar?consulta=simple&ids=9910,9903,9904",
  );
  expect(cabeceras).toEqual(CABECERAS_SIMPLE);
  expect(filas.map((f) => f["Nº Exp. Corto"])).toEqual(["UAT-IN-10", "UAT-IN-03", "UAT-IN-04"]);

  reg.nota("Paso 3: comparación con las tablas");
  const completo = filas[1];
  const fila9903 = tabla.filas[0] ?? [];
  expect(completo?.Título).toBe(fila9903[1]);
  expect(completo?.Estado).toBe("En ejecución");
  expect((completo?.["Fecha Inicio"] as Date | undefined)?.toISOString().slice(0, 10)).toBe(
    fila9903[4]?.slice(0, 10),
  );
  expect((completo?.["Fecha Fin"] as Date | undefined)?.toISOString().slice(0, 10)).toBe(
    fila9903[5]?.slice(0, 10),
  );
  expect(completo?.Calidad).toBe(fila9903[6]);
  expect(completo?.Seguridad).toBe(fila9903[7]);
  expect(filas[2]?.Seguridad).toBe("N/A");
});

test(titulo("XD02"), async ({ page }) => {
  const reg = new Registro("XD02");
  reg.nota("Paso 1: responsables y enlaces E2E en las tablas");
  psql(
    reg,
    `SELECT r.idexpediente, u.nombre, r.esjefeproyecto, r.espreventa
     FROM expedientes_legacy.tbexpedientesresponsables r JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario
     WHERE r.idexpediente IN (9903, 9905) ORDER BY r.idexpediente, r.idexpedienteresponsable;`,
  );
  psql(
    reg,
    "SELECT l.idexpediente, l.ordinale2e AS ordinal_enlace, l.fechabaja, e.ordinale2e AS ordinal_expediente FROM expedientes_legacy.tbe2eenlaces l JOIN expedientes_legacy.tbexpedientes e USING (idexpediente) WHERE l.idexpediente IN (9903, 9904) ORDER BY 1;",
  );

  reg.nota("Paso 2: la consulta completa de 9903, 9905 y 9904");
  await iniciarSesion(page, "tramitadora");
  const completa = await libro(
    page,
    reg,
    "/api/busqueda/exportar?consulta=completa&ids=9903,9905,9904",
  );
  expect(completa.cabeceras.slice(-2)).toEqual(["EnlazadoE2E", "OrdinalE2E"]);
  expect(
    completa.filas.map((f) => [f["Jefe Proyecto"] ?? null, f.EnlazadoE2E, f.OrdinalE2E ?? null]),
  ).toEqual([
    [
      "Informes 01 JP (JP)|Informes 02 Preventa (Preventa)|Informes 03 Técnica (Técnico)|Informes 04 Doble (JP) (Preventa)",
      "Sí",
      4001,
    ],
    ["Informes 07 Genérico (Técnico)", "No", null],
    [null, "No", null],
  ]);

  reg.nota("Paso 3: sin «consulta» es la completa");
  const sin = await libro(page, reg, "/api/busqueda/exportar?ids=9903,9905,9904");
  expect(sin.cabeceras).toEqual(completa.cabeceras);
  expect(sin.cabeceras).toHaveLength(54);
});

test(titulo("XD03"), async ({ page }) => {
  const reg = new Registro("XD03");
  reg.nota("Paso 1: hijos de 9901 y 9906 en las tablas");
  psql(
    reg,
    "SELECT idexpediente, idexpedientepadre FROM expedientes_legacy.tbexpedientes WHERE idexpedientepadre IN (9901, 9902, 9906, 9907) ORDER BY idexpedientepadre, idexpediente;",
  );
  await iniciarSesion(page, "tramitadora");
  const base = "/api/busqueda/informe-unificado?consulta=simple&am=9906,9901&lo=9907&ba=9903";
  const codigos = async (extra: string) =>
    (await libro(page, reg, `${base}${extra}`)).filas.map((f) => f["Nº Exp. Corto"]);

  reg.nota("Paso 2: sin criterios");
  const todos = [6, 7, 8, 9, 1, 2, 3, 4, 10].map((n) => `UAT-IN-${String(n).padStart(2, "0")}`);
  expect(await codigos("")).toEqual(todos);

  reg.nota("Paso 3: con el contratista (criterio vivo) y con el estado (no lo es)");
  expect(await codigos("&contratista=UATINF")).toEqual([
    "UAT-IN-06",
    "UAT-IN-01",
    "UAT-IN-10",
    "UAT-IN-07",
    "UAT-IN-03",
  ]);
  expect(await codigos("&estado=Cerrado")).toEqual(todos);
});

test(titulo("XD04"), async ({ page }) => {
  const reg = new Registro("XD04");
  reg.nota("Paso 1: sin sesión");
  for (const ruta of [
    "/api/busqueda/informe-unificado?am=9901",
    "/api/busqueda/exportar?consulta=simple&ids=9903",
  ]) {
    const res = await page.request.get(ruta);
    reg.literal(`GET ${ruta} (sin sesión) -> ${res.status()}`, await res.text());
    expect(res.status()).toBe(401);
  }

  reg.nota("Paso 2: consulta no válida con sesión");
  await iniciarSesion(page, "tramitadora");
  const mala = await page.request.get("/api/busqueda/exportar?consulta=otra&ids=9903");
  const cuerpo = await mala.text();
  reg.literal(`GET /api/busqueda/exportar?consulta=otra&ids=9903 -> ${mala.status()}`, cuerpo);
  expect(mala.status()).toBe(400);
  expect(cuerpo).toContain("Parámetros no válidos: consulta.");

  reg.nota("Paso 3: pruebas automáticas de las exportaciones");
  expect.soft(vitest(reg, "tests/informes-excel.test.ts")).toMatch(/passed/);
});

test(titulo("XD05"), async ({ page }) => {
  const reg = new Registro("XD05");
  reg.nota("Paso 1: libro de la consulta simple de 9903");
  await iniciarSesion(page, "tramitadora");
  const { hoja, cabeceras } = await libro(
    page,
    reg,
    "/api/busqueda/exportar?consulta=simple&ids=9903",
  );
  expect(cabeceras[5]).toBe("Estado");

  reg.nota("Paso 2: tipo y formato de las celdas de fecha");
  const fila = hoja.getRow(2);
  const datos = ["Fecha Inicio", "Fecha Fin"].map((nombre) => {
    const celda = fila.getCell(cabeceras.indexOf(nombre) + 1);
    return {
      nombre,
      esFecha: celda.value instanceof Date,
      dia: celda.value instanceof Date ? celda.value.toISOString().slice(0, 10) : null,
      formato: celda.numFmt,
    };
  });
  reg.literal(
    "Celdas de fecha",
    datos.map((d) => `${d.nombre}¦${d.esFecha}¦${d.dia}¦${d.formato}`).join("\n"),
  );
  expect(datos).toEqual([
    { nombre: "Fecha Inicio", esFecha: true, dia: "2026-01-31", formato: "dd/mm/yyyy" },
    { nombre: "Fecha Fin", esFecha: true, dia: "2027-03-05", formato: "dd/mm/yyyy" },
  ]);
});

test(titulo("XD06"), async ({ page }) => {
  const reg = new Registro("XD06");
  reg.nota("Paso 1: títulos, contratistas y responsables en las tablas");
  const titulos = psql(
    reg,
    "SELECT idexpediente, titulo FROM expedientes_legacy.tbexpedientes WHERE idexpediente BETWEEN 9921 AND 9925 ORDER BY 1;",
  ).filas;
  expect(titulos.map((f) => f[0])).toEqual(["9921", "9922", "9923", "9924", "9925"]);
  psql(
    reg,
    "SELECT x.idsuministrador, x.idpadre IS NULL AS raiz, x.contratistaprincipal, s.nombre, s.nemotecnico FROM expedientes_legacy.tbexpedientessuministradores x JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador WHERE x.idexpediente = 9924 ORDER BY x.idexpedientesuministrador;",
  );
  const responsables = psql(
    reg,
    "SELECT r.idusuario, r.esjefeproyecto, u.nombre FROM expedientes_legacy.tbexpedientesresponsables r LEFT JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario WHERE r.idexpediente = 9925 ORDER BY r.idusuario;",
  ).filas;
  expect(responsables.map((f) => f[2] ?? "")).toEqual(["Informes 01 JP", ""]);

  reg.nota("Paso 2: libro de la consulta simple de los cinco");
  await iniciarSesion(page, "tramitadora");
  const { hoja, cabeceras, filas } = await libro(
    page,
    reg,
    "/api/busqueda/exportar?consulta=simple&ids=9921,9922,9923,9924,9925",
  );
  expect(filas.map((f) => f["Nº Exp. Corto"])).toEqual([
    "UAT-IX-01",
    "UAT-IX-02",
    "UAT-IX-03",
    "UAT-IX-04",
    "UAT-IX-05",
  ]);
  const columnaTitulo = cabeceras.indexOf("Título") + 1;
  const tipos: string[] = [];
  for (const [i, fila] of filas.slice(0, 2).entries()) {
    const celda = hoja.getRow(i + 2).getCell(columnaTitulo);
    tipos.push(
      `${String(fila["Nº Exp. Corto"])}: tipo ${ExcelJS.ValueType[celda.type]}, fórmula ${celda.formula ?? "(ninguna)"}`,
    );
    expect(celda.value).toBe(titulos[i]?.[1]);
    expect(celda.type).toBe(ExcelJS.ValueType.String);
    expect(celda.formula).toBeUndefined();
  }
  reg.literal("Tipo de las celdas «Título» de 9921 y 9922", tipos.join("\n"));

  reg.nota("Paso 3: expediente sin datos, contratistas y jefe de proyecto");
  const sinDatos = filas[2];
  for (const vacia of [
    "Contratistas",
    "Ejército",
    "Fecha Inicio",
    "Fecha Fin",
    "Jefe Proyecto",
    "Calidad",
    "OrdinalE2E",
  ]) {
    expect(sinDatos?.[vacia] ?? null, vacia).toBeNull();
  }
  expect(sinDatos?.Seguridad).toBe("N/A");
  expect(sinDatos?.EnlazadoE2E).toBe("No");
  expect(filas[3]?.Contratistas).toBe("UAT Informes Beta, S.L.|UATINF");
  expect(filas[4]?.["Jefe Proyecto"]).toBe(
    "Informes 01 JP (JP)|(usuario 999999 no encontrado) (Técnico)",
  );
});

test(titulo("XD07"), async ({ page }) => {
  const reg = new Registro("XD07");
  const ids = (n: number) => Array.from({ length: n }, (_, i) => 300001 + i).join(",");
  const cuenta = () =>
    psql(reg, "SELECT count(*) FROM expedientes_legacy.tbexpedientes;").filas[0]?.[0];
  reg.nota("Paso 1: recuento antes");
  const antes = cuenta();

  reg.nota("Paso 2: exactamente 2.000 ids de seis cifras");
  await iniciarSesion(page, "tramitadora");
  const dosMil = await page.request.get(`/api/busqueda/exportar?consulta=simple&ids=${ids(2000)}`);
  reg.literal(
    "GET /api/busqueda/exportar?consulta=simple&ids=300001,…,302000 (2.000 ids)",
    `-> ${dosMil.status()}`,
  );
  expect(dosMil.status()).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await dosMil.body()) as unknown as ArrayBuffer);
  const hoja = wb.worksheets[0];
  reg.literal("Filas de datos del libro", `${(hoja?.rowCount ?? 0) - 1}`);
  expect((hoja?.rowCount ?? 0) - 1).toBe(2000);

  reg.nota("Paso 3: 2.001 ids y ids mal escritos");
  const rechazadas = [
    ["2.001 ids", `ids=${ids(2001)}`],
    ["ids=abc", "ids=abc"],
    ["ids=0", "ids=0"],
    ["ids=1,,2", "ids=1,,2"],
    ["ids=1234567890", "ids=1234567890"],
  ] as const;
  for (const [nombre, consulta] of rechazadas) {
    const res = await page.request.get(`/api/busqueda/exportar?consulta=simple&${consulta}`);
    const cuerpo = (await res.json()) as { error: string };
    reg.literal(
      `GET /api/busqueda/exportar?consulta=simple&${nombre} -> ${res.status()}`,
      cuerpo.error,
    );
    expect(res.status(), nombre).toBe(400);
    expect(cuerpo.error, nombre).toBe("Parámetros no válidos: ids.");
  }

  reg.nota("Paso 4: recuento después");
  expect(cuenta()).toBe(antes);
});
