import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, pestana, test, titulo } from "./ayudas";
import {
  cacheDe,
  filasDeCache,
  lineasDeRegistro,
  psql,
  Registro,
  retirarCache,
  sembrarCacheDesfasada,
  vitest,
} from "./desarrollo";

test.setTimeout(600_000);

const editar = (page: Page) => page.getByRole("button", { name: "Editar", exact: true }).click();
const registrar = (page: Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const registrado = (page: Page) => expect(page.getByText("Expediente registrado.")).toBeVisible();

async function observaciones(page: Page, id: number, texto: string) {
  await abrirFicha(page, id);
  await editar(page);
  await page.getByLabel("Observaciones").fill(texto);
  await registrar(page);
  await registrado(page);
}

async function anadirHito(page: Page, id: number, descripcion: string, fecha: string) {
  await abrirFicha(page, id, "hitos");
  await page.getByLabel("Descripción", { exact: true }).fill(descripcion);
  await page.getByLabel("Fecha", { exact: true }).fill(fecha);
  await page.getByRole("button", { name: "Añadir hito" }).click();
  await expect(page.getByText("Hito guardado.")).toBeVisible();
}

/** El número de pruebas de la suite cambia con el código: se exige que pasen, no cuántas son. */
const pasan = /^\d+ passed/;

test(titulo("D01"), async ({ page }) => {
  const reg = new Registro("D01");
  reg.nota("Paso 1: la semilla no puebla la caché de entidades");
  expect(filasDeCache(reg)).toBe("0");
  reg.nota("Paso 2: se siembra una fila desfasada de la caché del expediente 105");
  const desfasada = sembrarCacheDesfasada(reg, 105);
  expect(cacheDe(reg, 105)).toEqual([desfasada]);
  reg.nota("Paso 3: Registrar en la web como la tramitadora");
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 105, "UAT D01");
  await foto(page, "D01", "registrado");
  reg.nota("Paso 4: la cabecera se guardó y la caché sigue exactamente igual");
  expect(
    psql(
      reg,
      "SELECT observaciones FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 105;",
    ).filas,
  ).toEqual([["UAT D01"]]);
  expect(cacheDe(reg, 105)).toEqual([desfasada]);
  expect(filasDeCache(reg)).toBe("1");
  retirarCache(reg, 105);
  reg.nota("Paso 5: pruebas automáticas");
  expect.soft(vitest(reg, "tests/registrar.test.ts")).toMatch(pasan);
});

test(titulo("D02"), async ({ page }) => {
  const reg = new Registro("D02");
  reg.nota("Paso 1: se siembra una fila desfasada de la caché del expediente 106");
  const desfasada = sembrarCacheDesfasada(reg, 106);
  expect(cacheDe(reg, 106)).toEqual([desfasada]);
  reg.nota("Paso 2: un modificado no toca la caché");
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 106, "modificados");
  await page.getByLabel("Nº", { exact: true }).fill("1");
  await page.getByLabel("Descripción", { exact: true }).fill("D02 UAT");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
  await foto(page, "D02", "modificado-guardado");
  expect(
    psql(
      reg,
      "SELECT descripcion FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = 106 AND descripcion = 'D02 UAT';",
    ).filas,
  ).toEqual([["D02 UAT"]]);
  expect(cacheDe(reg, 106)).toEqual([desfasada]);
  reg.nota("Paso 3: un hito tampoco toca la caché");
  await anadirHito(page, 106, "D02 UAT hito", "2027-01-15");
  await foto(page, "D02", "hito-guardado");
  expect(
    psql(
      reg,
      "SELECT fechahito FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = 106 AND descripcion = 'D02 UAT hito';",
    ).filas,
  ).toEqual([["2027-01-15 00:00:00"]]);
  expect(cacheDe(reg, 106)).toEqual([desfasada]);
  retirarCache(reg, 106);
  reg.nota("Paso 4: pruebas automáticas");
  expect.soft(vitest(reg, "tests/hitos.test.ts")).toMatch(pasan);
  expect.soft(vitest(reg, "tests/modificados.test.ts")).toMatch(pasan);
});

test(titulo("D03"), async ({ page }) => {
  const reg = new Registro("D03");
  reg.nota("Paso 1: se siembra una fila desfasada de la caché del expediente 107");
  const desfasada = sembrarCacheDesfasada(reg, 107);
  reg.nota("Paso 2: tres hitos con descripción de 100 letras «A»");
  await iniciarSesion(page, "tramitadora");
  for (const dia of ["2027-02-01", "2027-02-02", "2027-02-03"]) {
    await anadirHito(page, 107, "A".repeat(100), dia);
  }
  await foto(page, "D03", "tres-hitos");
  reg.nota("Paso 3: los tres hitos se guardan enteros, sin límite de 255 caracteres entre todos");
  expect(
    psql(
      reg,
      "SELECT count(*) AS hitos, count(*) FILTER (WHERE length(descripcion) = 100) AS enteros FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = 107;",
    ).filas,
  ).toEqual([["4", "3"]]);
  reg.nota("Paso 4: la caché sigue exactamente igual (no se recorta ni se recalcula)");
  expect(cacheDe(reg, 107)).toEqual([desfasada]);
  retirarCache(reg, 107);
  reg.nota("Paso 5: pruebas automáticas");
  expect.soft(vitest(reg, "tests/hitos.test.ts", "-t", "longitud de descripción")).toMatch(pasan);
});

