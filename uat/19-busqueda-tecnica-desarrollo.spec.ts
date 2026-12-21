import ExcelJS from "exceljs";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT de la Búsqueda Simplificada del técnico: casos de desarrollo (TD*). Datos de
 * docs/uat/preparacion-busqueda-tecnica.sql (ids 9701-9710). Ningún caso escribe datos.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-busqueda-tecnica.sql"));

const EXPEDIENTES = "expedientes_legacy.tbexpedientes";
const UAT = "?q=UAT%20t%C3%A9cnica";

type Fila = { id: number; tipo: string; codExp: string | null; estado: string | null };

test(titulo("TD01"), async ({ page }) => {
  const reg = new Registro("TD01");
  reg.nota("Paso 1: expedientes de la tabla");
  const tabla = Number(psql(reg, `SELECT count(*) FROM ${EXPEDIENTES};`).filas[0]?.[0]);

  reg.nota("Paso 2: lista de la API con la sesión del técnico");
  await iniciarSesion(page, "tecnico");
  const res = await page.request.get("/api/expedientes/tecnica");
  expect(res.status()).toBe(200);
  const { filas } = (await res.json()) as { filas: Fila[] };
  reg.literal(
    "GET /api/expedientes/tecnica -> 200",
    `filas: ${filas.length}\nprimeros ids: ${filas
      .slice(0, 5)
      .map((f) => f.id)
      .join(", ")}\núltimos ids: ${filas
      .slice(-3)
      .map((f) => f.id)
      .join(", ")}`,
  );
  expect(filas.length).toBe(tabla);
  expect(tabla).toBeGreaterThan(2000);
  const ids = filas.map((f) => f.id);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  expect(new Set(ids).size).toBe(ids.length);
});

test(titulo("TD02"), async ({ page }) => {
  const reg = new Registro("TD02");
  reg.nota("Paso 1: estado guardado");
  const guardado = psql(
    reg,
    `SELECT idexpediente, estado FROM ${EXPEDIENTES} WHERE idexpediente BETWEEN 9701 AND 9710 ORDER BY 1;`,
  ).filas;
  expect(Object.fromEntries(guardado)).toMatchObject({
    "9701": "Oferta",
    "9702": "Oferta",
    "9707": "Oferta",
    "9708": "Oferta",
    "9709": "Oferta",
  });

  reg.nota("Paso 2: estado calculado de la lista");
  await iniciarSesion(page, "tecnico");
  const res = await page.request.get(`/api/expedientes/tecnica${UAT}`);
  const { filas } = (await res.json()) as { filas: Fila[] };
  reg.literal(
    `GET /api/expedientes/tecnica${UAT} -> ${res.status()}`,
    filas.map((f) => `${f.id}\t${f.tipo}\t${f.codExp}\t${f.estado}`).join("\n"),
  );
  expect(Object.fromEntries(filas.map((f) => [f.id, f.estado]))).toMatchObject({
    9701: "NoAPlica",
    9702: "Ejecución",
    9707: "Adjudicada",
    9708: "Desestimado",
    9709: "Perdido",
    9710: null,
  });

  reg.nota("Paso 3: filtro por estado calculado");
  const filtrado = await page.request.get(`/api/expedientes/tecnica${UAT}&estado=Ejecuci%C3%B3n`);
  const { filas: ejecucion } = (await filtrado.json()) as { filas: Fila[] };
  reg.literal(
    `GET /api/expedientes/tecnica${UAT}&estado=Ejecución -> ${filtrado.status()}`,
    ejecucion.map((f) => `${f.id}\t${f.estado}`).join("\n"),
  );
  expect(ejecucion.map((f) => f.id)).toEqual([9702]);
});

test(titulo("TD03"), async ({ page }) => {
  const reg = new Registro("TD03");
  reg.nota("Paso 1: jefes de proyecto por SQL");
  const sql = psql(
    reg,
    "SELECT r.idexpediente FROM expedientes_legacy.tbexpedientesresponsables r JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario WHERE r.esjefeproyecto = 'Sí' AND u.nombre = 'Úrsula Uat Técnica' ORDER BY 1;",
  ).filas.map((f) => Number(f[0]));
  expect(sql).toEqual([9702, 9703]);

  reg.nota("Paso 2: la API por miembro y por empresa");
  await iniciarSesion(page, "tecnico");
  const ids = async (query: string) => {
    const res = await page.request.get(`/api/expedientes/tecnica?${query}`);
    const { filas } = (await res.json()) as { filas: Fila[] };
    reg.literal(
      `GET /api/expedientes/tecnica?${query} -> ${res.status()}`,
      filas.map((f) => f.id).join(", ") || "(vacío)",
    );
    return filas.map((f) => f.id);
  };
  expect(await ids("miembro=%C3%9Arsula%20Uat%20T%C3%A9cnica")).toEqual(sql);
  expect(await ids("empresa=UATALFA")).toEqual([9702, 9703, 9705]);
  expect(await ids("empresa=UAT%20T%C3%A9cnica%20Beta%2C%20S.L.%7CUATALFA")).toEqual([9702]);

  reg.nota("Paso 3: opciones de los desplegables");
  const opciones = await page.request.get("/api/expedientes/tecnica/opciones");
  const cuerpo = (await opciones.json()) as {
    miembros: string[];
    empresas: string[];
    estados: string[];
  };
  reg.literal(
    `GET /api/expedientes/tecnica/opciones -> ${opciones.status()}`,
    JSON.stringify(
      cuerpo.empresas
        .filter((e) => e.includes("UAT"))
        .concat(cuerpo.miembros.filter((m) => m.includes("Úrsula"))),
    ),
  );
  expect(cuerpo.empresas).toEqual(
    expect.arrayContaining(["UAT Técnica Beta, S.L.|UATALFA", "UATALFA"]),
  );
  expect(cuerpo.empresas).not.toContain("UAT Técnica Beta, S.L.");
  expect(cuerpo.miembros).toContain("Úrsula Uat Técnica");
});

