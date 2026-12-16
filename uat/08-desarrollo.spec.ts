import type { Page } from "@playwright/test";
import { abrirFicha, expect, foto, iniciarSesion, pestana, test, titulo } from "./ayudas";
import { lineasDeRegistro, psql, Registro, vitest } from "./desarrollo";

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

const cadenaD01 = (c: string) =>
  `SELECT ejercito, cadenapecal, cadenahitos, tipoparalista, cadenacontratistas FROM expedientes_legacy.tbexpedientesconentidades WHERE idexpediente = ${c};`;

test(titulo("D01"), async ({ page }) => {
  const reg = new Registro("D01");
  reg.nota("Paso 1: caché de la semilla del expediente 105");
  const antes = psql(reg, cadenaD01("105"));
  expect(antes.filas).toEqual([
    [
      "Órgano Central",
      "",
      "Entrega de la primera unidad;13/04/2025|Formación de usuarios;07/06/2025|Revisión crítica de diseño;15/08/2025",
      "C",
      "GEI",
    ],
  ]);
  reg.nota("Paso 2: se desfasa la caché");
  psql(
    reg,
    "UPDATE expedientes_legacy.tbexpedientesconentidades SET ejercito = 'DESFASADO', cadenapecal = 'DESFASADO', cadenahitos = 'DESFASADO' WHERE idexpediente = 105;",
  );
  reg.nota("Paso 3: Registrar en la web como la tramitadora");
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 105, "UAT D01");
  await foto(page, "D01", "registrado");
  reg.nota("Paso 4: la caché vuelve a los valores del paso 1");
  const despues = psql(reg, cadenaD01("105"));
  expect(despues.filas).toEqual(antes.filas);
  reg.nota("Paso 5: pruebas automáticas");
  expect
    .soft(vitest(reg, "tests/registrar.test.ts", "-t", "TbExpedientesConEntidades"))
    .toMatch(/^2 passed \| 94 skipped/);
  expect.soft(vitest(reg, "tests/conentidades.test.ts")).toMatch(/^55 passed/);
});

test(titulo("D02"), async ({ page }) => {
  const reg = new Registro("D02");
  const consulta =
    "SELECT cadenahitos, ejercito FROM expedientes_legacy.tbexpedientesconentidades WHERE idexpediente = 106;";
  const semilla = [
    "Formación de usuarios;24/12/2026|Revisión crítica de diseño;18/05/2026|Puesta en servicio;09/10/2026",
    "Ejército del Aire y del Espacio",
  ];
  reg.nota("Paso 1: caché de la semilla del expediente 106");
  expect(psql(reg, consulta).filas).toEqual([semilla]);
  reg.nota("Paso 2: se desfasa la caché");
  psql(
    reg,
    "UPDATE expedientes_legacy.tbexpedientesconentidades SET cadenahitos = 'MARCA', ejercito = 'MARCA' WHERE idexpediente = 106;",
  );
  reg.nota("Paso 3: un modificado no toca la caché");
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 106, "modificados");
  await page.getByLabel("Nº", { exact: true }).fill("1");
  await page.getByLabel("Descripción", { exact: true }).fill("D02 UAT");
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(page.getByText("Modificado guardado.")).toBeVisible();
  await foto(page, "D02", "modificado-guardado");
  expect(psql(reg, consulta).filas).toEqual([["MARCA", "MARCA"]]);
  reg.nota("Paso 4: un hito recalcula la cadena de hitos y el resto de la caché");
  await anadirHito(page, 106, "D02 UAT hito", "2027-01-15");
  await foto(page, "D02", "hito-guardado");
  expect(psql(reg, consulta).filas).toEqual([
    [`${semilla[0]}|D02 UAT hito;15/01/2027`, semilla[1]],
  ]);
  reg.nota("Paso 5: pruebas automáticas");
  expect.soft(vitest(reg, "tests/hitos.test.ts")).toMatch(/^54 passed/);
  expect.soft(vitest(reg, "tests/modificados.test.ts")).toMatch(/^71 passed/);
});

test(titulo("D03"), async ({ page }) => {
  const reg = new Registro("D03");
  reg.nota("Paso 1: tres hitos con descripción de 100 letras «A»");
  await iniciarSesion(page, "tramitadora");
  for (const dia of ["2027-02-01", "2027-02-02", "2027-02-03"]) {
    await anadirHito(page, 107, "A".repeat(100), dia);
  }
  await foto(page, "D03", "tres-hitos");
  reg.nota("Paso 2: caché de hitos recortada");
  const cadena = psql(
    reg,
    "SELECT length(cadenahitos) AS largo, (length(cadenahitos) - length(replace(cadenahitos, '|', ''))) + 1 AS elementos, right(cadenahitos, 30) AS final FROM expedientes_legacy.tbexpedientesconentidades WHERE idexpediente = 107;",
  );
  expect(cadena.filas).toEqual([["144", "2", "AAAAAAAAAAAAAAAAAAA;01/02/2027"]]);
  reg.nota("Paso 3: los hitos se guardaron");
  expect(
    psql(
      reg,
      "SELECT count(*) AS hitos FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = 107;",
    ).filas,
  ).toEqual([["4"]]);
  reg.nota("Paso 4: registro de la aplicación");
  const avisos = lineasDeRegistro(reg, "Cadena de la caché recortada");
  expect(avisos.map((a) => [a.columna, a.longitud, a.maximo])).toEqual([
    ["cadenahitos", 256, 255],
    ["cadenahitos", 368, 255],
  ]);
  reg.nota("Paso 5: pruebas automáticas");
  expect
    .soft(vitest(reg, "tests/conentidades.test.ts", "-t", "255"))
    .toMatch(/^15 passed \| 40 skipped/);
});