test(titulo("D04"), async ({ page }) => {
  const reg = new Registro("D04");
  reg.nota("Paso 1: la tramitadora registra un cambio en el expediente 110");
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 110, "UAT D04");
  await foto(page, "D04", "cambio-de-tramitadora1");
  reg.nota("Paso 2: último cambio de Tramitadora 01 (id sintético de Lanzadera 900003)");
  const ultimo = psql(
    reg,
    "SELECT idusuariocambio, idexpediente, fechacambio, now() AT TIME ZONE 'Europe/Madrid' AS madrid_ahora FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );
  expect(ultimo.filas).toHaveLength(1);
  const [idUsuario, idExp, fechaCambio, madrid] = ultimo.filas[0] as string[];
  expect([idUsuario, idExp]).toEqual(["900003", "110"]);
  const aMs = (t: string) => Date.parse(`${t.replace(" ", "T")}Z`);
  expect(Math.abs(aMs(madrid as string) - aMs(fechaCambio as string))).toBeLessThan(120_000);
  expect(fechaCambio).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
  reg.nota("Paso 3: cabecera del expediente 110");
  const cabecera = psql(
    reg,
    "SELECT fechaultimocambio, idusuarioultimocambio FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 110;",
  );
  expect(cabecera.filas).toEqual([[fechaCambio, "900003"]]);
  reg.nota("Paso 4: otra escritura en otro expediente; sigue habiendo una fila por persona");
  await anadirHito(page, 106, "D04 UAT hito", "2027-02-10");
  await foto(page, "D04", "segunda-escritura");
  expect(
    psql(
      reg,
      "SELECT count(*) FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
    ).filas,
  ).toEqual([["1"]]);
  reg.nota("Paso 5: la administradora actúa como Tramitadora sobre el expediente 50");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de la ficha D04");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a ver como Tramitadora" })
    .click();
  await page.getByRole("button", { name: "Actuar como Tramitadora" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Motivo para actuar")
    .fill("Cambio D04 actuando como Tramitadora");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a actuar como Tramitadora" })
    .click();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
  await observaciones(page, 50, "Cambio D04");
  await foto(page, "D04", "admin1-actuando-como-tramitadora1");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  reg.nota(
    "Paso 6: el último cambio queda a nombre del sujeto (Tramitadora 01), no de la administradora",
  );
  const filas = psql(
    reg,
    "SELECT idusuariocambio, idexpediente FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio IN (900003, 900017) ORDER BY idusuariocambio;",
  );
  expect(filas.filas).toEqual([["900003", "50"]]);
  const lanzadera = psql(
    reg,
    "SELECT id_lanzadera, email FROM expedientes.usuarios WHERE email IN ('tramitadora01@ejemplo.invalid', 'administradora01@ejemplo.invalid');",
  );
  expect(Object.fromEntries(lanzadera.filas.map(([id, email]) => [email, id]))).toEqual({
    "tramitadora01@ejemplo.invalid": "900003",
    "administradora01@ejemplo.invalid": "900017",
  });
  reg.nota("Paso 7: pruebas automáticas");
  expect.soft(vitest(reg, "tests/ultimo-cambio.test.ts")).toMatch(/^8 passed/);
});

const ESTADO_E2E_111 =
  "SELECT (SELECT count(*) FROM expedientes_legacy.tbe2ecola) AS cola, (SELECT count(*) FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente = 111) AS enlaces, (SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE hashactual IS NOT NULL) AS con_hash_actual;";

test(titulo("D05"), async ({ page }) => {
  const reg = new Registro("D05");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  reg.nota(
    "Paso 1: un cambio confirmado y un rechazo en el expediente 111, que no está enlazado a E2E",
  );
  const antes = psql(reg, ESTADO_E2E_111);
  expect(antes.filas[0]?.[1]).toBe("0");
  const ficheros = readdirSync(carpeta);
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 111, "UAT D05");
  await foto(page, "D05", "cambio-confirmado");
  await editar(page);
  await page.getByLabel("Título", { exact: true }).fill("");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText("El título del expediente es obligatorio");
  await foto(page, "D05", "rechazo");
  reg.nota("Paso 2: lo confirmado queda guardado y lo rechazado no cambia el título");
  const cabecera = psql(
    reg,
    "SELECT observaciones, titulo <> '' AS con_titulo FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 111;",
  );
  expect(cabecera.filas).toEqual([["UAT D05", "t"]]);
  reg.nota(
    "Paso 3: el expediente no está enlazado: el aviso no exporta nada (ni fila, ni fichero, ni HashActual)",
  );
  expect(psql(reg, ESTADO_E2E_111).filas).toEqual(antes.filas);
  expect(readdirSync(carpeta)).toEqual(ficheros);
  reg.nota("Paso 4: pruebas automáticas");
  expect.soft(vitest(reg, "tests/registrar.test.ts", "-t", "el aviso a E2E")).toMatch(pasan);
  expect.soft(vitest(reg, "tests/e2e-aviso.test.ts", "-t", "sin enlazar")).toMatch(pasan);
});