test(titulo("TD04"), async ({ page }) => {
  const reg = new Registro("TD04");
  await iniciarSesion(page, "tecnico");
  const res = await page.request.get(`/api/expedientes/tecnica/exportar.xlsx${UAT}`);
  expect(res.status()).toBe(200);
  reg.literal(
    `GET /api/expedientes/tecnica/exportar.xlsx${UAT} -> ${res.status()}`,
    `Content-Disposition: ${res.headers()["content-disposition"]}`,
  );
  expect(res.headers()["content-disposition"]).toMatch(
    /^attachment; filename="busqueda-simplificada-\d{8}\.xlsx"$/,
  );
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load((await res.body()) as unknown as ArrayBuffer);
  const hoja = libro.worksheets[0];
  if (!hoja) throw new Error("El libro no tiene hoja");
  const cabecera = hoja.getRow(1);
  const columna = (nombre: string) => {
    for (let c = 1; c <= hoja.columnCount; c++) if (cabecera.getCell(c).value === nombre) return c;
    throw new Error(`Falta la columna ${nombre}`);
  };
  const datos: [number, string | null][] = [];
  hoja.eachRow((fila, n) => {
    if (n === 1) return;
    const estado = fila.getCell(columna("Estado")).value;
    datos.push([
      Number(fila.getCell(columna("ID")).value),
      estado === null ? null : String(estado),
    ]);
  });
  reg.literal(
    "Filas del libro (ID, Estado)",
    datos.map(([i, e]) => `${i}\t${e ?? "(vacío)"}`).join("\n"),
  );
  expect(datos.map(([i]) => i)).toEqual([
    9701, 9702, 9703, 9704, 9705, 9706, 9707, 9708, 9709, 9710,
  ]);
  expect(Object.fromEntries(datos)).toMatchObject({
    9701: "No aplica",
    9702: "En ejecución",
    9710: null,
  });
});

test(titulo("TD05"), async ({ page, request }) => {
  const reg = new Registro("TD05");
  reg.nota("Paso 1: sin sesión");
  for (const ruta of ["", "/opciones", "/exportar.xlsx"]) {
    const sinSesion = await request.get(`/api/expedientes/tecnica${ruta}`);
    reg.literal(`GET /api/expedientes/tecnica${ruta} (sin cookie)`, `${sinSesion.status()}`);
    expect(sinSesion.status()).toBe(401);
  }

  reg.nota("Paso 2: técnico y tramitadora");
  for (const cuenta of ["tecnico", "tramitadora"] as const) {
    await iniciarSesion(page, cuenta);
    for (const ruta of ["", "/opciones", "/exportar.xlsx"]) {
      const res = await page.request.get(`/api/expedientes/tecnica${ruta}`);
      reg.literal(`GET /api/expedientes/tecnica${ruta} (${cuenta})`, `${res.status()}`);
      expect(res.status()).toBe(200);
    }
    if (cuenta === "tecnico") {
      const escritura = await page.request.post("/api/expedientes/tecnica", { data: {} });
      reg.literal("POST /api/expedientes/tecnica (técnico)", `${escritura.status()}`);
      expect(escritura.status()).toBeGreaterThanOrEqual(400);
      await page.getByRole("button", { name: "Cerrar sesión" }).click();
    }
  }

  reg.nota("Paso 3: «Ver como» el técnico, desde la cuenta de administración");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "admin");
  const sujeto = psql(
    reg,
    "SELECT id FROM expedientes.usuarios WHERE email = 'persona.prueba16@ejemplo.invalid';",
  ).filas[0]?.[0];
  const inicio = await page.request.post("/api/suplantacion", {
    data: { sujetoId: Number(sujeto), motivo: "Prueba UAT de la búsqueda técnica", minutos: 30 },
  });
  reg.literal("POST /api/suplantacion (administración)", `${inicio.status()}`);
  expect(inicio.status()).toBe(201);
  for (const ruta of ["", "/opciones", "/exportar.xlsx"]) {
    const res = await page.request.get(`/api/expedientes/tecnica${ruta}`);
    reg.literal(`GET /api/expedientes/tecnica${ruta} («Ver como»)`, `${res.status()}`);
    expect(res.status()).toBe(200);
  }
});