test(titulo("D04"), async ({ page }) => {
  const reg = new Registro("D04");
  reg.nota("Paso 1: la tramitadora registra un cambio en el expediente 110");
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 110, "UAT D04");
  await foto(page, "D04", "cambio-de-carla");
  reg.nota("Paso 2: último cambio de Carla (id sintético de Lanzadera 900003)");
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
  reg.nota("Paso 5: la administradora actúa como Carla sobre el expediente 50");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  await page.getByRole("dialog").getByLabel("Motivo").fill("Prueba UAT de la ficha D04");
  await page.getByRole("dialog").getByRole("button", { name: "Empezar a ver como Carla" }).click();
  await page.getByRole("button", { name: "Actuar como Carla" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Motivo para actuar")
    .fill("Cambio D04 actuando como Carla");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Empezar a actuar como Carla" })
    .click();
  await expect(page.getByLabel("Suplantación activa: actuando como otra persona")).toBeVisible();
  await observaciones(page, 50, "Cambio D04");
  await foto(page, "D04", "marta-actuando-como-carla");
  await page.getByRole("button", { name: "Salir", exact: true }).click();
  reg.nota("Paso 6: el último cambio queda a nombre del sujeto (Carla), no de la administradora");
  const filas = psql(
    reg,
    "SELECT idusuariocambio, idexpediente FROM expedientes_legacy.tbultimocambio ORDER BY idusuariocambio;",
  );
  expect(filas.filas).toEqual([["900003", "50"]]);
  const lanzadera = psql(
    reg,
    "SELECT id_lanzadera, email FROM expedientes.usuarios WHERE email IN ('persona.prueba06@ejemplo.invalid', 'persona.prueba01@ejemplo.invalid');",
  );
  expect(Object.fromEntries(lanzadera.filas.map(([id, email]) => [email, id]))).toEqual({
    "persona.prueba06@ejemplo.invalid": "900003",
    "persona.prueba01@ejemplo.invalid": "900017",
  });
  reg.nota("Paso 7: pruebas automáticas");
  expect.soft(vitest(reg, "tests/ultimo-cambio.test.ts")).toMatch(/^8 passed/);
});

test(titulo("D05"), async ({ page }) => {
  const reg = new Registro("D05");
  reg.nota("Paso 1: un cambio confirmado y un rechazo en el expediente 111");
  await iniciarSesion(page, "tramitadora");
  await observaciones(page, 111, "UAT D05");
  await foto(page, "D05", "cambio-confirmado");
  await editar(page);
  await page.getByLabel("Título", { exact: true }).fill("");
  await registrar(page);
  await expect(page.getByRole("alert")).toContainText("El título del expediente es obligatorio");
  await foto(page, "D05", "rechazo");
  reg.nota("Paso 2: registro de la aplicación");
  const avisos = lineasDeRegistro(reg, "Aviso a E2E sin enviar").filter(
    (l) => l.expediente === 111,
  );
  expect(avisos).toHaveLength(1);
  expect(avisos[0]?.msg).toBe(
    "Aviso a E2E sin enviar: adaptador del MVP, HashActual no se escribe (requisito previo de la convivencia, issue #42)",
  );
  reg.nota("Paso 3: el adaptador del MVP no escribe HashActual");
  expect(
    psql(reg, "SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE hashactual IS NOT NULL;")
      .filas,
  ).toEqual([["0"]]);
  reg.nota("Paso 4: pruebas automáticas");
  expect
    .soft(vitest(reg, "tests/registrar.test.ts", "-t", "el aviso a E2E"))
    .toMatch(/^4 passed \| 92 skipped/);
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
  reg.nota("Paso 2: objeto a NULL; saltos y tabulador conservados, espacios finales recortados");
  expect(
    psql(
      reg,
      "SELECT objetocontrato IS NULL AS objeto_nulo, observaciones = E'Línea 1\\nLínea 2\\n\\tcon tabulador' AS saltos_y_tab_ok FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 108;",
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
    .toMatch(/^1 passed \| 95 skipped/);
  expect
    .soft(vitest(reg, "tests/registrar.test.ts", "-t", "conserva tabuladores"))
    .toMatch(/^1 passed \| 95 skipped/);
});

test(titulo("D07"), async ({ page }) => {
  const reg = new Registro("D07");
  const instantanea =
    "SELECT (SELECT md5(t::text) FROM expedientes_legacy.tbexpedientes t WHERE idexpediente = 108) AS cabecera, (SELECT md5(c::text) FROM expedientes_legacy.tbexpedientesconentidades c WHERE idexpediente = 108) AS cache, (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS filas_ultimo_cambio, (SELECT md5(string_agg(h::text, ',' ORDER BY idhitoexpediente)) FROM expedientes_legacy.tbexpedienteshitos h WHERE idexpediente = 108) AS hitos, (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'expedientes_legacy') AS tablas, (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'expedientes_legacy') AS columnas;";
  reg.nota("Paso 1: instantánea");
  const antes = psql(reg, instantanea);
  expect(antes.filas[0]?.slice(4)).toEqual(["30", "218"]);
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