test(titulo("D06"), async ({ page }) => {
  const reg = new Registro("D06");
  reg.nota("Paso 1: Registrar con salto de línea, tabulador y espacios finales");
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 108);
  await editar(page);
  await page.getByLabel("Objeto del contrato").fill("");
  await page.getByLabel("Observaciones").fill("Línea 1\nLínea 2\n\tcon tabulador  ");
  await registrar(page);
  await registrado(page);
  await foto(page, "D06", "registrado");
  reg.nota(
    "Paso 2: objeto a NULL; saltos como CR+LF y tabulador conservado, espacios finales recortados",
  );
  expect(
    psql(
      reg,
      "SELECT objetocontrato IS NULL AS objeto_nulo, observaciones = E'Línea 1\\r\\nLínea 2\\r\\n\\tcon tabulador' AS saltos_y_tab_ok FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 108;",
    ).filas,
  ).toEqual([["t", "t"]]);
  reg.nota("Paso 3: hito sin fin de garantía ni importe");
  await anadirHito(page, 108, "D06", "2027-05-05");
  await foto(page, "D06", "hito-guardado");
  expect(
    psql(
      reg,
      "SELECT fechahito, fechagarantiahito, importe FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = 108 AND descripcion = 'D06';",
    ).filas,
  ).toEqual([["2027-05-05 00:00:00", "", ""]]);
  reg.nota("Paso 4: fechas de la cabecera a medianoche");
  expect(
    psql(
      reg,
      "SELECT count(*) FILTER (WHERE fechainiciocontrato::time <> '00:00:00' OR fechafincontrato::time <> '00:00:00') AS con_hora FROM expedientes_legacy.tbexpedientes;",
    ).filas,
  ).toEqual([["0"]]);
  reg.nota("Paso 5: Sí/No como Access");
  const siNo = psql(
    reg,
    "SELECT DISTINCT aplicaestado, esam, eslote FROM expedientes_legacy.tbexpedientes ORDER BY 1, 2, 3;",
  );
  expect(siNo.filas).toEqual([
    ["No", "No", "No"],
    ["Sí", "No", "No"],
    ["Sí", "No", "Sí"],
    ["Sí", "Sí", "No"],
  ]);
  reg.nota("Paso 6: pruebas automáticas");
  expect
    .soft(
      vitest(reg, "tests/registrar.test.ts", "-t", "el ordinal numérico se guarda con dos cifras"),
    )
    .toMatch(/^1 passed/);
  expect
    .soft(vitest(reg, "tests/registrar.test.ts", "-t", "conserva tabuladores"))
    .toMatch(/^1 passed/);
});

test(titulo("D07"), async ({ page }) => {
  const reg = new Registro("D07");
  const instantanea =
    "SELECT (SELECT md5(t::text) FROM expedientes_legacy.tbexpedientes t WHERE idexpediente = 108) AS cabecera, (SELECT md5(c::text) FROM expedientes_legacy.tbexpedientesconentidades c WHERE idexpediente = 108) AS cache, (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS filas_ultimo_cambio, (SELECT md5(string_agg(h::text, ',' ORDER BY idhitoexpediente)) FROM expedientes_legacy.tbexpedienteshitos h WHERE idexpediente = 108) AS hitos, (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'expedientes_legacy') AS tablas, (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'expedientes_legacy') AS columnas;";
  reg.nota("Paso 1: instantánea");
  const antes = psql(reg, instantanea);
  expect(antes.filas[0]?.slice(4)).toEqual(["33", "229"]);
  reg.nota("Paso 2: tres rechazos desde la web");
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 108);
  await editar(page);
  await page.getByLabel("Título", { exact: true }).fill("");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText("El título del expediente es obligatorio");
  await foto(page, "D07", "titulo-vacio");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await pestana(page, "Hitos").click();
  await page.getByLabel("Fecha", { exact: true }).fill("2027-06-01");
  await page.getByRole("button", { name: "Añadir hito" }).click();
  await expect(page.getByRole("alert")).toContainText("La Descripción del hito es obligatoria");
  await foto(page, "D07", "hito-sin-descripcion");
  await pestana(page, "Modificados").click();
  await page.getByLabel("Nº", { exact: true }).fill("9");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("La Descripción es obligatoria");
  await foto(page, "D07", "modificado-sin-descripcion");
  reg.nota("Paso 3: la instantánea es idéntica");
  const despues = psql(reg, instantanea);
  expect(despues.filas).toEqual(antes.filas);
  reg.nota("Paso 4: prueba de contrato");
  expect.soft(vitest(reg, "tests/contrato-legacy.test.ts")).toMatch(/^8 passed/);
});

