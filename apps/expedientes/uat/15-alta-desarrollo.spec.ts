import { expect, iniciarSesion, test, titulo } from "./ayudas";
import {
  altaAmPorApi,
  altaLotePorApi,
  aplicarPreparacion,
  psql,
  Registro,
  vitest,
} from "./desarrollo";

/*
 * UAT del alta: casos de desarrollo (AD*). Datos de uat/datos/preparacion-alta.sql (AM 9501 con sus
 * colecciones). Cada caso crea los expedientes que necesita: ninguno depende de otro.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-alta.sql"));

/** Recuentos de las colecciones de un expediente: comerciales, PECAL, responsables, hitos, modificados y anualidades. */
const cuenta = (reg: Registro, id: number) =>
  psql(
    reg,
    `SELECT
      (SELECT count(*) FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = ${id}),
      (SELECT count(*) FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = ${id}),
      (SELECT count(*) FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = ${id}),
      (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${id}),
      (SELECT count(*) FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${id}),
      (SELECT count(*) FROM expedientes_legacy.tbexpedientesanualidades WHERE idexpediente = ${id})`,
  ).filas[0] ?? [];

/** El árbol de empresas de un expediente por forma, no por orden de inserción: (rol del padre, rol, empresa). */
const arbolDe = (reg: Registro, id: number) =>
  psql(
    reg,
    `SELECT coalesce(p.descripcon, '') AS padre, x.descripcon AS rol, x.idsuministrador AS empresa
     FROM expedientes_legacy.tbexpedientessuministradores x
     LEFT JOIN expedientes_legacy.tbexpedientessuministradores p
       ON p.idexpedientesuministrador = x.idpadre
     WHERE x.idexpediente = ${id} ORDER BY padre, rol, empresa`,
  ).filas;

test(titulo("AD01"), async ({ page }) => {
  const reg = new Registro("AD01");
  await iniciarSesion(page, "tramitadora");
  reg.nota("Paso 1: propuesta y alta de un lote derivado del AM 9501 por la API");
  const lote = await altaLotePorApi(page, reg, 9501, {
    titulo: "Lote UAT AD01",
    nemotecnico: "UATALTA_AD01",
  });

  reg.nota("Paso 2: colecciones del lote frente a las del AM 9501");
  const am = cuenta(reg, 9501);
  // El AM de la preparación tiene comerciales, PECAL y responsable: sin filas, la igualdad sería vacía.
  for (const n of am.slice(0, 3)) expect(Number(n)).toBeGreaterThan(0);
  expect(am.slice(3)).toEqual(["0", "0", "0"]);
  const copiado = cuenta(reg, lote);
  expect(copiado.slice(0, 3)).toEqual(am.slice(0, 3));
  expect(copiado.slice(3)).toEqual(["0", "0", "0"]);

  const responsable = psql(
    reg,
    `SELECT esjefeproyecto, correosiempre, espreventa FROM expedientes_legacy.tbexpedientesresponsables
     WHERE idexpediente = ${lote}`,
  );
  expect(responsable.filas).toEqual([["Sí", "No", "No"]]);

  reg.nota("Paso 3: forma del árbol de empresas (padre, rol y empresa de cada nodo)");
  const arbolAm = arbolDe(reg, 9501);
  expect(arbolAm.map((f) => f.slice(0, 2))).toEqual([
    ["", "Adjudicatario"],
    ["", "Participación Telefónica"],
    ["Adjudicatario", "Subcontratista"],
  ]);
  expect(arbolDe(reg, lote)).toEqual(arbolAm);

  reg.nota("Paso 4: pruebas automáticas del alta");
  expect.soft(vitest(reg, "tests/alta.test.ts")).toMatch(/passed/);
});

test(titulo("AD02"), async ({ page }) => {
  const reg = new Registro("AD02");
  await iniciarSesion(page, "tramitadora");
  reg.nota("Paso 1: alta de un Acuerdo Marco por la API");
  const am = await altaAmPorApi(page, reg, { titulo: "AM UAT AD02", codexp: "UAT-AD02" });

  reg.nota("Paso 2: creación a nombre de quien da el alta");
  const cabecera = psql(
    reg,
    `SELECT fechacreacion IS NOT NULL, idusuariocreacion FROM expedientes_legacy.tbexpedientes
     WHERE idexpediente = ${am}`,
  );
  expect(cabecera.filas).toEqual([["t", "900003"]]);

  reg.nota(
    "Paso 3: TbUltimoCambio guarda una fila por persona (ultimo-cambio.ts): la de 900003 apunta al alta",
  );
  const ultimo = psql(
    reg,
    "SELECT count(*), max(idexpediente), max(fechacambio) IS NOT NULL FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003",
  );
  expect(ultimo.filas).toEqual([["1", String(am), "t"]]);
});