test(titulo("TD06"), async () => {
  const reg = new Registro("TD06");
  reg.nota("Paso 1: pruebas de la API y de la lógica de la pantalla");
  const resumen = vitest(reg, "tests/busqueda-tecnica.test.ts", "src/web/busqueda-tecnica.test.ts");
  expect(resumen).toMatch(/passed/);
  expect(resumen).not.toMatch(/failed/);
});

test(titulo("TD07"), async ({ page }) => {
  const reg = new Registro("TD07");
  reg.nota("Paso 1: los expedientes de borde en la tabla");
  const tabla = psql(
    reg,
    `SELECT idexpediente, codexp, titulo FROM ${EXPEDIENTES} WHERE idexpediente BETWEEN 9711 AND 9719 ORDER BY 1;`,
  ).filas;
  expect(tabla.map((f) => f[0])).toEqual([
    "9711",
    "9712",
    "9713",
    "9714",
    "9715",
    "9716",
    "9717",
    "9718",
    "9719",
  ]);

  reg.nota("Paso 2: caracteres especiales de la palabra clave");
  await iniciarSesion(page, "tecnico");
  const pedir = async (query: string) => {
    const res = await page.request.get(`/api/expedientes/tecnica?${query}`);
    expect(res.status()).toBe(200);
    const { filas } = (await res.json()) as { filas: Fila[] };
    reg.literal(
      `GET /api/expedientes/tecnica?${query} -> ${res.status()}`,
      filas.map((f) => `${f.id}\t${f.codExp}\t${f.estado}`).join("\n") || "(vacío)",
    );
    return filas;
  };
  expect((await pedir("q=50%25")).map((f) => f.id)).toEqual([9711]);
  expect((await pedir("q=y_guion")).map((f) => f.id)).toEqual([9711]);
  expect((await pedir("q=o'brien")).map((f) => f.id)).toEqual([9712]);
  expect((await pedir("q=%3Cb%3Enegrita%3C%2Fb%3E")).map((f) => f.id)).toEqual([9712]);

  reg.nota("Paso 3: el Nº Exp repetido y las opciones");
  expect((await pedir("codexp=uat-tb-99")).map((f) => f.id)).toEqual([9713, 9714]);
  const opciones = await page.request.get("/api/expedientes/tecnica/opciones");
  const { codigos } = (await opciones.json()) as { codigos: string[] };
  reg.literal(
    `GET /api/expedientes/tecnica/opciones -> ${opciones.status()}`,
    `veces que sale UAT-TB-99 en codigos: ${codigos.filter((c) => c === "UAT-TB-99").length}`,
  );
  expect(codigos.filter((c) => c === "UAT-TB-99")).toHaveLength(1);

  reg.nota("Paso 4: estado calculado en las fronteras de hoy");
  const estados = Object.fromEntries((await pedir("q=UAT%20borde")).map((f) => [f.id, f.estado]));
  expect(estados).toMatchObject({
    9715: "Ejecución",
    9716: "Garantía",
    9717: "Cerrado",
    9718: "Desconocido",
  });
  expect((await pedir("q=UAT%20borde&estado=Desconocido")).map((f) => f.id)).toEqual([9718]);
  const sinDatos = await pedir("q=UATTB09");
  expect(sinDatos.map((f) => [f.id, f.codExp, f.estado])).toEqual([[9719, null, "Oferta"]]);
});

test(titulo("TD08"), async ({ page }) => {
  const reg = new Registro("TD08");
  const TABLAS = [
    EXPEDIENTES,
    "expedientes_legacy.tbexpedientesresponsables",
    "expedientes_legacy.tbexpedientessuministradores",
  ];
  const recuentos = () =>
    TABLAS.map((t) => `${t}=${psql(reg, `SELECT count(*) FROM ${t};`).filas[0]?.[0]}`).join(", ");
  reg.nota("Paso 1: recuentos antes");
  const antes = recuentos();

  reg.nota("Paso 2: peticiones no válidas con la sesión del técnico");
  await iniciarSesion(page, "tecnico");
  const rutas = [
    "/api/expedientes/tecnica?pecal=con",
    "/api/expedientes/tecnica?codexp=",
    "/api/expedientes/tecnica?estado=",
    "/api/expedientes/tecnica?miembro=",
    "/api/expedientes/tecnica?empresa=",
    "/api/expedientes/tecnica/exportar.xlsx?consulta=otra",
  ];
  for (const ruta of rutas) {
    const res = await page.request.get(ruta);
    const cuerpo = (await res.json()) as { error: string };
    reg.literal(`GET ${ruta} -> ${res.status()}`, cuerpo.error);
    expect(res.status(), ruta).toBe(400);
    expect(cuerpo.error, ruta).toMatch(/^Parámetros no válidos: /);
  }

  reg.nota("Paso 3: recuentos después");
  expect(recuentos()).toBe(antes);
});