const ID_E2E = 104;
/** La raíz de la familia del 104: a ella se asocian la fila de la cola y los hashes. */
const RAIZ_E2E = `WITH RECURSIVE s(id, padre) AS (SELECT idexpediente, idexpedientepadre FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${ID_E2E} UNION ALL SELECT e.idexpediente, e.idexpedientepadre FROM expedientes_legacy.tbexpedientes e JOIN s ON e.idexpediente = s.padre) SELECT id FROM s WHERE padre IS NULL;`;
const colaE2e = (raiz: string) =>
  `SELECT idcola, ordinale2e, tipoorigen, estado, estadoimportacion, coalesce(idusuarioorigen::text, 'NULL') AS usuario, to_char(fechadeteccion, 'YYYYMMDDHH24MISS') AS marca, md5(jsongenerado) AS md5, hashdetectado FROM expedientes_legacy.tbe2ecola WHERE idexpediente = ${raiz} ORDER BY idcola;`;
const hashesE2e = (raiz: string) =>
  `SELECT coalesce(hashultimaexportacion, 'NULL') AS ultima, coalesce(hashactual, 'NULL') AS actual FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${raiz};`;
const enlacesVivosE2e = (raiz: string) =>
  `SELECT count(*) FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente IN (${ID_E2E}, ${raiz}) AND fechabaja IS NULL;`;

/** «Enlazar a E2E» / «Desvincular de E2E» sobre un expediente (la API que usa el botón del buscador). */
async function alternarE2e(page: Page, id: number) {
  const respuesta = await page.request.post(`/api/expedientes/${id}/e2e`, { data: {} });
  expect(respuesta.status()).toBe(200);
}

test(titulo("D08"), async ({ page }) => {
  const reg = new Registro("D08");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");

  const raiz = psql(reg, RAIZ_E2E).filas[0]?.[0] ?? "";
  expect(raiz).toMatch(/^\d+$/);
  reg.nota(
    `Paso 1: se enlaza el expediente ${ID_E2E} (familia de la raíz ${raiz}) a E2E: primera exportación, la del enlace`,
  );
  await iniciarSesion(page, "tramitadora");
  await alternarE2e(page, ID_E2E);
  const enlazado = psql(reg, colaE2e(raiz));
  expect(enlazado.filas).toHaveLength(1);
  const hashEnlace = enlazado.filas[0]?.[8];
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hashEnlace, "NULL"]]);
  const ficheros = readdirSync(carpeta);

  reg.nota("Paso 2: Registrar un cambio en la ficha (Observaciones «UAT D08»)");
  await observaciones(page, ID_E2E, "UAT D08");
  await foto(page, "D08", "registrado");

  reg.nota("Paso 3: una fila nueva en la cola, con el contrato del aviso de cambio");
  const cambio = psql(reg, colaE2e(raiz));
  expect(cambio.filas).toHaveLength(2);
  const [, ordinal, origen, estado, importacion, usuario, marca, md5, hash] = cambio.filas[1] ?? [];
  expect([origen, estado, importacion, usuario]).toEqual(["Auto", "Enviado", "Pendiente", "NULL"]);
  expect(hash).toMatch(/^\d{10}$/);
  expect(hash).not.toBe(hashEnlace);

  reg.nota("Paso 4: el fichero nuevo tiene el nombre y los bytes de JSONGenerado");
  const nombre = `${raiz}_${ordinal}_${marca}.json`;
  expect(readdirSync(carpeta).filter((f) => !ficheros.includes(f))).toEqual([nombre]);
  const bytes = readFileSync(join(carpeta, nombre));
  reg.literal(`${nombre}: ${bytes.length} bytes`, bytes.subarray(0, 300).toString("utf8"));
  expect(createHash("md5").update(bytes).digest("hex")).toBe(md5);
  expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
  expect(bytes.toString("utf8")).toContain("UAT D08");

  reg.nota(
    "Paso 5: HashUltimaExportacion y HashActual de la raíz = HashDetectado de la fila nueva",
  );
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hash, hash]]);

  reg.nota("Paso 6: añadir un hito cambia lo exportado: otra fila y otro fichero");
  await anadirHito(page, ID_E2E, "UAT D08", "2027-03-01");
  const conHito = psql(reg, colaE2e(raiz));
  expect(conHito.filas).toHaveLength(3);
  const hashHito = conHito.filas[2]?.[8];
  expect(hashHito).not.toBe(hash);
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hashHito, hashHito]]);
  const ficherosHito = readdirSync(carpeta);
  expect(ficherosHito).toHaveLength(ficheros.length + 2);

  reg.nota("Paso 7: repetir el mismo hito no cambia lo exportado: ni fila, ni fichero, ni hashes");
  await abrirFicha(page, ID_E2E, "hitos");
  await page.getByLabel("Descripción", { exact: true }).fill("UAT D08");
  await page.getByLabel("Fecha", { exact: true }).fill("2027-03-01");
  await page.getByRole("button", { name: "Añadir hito" }).click();
  await page.getByRole("button", { name: "Sustituir" }).click();
  await expect(page.getByText("Hito guardado.")).toBeVisible();
  expect(psql(reg, colaE2e(raiz)).filas).toEqual(conHito.filas);
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hashHito, hashHito]]);
  expect(readdirSync(carpeta)).toEqual(ficherosHito);

  reg.nota(
    "Paso 8: se desvincula para no afectar a las demás pruebas; la cola y la carpeta no cambian",
  );
  await alternarE2e(page, ID_E2E);
  expect(psql(reg, enlacesVivosE2e(raiz)).filas).toEqual([["0"]]);
  expect(psql(reg, colaE2e(raiz)).filas).toEqual(conHito.filas);

  reg.nota("Paso 9: pruebas automáticas");
  expect.soft(vitest(reg, "tests/e2e-aviso.test.ts")).toMatch(pasan);
});

