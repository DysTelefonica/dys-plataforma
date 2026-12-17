import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT del alta: casos de desarrollo (AD*). Datos de docs/uat/preparacion-alta.sql (AM 9501 con sus
 * colecciones). AD03 usa los expedientes que crean AD01 y AD02.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-alta.sql"));

let loteAD01 = 0;
let amAD02 = 0;

test(titulo("AD01"), async ({ page }) => {
  const reg = new Registro("AD01");
  await iniciarSesion(page, "tramitadora");
  reg.nota("Paso 1: propuesta y alta de un lote derivado del AM 9501 por la API");
  const propuesta = await page.request.get("/api/expedientes/alta/propuesta?tipo=lote&padre=9501");
  expect(propuesta.status()).toBe(200);
  const { cuerpo } = await propuesta.json();
  const alta = await page.request.post("/api/expedientes", {
    data: {
      ...cuerpo,
      tipoAlta: "lote",
      idexpedientepadre: 9501,
      npedido: "",
      codproyecto: "",
      titulo: "Lote UAT AD01",
      nemotecnico: "UATALTA_AD01",
    },
  });
  reg.literal(`POST /api/expedientes -> ${alta.status()}`, await alta.text());
  expect(alta.status()).toBe(201);
  loteAD01 = (await alta.json()).id;

  reg.nota("Paso 2: colecciones del lote frente a las del AM 9501");
  const cuenta = (id: number) =>
    psql(
      reg,
      `SELECT
        (SELECT count(*) FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = ${id}),
        (SELECT count(*) FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = ${id}),
        (SELECT count(*) FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = ${id}),
        (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${id}),
        (SELECT count(*) FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${id}),
        (SELECT count(*) FROM expedientes_legacy.tbexpedientesanualidades WHERE idexpediente = ${id})`,
    ).filas[0];
  const am = cuenta(9501);
  const lote = cuenta(loteAD01);
  expect(lote?.slice(0, 3)).toEqual(am?.slice(0, 3));
  expect(lote?.slice(3)).toEqual(["0", "0", "0"]);

  const responsable = psql(
    reg,
    `SELECT esjefeproyecto, correosiempre, espreventa FROM expedientes_legacy.tbexpedientesresponsables
     WHERE idexpediente = ${loteAD01}`,
  );
  expect(responsable.filas).toEqual([["Sí", "No", "No"]]);

  const arbol = psql(
    reg,
    `SELECT x.descripcon, coalesce(p.descripcon, '') AS padre
     FROM expedientes_legacy.tbexpedientessuministradores x
     LEFT JOIN expedientes_legacy.tbexpedientessuministradores p
       ON p.idexpedientesuministrador = x.idpadre
     WHERE x.idexpediente = ${loteAD01} ORDER BY x.idexpedientesuministrador`,
  );
  expect(arbol.filas).toEqual([
    ["Adjudicatario", ""],
    ["Participación Telefónica", ""],
    ["Subcontratista", "Adjudicatario"],
  ]);

  reg.nota("Paso 3: pruebas automáticas del alta");
  expect.soft(vitest(reg, "tests/alta.test.ts")).toMatch(/passed/);
});

test(titulo("AD02"), async ({ page }) => {
  const reg = new Registro("AD02");
  await iniciarSesion(page, "tramitadora");
  reg.nota("Paso 1: alta de un Acuerdo Marco por la API");
  const { cuerpo } = await (
    await page.request.get("/api/expedientes/alta/propuesta?tipo=am")
  ).json();
  const alta = await page.request.post("/api/expedientes", {
    data: {
      ...cuerpo,
      tipoAlta: "am",
      idexpedientepadre: null,
      titulo: "AM UAT AD02",
      codexp: "UAT-AD02",
      ambito: "DEFENSA",
      aplicaestado: "Sí",
      agedys: "no",
    },
  });
  reg.literal(`POST /api/expedientes -> ${alta.status()}`, await alta.text());
  expect(alta.status()).toBe(201);
  amAD02 = (await alta.json()).id;

  reg.nota("Paso 2: creación y último cambio");
  const cabecera = psql(
    reg,
    `SELECT fechacreacion IS NOT NULL, idusuariocreacion FROM expedientes_legacy.tbexpedientes
     WHERE idexpediente = ${amAD02}`,
  );
  expect(cabecera.filas).toEqual([["t", "900003"]]);
  const ultimo = psql(
    reg,
    "SELECT idexpediente FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003",
  );
  expect(ultimo.filas).toEqual([[String(amAD02)]]);
});

test(titulo("AD03"), async () => {
  const reg = new Registro("AD03");
  reg.nota("Paso 1: CadenaPecal y Pecal del lote de AD01, del AM 9501 y del AM de AD02");
  const pecal = psql(
    reg,
    `SELECT idexpediente, coalesce(cadenapecal, ''), pecal FROM expedientes_legacy.tbexpedientes
     WHERE idexpediente IN (9501, ${loteAD01}, ${amAD02}) ORDER BY idexpediente`,
  );
  const cadenaAM = psql(
    reg,
    `SELECT string_agg(DISTINCT p.pecal, '|' ORDER BY p.pecal) FROM expedientes_legacy.tbexpedientespecal x
     JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal WHERE x.idexpediente = 9501`,
  ).filas[0]?.[0];
  const porId = new Map(pecal.filas.map((f) => [f[0], f.slice(1)]));
  expect(porId.get(String(loteAD01))).toEqual([cadenaAM, "Sí"]);
  expect(porId.get(String(amAD02))).toEqual(["", "No"]);
});

test(titulo("AD04"), async () => {
  const reg = new Registro("AD04");
  reg.nota("Paso 1: prueba de concurrencia del alta");
  expect(vitest(reg, "tests/alta.test.ts", "-t", "un alta espera")).toMatch(/1 passed/);
});