test(titulo("AD03"), async ({ page }) => {
  const reg = new Registro("AD03");
  await iniciarSesion(page, "tramitadora");
  reg.nota("Paso 1: un AM sin PECAL y un lote derivado del AM 9501, creados por este caso");
  const am = await altaAmPorApi(page, reg, { titulo: "AM UAT AD03", codexp: "UAT-AD03" });
  const lote = await altaLotePorApi(page, reg, 9501, {
    titulo: "Lote UAT AD03",
    nemotecnico: "UATALTA_AD03",
  });

  reg.nota("Paso 2: CadenaPecal y Pecal del lote y del AM nuevo");
  const cadenaAM = psql(
    reg,
    `SELECT string_agg(DISTINCT p.pecal, '|' ORDER BY p.pecal) FROM expedientes_legacy.tbexpedientespecal x
     JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal WHERE x.idexpediente = 9501`,
  ).filas[0]?.[0];
  expect(cadenaAM).toBeTruthy();
  const pecal = psql(
    reg,
    `SELECT idexpediente, coalesce(cadenapecal, ''), pecal FROM expedientes_legacy.tbexpedientes
     WHERE idexpediente IN (${lote}, ${am}) ORDER BY idexpediente`,
  );
  const porId = new Map(pecal.filas.map((f) => [f[0], f.slice(1)]));
  expect(porId.get(String(lote))).toEqual([cadenaAM, "Sí"]);
  expect(porId.get(String(am))).toEqual(["", "No"]);
});

test(titulo("AD04"), async () => {
  const reg = new Registro("AD04");
  reg.nota("Paso 1: prueba de concurrencia del alta");
  expect(vitest(reg, "tests/alta.test.ts", "-t", "un alta espera")).toMatch(/1 passed/);
});

test(titulo("AD05"), async ({ page }) => {
  const reg = new Registro("AD05");
  await iniciarSesion(page, "tramitadora");
  reg.nota(
    "Paso 1: el último basado del lote 9513 como lo lee el legacy (ORDER BY Ordinal DESC, orden de texto): «x» gana a los números",
  );
  const ultimo = psql(
    reg,
    "SELECT ordinal FROM expedientes_legacy.tbexpedientes WHERE idexpedientepadre = 9513 AND esbasado = 'Sí' ORDER BY ordinal DESC LIMIT 1",
  );
  expect(ultimo.filas).toEqual([["x"]]);

  reg.nota("Paso 2: propuesta del servidor para cada padre de la preparación");
  const propuesto = async (consulta: string) => {
    const res = await page.request.get(`/api/expedientes/alta/propuesta?${consulta}`);
    const cuerpo = await res.json();
    reg.literal(
      `GET /api/expedientes/alta/propuesta?${consulta} -> ${res.status()}`,
      JSON.stringify({ ordinal: cuerpo.cuerpo?.ordinal }),
    );
    return cuerpo.cuerpo?.ordinal;
  };
  expect(await propuesto("tipo=lote&padre=9511")).toBe("04");
  expect(await propuesto("tipo=basado&padre=9511")).toBe("01");
  expect(await propuesto("tipo=basado&padre=9513")).toBe("01");
  expect(await propuesto("tipo=lote&padre=9521")).toBe("100");
  expect(await propuesto("tipo=lote&padre=9531")).toBe("01");

  reg.nota("Paso 3: pruebas automáticas de la propuesta, el aviso y la edición del número");
  expect.soft(vitest(reg, "tests/alta.test.ts", "-t", "EXP-080")).toMatch(/passed/);
  expect.soft(vitest(reg, "tests/registrar.test.ts", "-t", "EXP-080")).toMatch(/passed/);
  expect
    .soft(vitest(reg, "src/web/ficha-edicion.test.ts", "-t", "el N.º de lote guardado"))
    .toMatch(/passed/);
});