test(titulo("D09"), async ({ page }) => {
  const reg = new Registro("D09");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  const apartada = `${carpeta}-apartada`;

  const raiz = psql(reg, RAIZ_E2E).filas[0]?.[0] ?? "";
  expect(raiz).toMatch(/^\d+$/);
  reg.nota(
    `Paso 1: se enlaza el expediente ${ID_E2E} (familia de la raíz ${raiz}); queda su primera exportación y se toma el estado`,
  );
  await iniciarSesion(page, "tramitadora");
  await alternarE2e(page, ID_E2E);
  const antes = { cola: psql(reg, colaE2e(raiz)).filas, hashes: psql(reg, hashesE2e(raiz)).filas };
  const ficheros = readdirSync(carpeta);
  const erroresAviso = () =>
    lineasDeRegistro(reg, "No se pudo exportar a E2E el cambio del expediente").filter(
      (l) => (l.log as { level?: string } | undefined)?.level === "ERROR",
    ).length;
  const erroresPrevios = erroresAviso();

  reg.nota("Paso 2: la carpeta de entrada de E2E deja de estar disponible y se registra un cambio");
  renameSync(carpeta, apartada);
  try {
    await observaciones(page, ID_E2E, "UAT D09");
    await foto(page, "D09", "guardado-sin-entrega");
  } finally {
    renameSync(apartada, carpeta);
  }

  reg.nota("Paso 3: lo guardado se mantiene; no hay fila, ni fichero, ni cambio de hashes");
  expect(
    psql(
      reg,
      `SELECT observaciones FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${ID_E2E};`,
    ).filas,
  ).toEqual([["UAT D09"]]);
  expect(psql(reg, colaE2e(raiz)).filas).toEqual(antes.cola);
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual(antes.hashes);
  expect(readdirSync(carpeta)).toEqual(ficheros);

  reg.nota("Paso 4: el registro de la aplicación deja un ERROR del aviso de esta ejecución");
  await expect.poll(erroresAviso, { timeout: 10_000 }).toBe(erroresPrevios + 1);

  reg.nota("Paso 5: se desvincula");
  await alternarE2e(page, ID_E2E);
  expect(psql(reg, enlacesVivosE2e(raiz)).filas).toEqual([["0"]]);
});

test(titulo("D10"), async ({ page }) => {
  const reg = new Registro("D10");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  const empresa = page
    .getByRole("list", { name: "Empresas encontradas" })
    .getByRole("listitem")
    .filter({ hasText: "Comunicaciones Tácticas del Duero, S.L." });

  const tarjetaCtd = page
    .locator(".fi-nodo")
    .filter({ hasText: "Comunicaciones Tácticas del Duero, S.L." });

  const raiz = psql(reg, RAIZ_E2E).filas[0]?.[0] ?? "";
  expect(raiz).toMatch(/^\d+$/);
  const usuarioRed = psql(
    reg,
    "SELECT usuario_red FROM expedientes.usuarios WHERE email = 'tramitadora01@ejemplo.invalid';",
  ).filas[0]?.[0];
  expect(usuarioRed).toBeTruthy();
  reg.nota(`Paso 1: se enlaza el expediente ${ID_E2E} (familia de la raíz ${raiz}) a E2E`);
  await iniciarSesion(page, "tramitadora");
  // D08 y D09 ya dejan filas de esta raíz en la cola: se cuenta desde lo que hubiera.
  const previas = psql(reg, colaE2e(raiz)).filas.length;
  await alternarE2e(page, ID_E2E);
  const enlazado = psql(reg, colaE2e(raiz));
  expect(enlazado.filas).toHaveLength(previas + 1);
  const ficheros = readdirSync(carpeta);

  reg.nota("Paso 2: en Suministradores se arrastra «Comunicaciones Tácticas del Duero» al Órgano");
  await abrirFicha(page, ID_E2E, "suministradores");
  await page.getByLabel("Buscar empresa por nombre, CIF o nemotécnico").fill("Duero");
  await expect(empresa).toBeVisible();
  await empresa.dragTo(page.locator('[data-destino="raiz"]'));
  await expect(page.locator(".fs-live")).toContainText("CTD añadida como contratista principal.");
  await foto(page, "D10", "empresa-colocada");

  reg.nota(
    "Paso 3: fila nueva «Auto»/«Enviado» sin usuario de origen y fichero nuevo con la empresa",
  );
  const colocada = psql(reg, colaE2e(raiz));
  expect(colocada.filas).toHaveLength(previas + 2);
  const [, ordinal, origen, estado, importacion, usuario, marca, md5, hash] =
    colocada.filas[previas + 1] ?? [];
  expect([origen, estado, importacion, usuario]).toEqual(["Auto", "Enviado", "Pendiente", "NULL"]);
  expect(hash).not.toBe(enlazado.filas[previas]?.[8]);
  const nombre = `${raiz}_${ordinal}_${marca}.json`;
  expect(readdirSync(carpeta).filter((f) => !ficheros.includes(f))).toEqual([nombre]);
  const bytes = readFileSync(join(carpeta, nombre));
  reg.literal(`${nombre}: ${bytes.length} bytes`, bytes.subarray(0, 300).toString("utf8"));
  expect(createHash("md5").update(bytes).digest("hex")).toBe(md5);
  expect(bytes.toString("utf8")).toContain("Comunicaciones Tácticas del Duero");

  reg.nota("Paso 4: meta.user es el usuario de red de la tramitadora, no un valor fijo");
  expect(bytes.toString("utf8")).toContain(`"user": "${usuarioRed}"`);
  expect(bytes.toString("utf8")).not.toContain("expedientes-web");
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hash, hash]]);

  reg.nota("Paso 5: quitar la empresa cambia lo exportado: otra fila y otro fichero");
  await tarjetaCtd.click();
  await page.getByRole("button", { name: "Quitar de expediente" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Quitar del expediente" }).click();
  await expect(tarjetaCtd).toHaveCount(0);
  await foto(page, "D10", "empresa-quitada");
  const quitada = psql(reg, colaE2e(raiz));
  expect(quitada.filas).toHaveLength(previas + 3);
  const hashQuitada = quitada.filas[previas + 2]?.[8];
  expect(hashQuitada).not.toBe(hash);
  expect(readdirSync(carpeta)).toHaveLength(ficheros.length + 2);
  expect(psql(reg, hashesE2e(raiz)).filas).toEqual([[hashQuitada, hashQuitada]]);

  reg.nota("Paso 6: se desvincula; la cola no cambia");
  await alternarE2e(page, ID_E2E);
  expect(psql(reg, enlacesVivosE2e(raiz)).filas).toEqual([["0"]]);
  expect(psql(reg, colaE2e(raiz)).filas).toEqual(quitada.filas);

  reg.nota("Paso 7: pruebas automáticas");
  expect.soft(vitest(reg, "tests/e2e-aviso-escrituras.test.ts")).toMatch(pasan);
});

/** Todas las escrituras de la ficha (cabecera, hitos, modificados, empresas, entidades, responsables y anualidades). */
const ESCRITURAS_DE_LA_FICHA: [string, string, object?][] = [
  ["PUT", "/api/expedientes/108", { titulo: "UAT D11 no debe guardarse" }],
  ["POST", "/api/expedientes/108/hitos", { fecha: "2027-06-01", descripcion: "UAT D11" }],
  ["DELETE", "/api/expedientes/108/hitos/2027-06-01"],
  ["POST", "/api/expedientes/108/modificados", { numero: 99, descripcion: "UAT D11" }],
  ["PUT", "/api/expedientes/108/modificados/1", { numero: 99, descripcion: "UAT D11" }],
  ["DELETE", "/api/expedientes/108/modificados/1"],
  ["POST", "/api/expedientes/108/suministradores", { idSuministrador: 1 }],
  ["PATCH", "/api/expedientes/108/suministradores/1", { idPadre: null }],
  ["DELETE", "/api/expedientes/108/suministradores/1"],
  ["POST", "/api/expedientes/108/comerciales", { idComercial: 1 }],
  ["DELETE", "/api/expedientes/108/comerciales/1"],
  ["POST", "/api/expedientes/108/cpvs", { idCpv: 1 }],
  ["DELETE", "/api/expedientes/108/cpvs/1"],
  ["POST", "/api/expedientes/108/lugares", { idLugar: 1 }],
  ["DELETE", "/api/expedientes/108/lugares/1"],
  ["POST", "/api/expedientes/108/pecal", { idPecal: 1 }],
  ["DELETE", "/api/expedientes/108/pecal/1"],
  ["POST", "/api/expedientes/108/racs", { idRac: 1 }],
  ["DELETE", "/api/expedientes/108/racs/1"],
  ["POST", "/api/expedientes/108/responsables", { idUsuario: 1, rol: "Jefe de proyecto" }],
  ["PATCH", "/api/expedientes/108/responsables/1", { rol: "Jefe de proyecto" }],
  ["DELETE", "/api/expedientes/108/responsables/1"],
  ["POST", "/api/expedientes/108/anualidades", { anio: 2027, importe: 1 }],
  ["DELETE", "/api/expedientes/108/anualidades/2027"],
];

test(titulo("D11"), async ({ page, request }) => {
  const reg = new Registro("D11");
  const tablas = [
    "tbexpedientes",
    "tbexpedienteshitos",
    "tbexpedientesmodificados",
    "tbexpedientessuministradores",
    "tbexpedientescomerciales",
    "tbexpedientescpvs",
    "tbexpedienteslugaresejecucion",
    "tbexpedientespecal",
    "tbexpedientesracs",
    "tbexpedientesresponsables",
    "tbexpedientesanualidades",
  ];
  const huella = `SELECT ${tablas
    .map(
      (t) =>
        `(SELECT coalesce(md5(string_agg(x::text, ',' ORDER BY x::text)), 'vacía') FROM expedientes_legacy.${t} x WHERE x.idexpediente = 108) AS ${t}`,
    )
    .join(
      ", ",
    )}, (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS ultimo_cambio, (SELECT count(*) FROM expedientes_legacy.tbe2ecola) AS cola_e2e;`;

  reg.nota("Paso 1: huella del expediente 108 y de lo que cuelga de él");
  const antes = psql(reg, huella);

  const respuestas = async (cliente: Page["request"], etiqueta: string) => {
    const lineas: string[] = [];
    for (const [metodo, url, data] of ESCRITURAS_DE_LA_FICHA) {
      const res = await cliente.fetch(url, { method: metodo, data });
      const cuerpo = (await res.json().catch(() => ({}))) as { error?: string };
      lineas.push(`${metodo} ${url} → ${res.status()} ${cuerpo.error ?? ""}`.trimEnd());
    }
    reg.literal(`${etiqueta}: ${lineas.length} escrituras`, lineas.join("\n"));
    return lineas;
  };

  reg.nota("Paso 2: sin sesión, cada escritura responde 401");
  const sinSesion = await respuestas(request, "Sin sesión");
  for (const linea of sinSesion) expect(linea).toMatch(/→ 401 Sesión no iniciada\.$/);

  reg.nota("Paso 3: con sesión de técnico, cada escritura responde 403");
  await iniciarSesion(page, "tecnico");
  await foto(page, "D11", "tecnico-con-sesion");
  const tecnico = await respuestas(page.request, "Técnico");
  for (const linea of tecnico) expect(linea).toMatch(/→ 403 Solo las personas tramitadoras/);

  reg.nota("Paso 4: la huella es idéntica");
  expect(psql(reg, huella).filas).toEqual(antes.filas);
});

test(titulo("D12"), async ({ page, request }) => {
  const reg = new Registro("D12");
  const filas = `SELECT idexpedienteresponsable AS id, idusuario, espreventa, esjefeproyecto, correosiempre FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = 127 ORDER BY idexpedienteresponsable;`;
  const huella =
    "SELECT (SELECT coalesce(md5(string_agg(x::text, ',' ORDER BY x::text)), 'vacía') FROM expedientes_legacy.tbexpedientesresponsables x WHERE x.idexpediente = 127) AS responsables, (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS ultimo_cambio, (SELECT coalesce(md5(string_agg(x::text, ',' ORDER BY x::text)), 'vacía') FROM expedientes_legacy.tbultimocambio x) AS filas_ultimo_cambio;";
  const idDe = (usuario: string) => {
    const fila = psql(reg, filas).filas.find((f) => f[1] === usuario);
    if (!fila) throw new Error(`No hay responsable ${usuario} en el expediente 127`);
    return fila[0] as string;
  };

  reg.nota("Paso 1: estado de partida y caso límite del Access (casilla vacía y casilla nula)");
  expect(psql(reg, filas).filas.map((f) => f.slice(1))).toEqual([["900012", "No", "No", "No"]]);
  psql(
    reg,
    "INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario, espreventa, esjefeproyecto, correosiempre) VALUES (127, 900013, '', NULL, 'Sí') RETURNING idexpedienteresponsable;",
  );

  await iniciarSesion(page, "tramitadora");
  const ruta = "/api/expedientes/127/responsables";
  const lanzar = async (metodo: string, url: string, data?: object) => {
    const res = await page.request.fetch(url, { method: metodo, data });
    const cuerpo = (await res.text()).trim();
    reg.literal(`${metodo} ${url} ${data ? JSON.stringify(data) : ""} → ${res.status()}`, cuerpo);
    return { estado: res.status(), cuerpo };
  };

  reg.nota(
    "Paso 2: añadir a 900014 como jefe de proyecto; el resto sin marcar se guarda como «No»",
  );
  expect((await lanzar("POST", ruta, { idUsuario: 900014, esJefeProyecto: true })).estado).toBe(
    204,
  );
  expect(psql(reg, filas).filas.map((f) => f.slice(1))).toEqual([
    ["900012", "No", "No", "No"],
    ["900013", "", "", "Sí"],
    ["900014", "No", "Sí", "No"],
  ]);
  await foto(page, "D12", "alta-por-la-api");

  reg.nota("Paso 3: editar a 900013: lo vacío y lo nulo pasan a «No» y Avisos pasa de «Sí» a «No»");
  expect(
    (await lanzar("PATCH", `${ruta}/${idDe("900013")}`, { correoSiempre: false })).estado,
  ).toBe(204);
  expect(psql(reg, filas).filas.map((f) => f.slice(1))).toEqual([
    ["900012", "No", "No", "No"],
    ["900013", "No", "No", "No"],
    ["900014", "No", "Sí", "No"],
  ]);

  reg.nota(
    "Paso 4: quitar a 900014; el último cambio queda a nombre de Tramitadora 01 en el expediente 127",
  );
  expect((await lanzar("DELETE", `${ruta}/${idDe("900014")}`)).estado).toBe(204);
  expect(psql(reg, filas).filas.map((f) => f[1])).toEqual(["900012", "900013"]);
  expect(
    psql(
      reg,
      "SELECT idusuariocambio, idexpediente FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
    ).filas,
  ).toEqual([["900003", "127"]]);

  reg.nota("Paso 5: los rechazos no cambian ni los responsables ni TbUltimoCambio");
  const antes = psql(reg, huella);
  const ajeno = psql(
    reg,
    "SELECT min(idexpedienteresponsable) FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente <> 127;",
  ).filas[0]?.[0];
  const rechazos: [string, string, object | undefined, number, RegExp][] = [
    ["POST", ruta, {}, 409, /No se ha indicado el usuario del responsable/],
    [
      "POST",
      ruta,
      { idUsuario: 900013, esPreventa: true },
      409,
      /Ese usuario ya es responsable de este expediente\./,
    ],
    ["POST", ruta, { idUsuario: 2_000_000_001 }, 409, /El usuario indicado no existe\./],
    [
      "PATCH",
      `${ruta}/${ajeno}`,
      { esPreventa: true },
      404,
      /Responsable no encontrado en este expediente\./,
    ],
    ["PATCH", `${ruta}/${idDe("900013")}`, {}, 400, /Parámetros no válidos/],
  ];
  for (const [metodo, url, data, estado, texto] of rechazos) {
    const r = await lanzar(metodo, url, data);
    expect(r.estado).toBe(estado);
    expect(r.cuerpo).toMatch(texto);
  }
  expect(psql(reg, huella).filas).toEqual(antes.filas);

  const escrituras = (id: string): [string, string, object?][] => [
    ["POST", ruta, { idUsuario: 900015 }],
    ["PATCH", `${ruta}/${id}`, { esPreventa: true }],
    ["DELETE", `${ruta}/${id}`],
  ];
  const sinSesion: string[] = [];
  for (const [metodo, url, data] of escrituras(idDe("900013"))) {
    const res = await request.fetch(url, { method: metodo, data });
    sinSesion.push(
      `${metodo} ${url} → ${res.status()} ${((await res.json()) as { error: string }).error}`,
    );
  }
  reg.literal("Sin sesión", sinSesion.join("\n"));
  for (const linea of sinSesion) expect(linea).toMatch(/→ 401 Sesión no iniciada\.$/);

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "tecnico");
  for (const [metodo, url, data] of escrituras(idDe("900013"))) {
    const r = await lanzar(metodo, url, data);
    expect(r.estado).toBe(403);
    expect(r.cuerpo).toContain(
      "Solo las personas tramitadoras pueden modificar las entidades del expediente.",
    );
  }
  await foto(page, "D12", "tecnico-con-sesion");
  expect(psql(reg, huella).filas).toEqual(antes.filas);

  reg.nota(
    "Paso 6: quitar un responsable no escribe fuera de expedientes_legacy (GR-1 no se porta)",
  );
  expect(
    psql(
      reg,
      "SELECT count(*) FROM information_schema.tables WHERE table_name ILIKE 'tbproyectos_riesgos';",
    ).filas,
  ).toEqual([["0"]]);

  reg.nota("Paso 7: pruebas automáticas");
  expect
    .soft(vitest(reg, "tests/entidades-ficha.test.ts", "-t", "Responsables: paridad con el legacy"))
    .toMatch(pasan);
});
