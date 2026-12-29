import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo } from "./ayudas";
import {
  cacheDe,
  lineasDeRegistro,
  psql,
  Registro,
  retirarCache,
  sembrarCacheDesfasada,
  vitest,
} from "./desarrollo";

test.setTimeout(600_000);

test(titulo("BD01"), async ({ page }) => {
  const reg = new Registro("BD01");

  reg.nota("Paso 1: Técnico (solo lectura) bloqueado con 403 en escrituras del buscador");
  await iniciarSesion(page, "tecnico");
  for (const [metodo, ruta, data] of [
    ["POST", "/api/expedientes/128/cambiar-tipo", { tipo: "acuerdo-marco", idpadre: null }],
    ["POST", "/api/expedientes/128/e2e", {}],
    ["DELETE", "/api/expedientes/128", undefined],
  ] as const) {
    const resp =
      metodo === "DELETE"
        ? await page.request.delete(ruta)
        : await page.request.post(ruta, { data });
    const cuerpo = await resp.text();
    reg.literal(`${metodo} ${ruta} (técnico) -> ${resp.status()}`, cuerpo);
    expect(resp.status()).toBe(403);
    expect(cuerpo).toContain("Solo las personas tramitadoras");
  }

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();

  reg.nota("Paso 2: Administradora en «Ver como» bloqueada con 403 en escrituras y Mostrar estado");
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page
    .getByRole("row", { name: /Tramitadora 01/ })
    .getByRole("button", { name: "Ver como Tramitadora" })
    .click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT BD01 solo lectura");
  await dialogo.getByRole("button", { name: "Empezar a ver como Tramitadora" }).click();
  await expect(page.getByLabel("Suplantación activa: solo lectura")).toBeVisible();

  for (const [metodo, ruta, data] of [
    ["POST", "/api/expedientes/128/cambiar-tipo", { tipo: "acuerdo-marco", idpadre: null }],
    ["POST", "/api/expedientes/128/e2e", {}],
    ["DELETE", "/api/expedientes/128", undefined],
    ["PUT", "/api/preferencias/mostrar-estado", { mostrarEstado: false }],
  ] as const) {
    const resp =
      metodo === "DELETE"
        ? await page.request.delete(ruta)
        : metodo === "PUT"
          ? await page.request.put(ruta, { data })
          : await page.request.post(ruta, { data });
    const cuerpo = await resp.text();
    reg.literal(`${metodo} ${ruta} (Ver como) -> ${resp.status()}`, cuerpo);
    expect(resp.status()).toBe(403);
    expect(cuerpo).toContain("Solo lectura");
  }
  await page.getByRole("button", { name: "Salir", exact: true }).click();

  reg.nota("Paso 3: pruebas automáticas de permisos y 409 sin usuarioRed");
  expect
    .soft(vitest(reg, "tests/mostrar-estado.test.ts", "-t", "usuario de red"))
    .toMatch(/passed/);
});

test(titulo("BD02"), async ({ page }) => {
  const reg = new Registro("BD02");

  reg.nota("Paso 1: GET /api/busqueda/exportar con 2.001 ids devuelve 400");
  await iniciarSesion(page, "tramitadora");
  const ids2001 = Array.from({ length: 2001 }, (_, i) => i + 1).join(",");
  const resp = await page.request.get(`/api/busqueda/exportar?ids=${ids2001}`);
  const cuerpo = await resp.text();
  reg.literal(`GET /api/busqueda/exportar?ids=1..2001 -> ${resp.status()}`, cuerpo);
  expect(resp.status()).toBe(400);
  expect(cuerpo).toContain("Parámetros no válidos: ids.");

  reg.nota("Paso 2: pruebas automáticas de búsqueda y exportación");
  expect.soft(vitest(reg, "tests/busqueda.test.ts")).toMatch(/passed/);
  expect.soft(vitest(reg, "tests/exportar.test.ts")).toMatch(/passed/);
});

test(titulo("BD03"), async ({ page }) => {
  const reg = new Registro("BD03");
  const consultaExp =
    "SELECT esam, eslote, esbasado, esexpediente, idexpedientepadre, tipo FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 103;";

  reg.nota(
    "Paso 1: estado previo de idexpediente = 103 (basado de AM 1) y fila desfasada de la caché",
  );
  const antes = psql(reg, consultaExp);
  expect(antes.filas[0]?.[2]).toBe("Sí");
  expect(antes.filas[0]?.[4]).toBe("1");
  const desfasada = sembrarCacheDesfasada(reg, 103);

  reg.nota("Paso 2: cambiar 103 a basado del lote 22");
  await iniciarSesion(page, "tramitadora");
  const resp = await page.request.post("/api/expedientes/103/cambiar-tipo", {
    data: { tipo: "basado", idpadre: 22 },
  });
  const cuerpo = await resp.text();
  reg.literal(`POST /api/expedientes/103/cambiar-tipo -> ${resp.status()}`, cuerpo);
  expect(resp.status()).toBe(200);

  reg.nota("Paso 3: columnas legacy, TIpo según nuevo padre, caché sin tocar y TbUltimoCambio");
  const despues = psql(reg, consultaExp);
  expect(despues.filas).toEqual([["No", "No", "Sí", "No", "22", "Contrato Basado de Lote"]]);

  expect(cacheDe(reg, 103)).toEqual([desfasada]);
  retirarCache(reg, 103);

  const ultimo = psql(
    reg,
    "SELECT idusuariocambio, idexpediente FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );
  expect(ultimo.filas).toEqual([["900003", "103"]]);

  reg.nota("Paso 4: pruebas automáticas de cambiar-tipo");
  expect.soft(vitest(reg, "tests/cambiar-tipo.test.ts")).toMatch(/passed/);
});

test(titulo("BD04"), async ({ page }) => {
  const reg = new Registro("BD04");

  reg.nota(
    "Paso 1: fila desfasada de la caché, último valor de la secuencia de OrdinalE2E y TbUltimoCambio antes de enlazar",
  );
  const desfasada = sembrarCacheDesfasada(reg, 8);
  // pg_sequence_last_value lee la secuencia sin consumir valores (vacío si aún no se ha usado).
  const previo = Number(
    psql(
      reg,
      "SELECT coalesce(pg_sequence_last_value('expedientes_legacy.tbexpedientes_ordinale2e_seq'::regclass), 0);",
    ).filas[0]?.[0],
  );
  expect(previo).toBeGreaterThanOrEqual(0);
  const ultimoAntes = psql(
    reg,
    "SELECT idexpediente, fechacambio FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );

  reg.nota("Paso 2: enlazar familia de AM 8 ({8, 101, 142}) a E2E");
  await iniciarSesion(page, "tramitadora");
  const enlazar = await page.request.post("/api/expedientes/8/e2e", { data: {} });
  const cuerpoEnlazar = await enlazar.text();
  reg.literal(`POST /api/expedientes/8/e2e (enlazar) -> ${enlazar.status()}`, cuerpoEnlazar);
  expect(enlazar.status()).toBe(200);
  expect(JSON.parse(cuerpoEnlazar)).toEqual({ accion: "enlazar", cantidad: 3, enlazado: true });

  reg.nota(
    "Paso 3: TbE2EEnlaces y OrdinalE2E en el orden de la familia, caché sin tocar y sin TbUltimoCambio",
  );
  const enlaces = psql(
    reg,
    "SELECT idexpediente, ordinale2e, idusuarioalta, fechabaja FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente IN (8, 101, 142) AND fechabaja IS NULL ORDER BY ordinale2e;",
  );
  // La familia se recorre en anchura desde la raíz (8, 101, 142) y cada miembro toma un valor de la
  // secuencia: estrictamente creciente y por encima del previo; se aceptan huecos (no MAX + posición).
  expect(enlaces.filas.map((f) => f[0])).toEqual(["8", "101", "142"]);
  const ordinales = enlaces.filas.map((f) => Number(f[1]));
  expect(ordinales[0]).toBeGreaterThan(previo);
  expect(ordinales[1]).toBeGreaterThan(ordinales[0] as number);
  expect(ordinales[2]).toBeGreaterThan(ordinales[1] as number);
  expect(enlaces.filas.every((f) => f[2] === "900003" && f[3] === "")).toBe(true);
  expect(
    psql(
      reg,
      "SELECT idexpediente, ordinale2e FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (8, 101, 142) ORDER BY ordinale2e;",
    ).filas,
  ).toEqual(enlaces.filas.map((f) => [f[0], f[1]]));

  expect(cacheDe(reg, 8)).toEqual([desfasada]);
  retirarCache(reg, 8);

  const ultimoDespues = psql(
    reg,
    "SELECT idexpediente, fechacambio FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );
  expect(ultimoDespues.filas).toEqual(ultimoAntes.filas);

  reg.nota("Paso 4: desvincular familia de AM 8 y ejecutar tests/e2e.test.ts");
  const desvincular = await page.request.post("/api/expedientes/8/e2e", { data: {} });
  reg.literal(
    `POST /api/expedientes/8/e2e (desvincular) -> ${desvincular.status()}`,
    await desvincular.text(),
  );
  expect(desvincular.status()).toBe(200);
  const bajas = psql(
    reg,
    "SELECT count(*) FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente IN (8, 101, 142) AND fechabaja IS NULL;",
  );
  expect(bajas.filas).toEqual([["0"]]);
  expect(
    psql(
      reg,
      "SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (8, 101, 142) AND ordinale2e IS NOT NULL;",
    ).filas,
  ).toEqual([["0"]]);

  expect.soft(vitest(reg, "tests/e2e.test.ts")).toMatch(/passed/);
});

test(titulo("BD05"), async ({ page }) => {
  const reg = new Registro("BD05");
  const tablas = [
    "tbexpedientesconentidades",
    "tbexpedientessuministradores",
    "tbexpedienteshitos",
    "tbexpedientesanualidades",
    "tbexpedientesmodificados",
    "tbexpedientesresponsables",
    "tbexpedientescomerciales",
    "tbexpedientescpvs",
    "tbexpedienteslugaresejecucion",
    "tbexpedientespecal",
    "tbexpedientesracs",
    "tbexpedientes",
  ];

  reg.nota("Paso 1: estado previo de TbUltimoCambio y filas del expediente 143");
  const ultimoAntes = psql(
    reg,
    "SELECT idexpediente, fechacambio FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );
  const existeAntes = psql(
    reg,
    "SELECT idexpediente, codexplargo FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 143;",
  );
  expect(existeAntes.filas).toEqual([["143", "EXP-2026-0143"]]);

  reg.nota("Paso 2: DELETE /api/expedientes/143 como tramitadora");
  await iniciarSesion(page, "tramitadora");
  const resp = await page.request.delete("/api/expedientes/143");
  const cuerpo = await resp.text();
  reg.literal(`DELETE /api/expedientes/143 -> ${resp.status()}`, cuerpo);
  expect(resp.status()).toBe(200);

  reg.nota("Paso 3: 0 filas en las 12 tablas legacy y TbUltimoCambio intacto");
  const conteos = psql(
    reg,
    tablas
      .map(
        (t) =>
          `SELECT '${t}' AS tabla, count(*) AS filas FROM expedientes_legacy.${t} WHERE idexpediente = 143`,
      )
      .join(" UNION ALL "),
  );
  expect(conteos.filas.every((f) => f[1] === "0")).toBe(true);

  const ultimoDespues = psql(
    reg,
    "SELECT idexpediente, fechacambio FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900003;",
  );
  expect(ultimoDespues.filas).toEqual(ultimoAntes.filas);

  reg.nota("Paso 4: pruebas automáticas de eliminar y puerto de dependencias externas");
  expect.soft(vitest(reg, "tests/eliminar.test.ts")).toMatch(/passed/);
});

test(titulo("BD06"), async ({ page }) => {
  const reg = new Registro("BD06");

  reg.nota("Paso 1: filas auto-sembradas en TbConfMostrarEstado");
  const filas = psql(
    reg,
    "SELECT lower(usuariored) AS u, mostrarestado FROM expedientes_legacy.tbconfmostrarestado ORDER BY id;",
  );
  const usuarios = filas.filas.map((f) => f[0]);
  expect(usuarios).toContain("tramitadora01");
  expect(usuarios).toContain("consulta01");

  reg.nota("Paso 2: búsqueda de usuariored sin distinguir mayúsculas (ADMINISTRADORA01 = No)");
  psql(
    reg,
    "DELETE FROM expedientes_legacy.tbconfmostrarestado WHERE lower(usuariored) = 'administradora01'; INSERT INTO expedientes_legacy.tbconfmostrarestado (usuariored, mostrarestado) VALUES ('ADMINISTRADORA01', 'No');",
  );
  await iniciarSesion(page, "admin");
  const resp = await page.request.get("/api/preferencias/mostrar-estado");
  const cuerpo = await resp.text();
  reg.literal(
    `GET /api/preferencias/mostrar-estado (Administradora 01) -> ${resp.status()}`,
    cuerpo,
  );
  expect(resp.status()).toBe(200);
  expect(JSON.parse(cuerpo)).toEqual({ mostrarEstado: false, guardado: true });

  reg.nota("Paso 3: pruebas automáticas de mostrar-estado");
  expect.soft(vitest(reg, "tests/mostrar-estado.test.ts")).toMatch(/passed/);
});

test(titulo("BD07"), async ({ page }) => {
  const reg = new Registro("BD07");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  const cola =
    "SELECT idexpediente, ordinale2e, tipoorigen, estado, estadoimportacion, idusuarioorigen, to_char(fechadeteccion, 'YYYYMMDDHH24MISS') AS f, md5(jsongenerado) AS md5, hashdetectado FROM expedientes_legacy.tbe2ecola WHERE idexpediente = 10 ORDER BY idcola;";

  reg.nota("Paso 1: cola y carpeta de E2E antes de enlazar la familia de AM 10 ({10, 65, 87})");
  const antes = psql(reg, cola);
  const ficherosAntes = readdirSync(carpeta);
  reg.literal("ls <carpeta de entrada de E2E>", ficherosAntes.join("\n") || "(vacía)");

  reg.nota(
    "Paso 2: pulsar «Enlazar a E2E» sobre el basado 65 (de la familia de AM 10) en el buscador",
  );
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  await page.locator(`.bq-lc-ba tbody tr[data-id="65"]`).click();
  const boton = page.locator(".bq-lc-ba").getByRole("toolbar").getByRole("button", { name: /E2E/ });
  await expect(boton).toHaveText("Enlazar a E2E");
  await boton.click();
  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes vinculados a E2E");
  await foto(page, "BD07", "enlazado-con-entrega");

  reg.nota("Paso 3: una fila nueva en TbE2ECola con los valores del contrato");
  const despues = psql(reg, cola);
  expect(despues.filas).toHaveLength(antes.filas.length + 1);
  const fila = despues.filas[despues.filas.length - 1] ?? [];
  const [, ordinal, origen, estado, importacion, usuario, marca, md5, hash] = fila;
  expect([origen, estado, importacion, usuario]).toEqual([
    "Auto",
    "Enviado",
    "Pendiente",
    "900003",
  ]);
  expect(hash).toMatch(/^\d{10}$/);

  reg.nota("Paso 4: el fichero de la carpeta tiene el nombre y los bytes de JSONGenerado");
  const nombre = `10_${ordinal}_${marca}.json`;
  expect(readdirSync(carpeta).filter((f) => !ficherosAntes.includes(f))).toEqual([nombre]);
  const bytes = readFileSync(join(carpeta, nombre));
  reg.literal(
    `${nombre}: ${bytes.length} bytes, md5 ${createHash("md5").update(bytes).digest("hex")}`,
    bytes.subarray(0, 400).toString("utf8"),
  );
  expect(createHash("md5").update(bytes).digest("hex")).toBe(md5);
  expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
  expect(bytes.toString("utf8")).toMatch(new RegExp(`"IDExportacion": ${ordinal}[,\\r\\n]`));

  reg.nota("Paso 5: HashUltimaExportacion de la raíz = HashDetectado");
  expect(
    psql(
      reg,
      "SELECT hashultimaexportacion FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 10;",
    ).filas,
  ).toEqual([[hash]]);

  reg.nota("Paso 6: desvincular no toca la cola ni la carpeta");
  await boton.click();
  await expect(page.locator(".ct-ok")).toHaveText("3 expedientes desvinculados de E2E");
  expect(psql(reg, cola).filas).toEqual(despues.filas);
  expect(readdirSync(carpeta)).toContain(nombre);

  reg.nota("Paso 7: pruebas automáticas de la exportación");
  expect.soft(vitest(reg, "tests/e2e-exportacion.test.ts")).toMatch(/passed/);
});

test(titulo("BD08"), async ({ page }) => {
  const reg = new Registro("BD08");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  const apartada = `${carpeta}-apartada`;
  const estadoBd =
    "SELECT (SELECT count(*) FROM expedientes_legacy.tbe2ecola) AS cola, (SELECT count(*) FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente IN (10, 65, 87) AND fechabaja IS NULL) AS enlaces, (SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (10, 65, 87) AND ordinale2e IS NOT NULL) AS ordinales, (SELECT hashultimaexportacion FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 10) AS hash;";

  reg.nota("Paso 1: estado de la cola, los enlaces y los ordinales de la familia de AM 10");
  const antes = psql(reg, estadoBd);
  const ficherosAntes = readdirSync(carpeta);
  expect(antes.filas[0]?.[1]).toBe("0");

  reg.nota(
    "Paso 2: la carpeta de entrada de E2E deja de estar disponible y se pulsa «Enlazar a E2E»",
  );
  renameSync(carpeta, apartada);
  try {
    await iniciarSesion(page, "tramitadora");
    await abrirBusqueda(page);
    await page.locator(`.bq-lc-ba tbody tr[data-id="65"]`).click();
    const boton = page
      .locator(".bq-lc-ba")
      .getByRole("toolbar")
      .getByRole("button", { name: /E2E/ });
    await expect(boton).toHaveText("Enlazar a E2E");
    await boton.click();
    await expect(page.getByRole("alert")).toHaveText(
      "No se ha podido entregar el fichero a E2E. No se ha cambiado nada: vuelva a intentarlo y, si persiste, avise a soporte.",
    );
    await foto(page, "BD08", "entrega-fallida");
  } finally {
    renameSync(apartada, carpeta);
  }

  reg.nota(
    "Paso 3: no cambia nada: ni fila en la cola, ni enlaces, ni ordinales, ni hash; el botón sigue en «Enlazar»",
  );
  expect(psql(reg, estadoBd).filas).toEqual(antes.filas);
  expect(readdirSync(carpeta)).toEqual(ficherosAntes);
  await expect(
    page.locator(".bq-lc-ba").getByRole("toolbar").getByRole("button", { name: /E2E/ }),
  ).toHaveText("Enlazar a E2E");

  reg.nota(
    "Paso 4: el registro de la aplicación deja constancia del fallo, sin la ruta de la carpeta",
  );
  const lineas = lineasDeRegistro(reg, "No se pudo entregar el JSON");
  expect(lineas.length).toBeGreaterThan(0);
});

test(titulo("BD09"), async ({ page }) => {
  const reg = new Registro("BD09");
  const carpeta = process.env.UAT_CARPETA_E2E;
  if (!carpeta) throw new Error("Falta UAT_CARPETA_E2E");
  const cola =
    "SELECT idexpediente, ordinale2e, tipoorigen, estado, to_char(fechadeteccion, 'YYYYMMDDHH24MISS') AS f, md5(jsongenerado) AS md5 FROM expedientes_legacy.tbe2ecola WHERE idexpediente IN (1, 10) ORDER BY idcola;";
  const padre = (id: number) =>
    `SELECT idexpedientepadre FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id};`;

  async function cambiarABasado(idPadre: string) {
    await abrirBusqueda(page);
    await page.locator(`.bq-lc-ba tbody tr[data-id="65"]`).click();
    await page
      .locator(".bq-lc-ba")
      .getByRole("toolbar")
      .getByRole("button", { name: "Cambiar Tipo" })
      .click();
    const dialogo = page.getByRole("dialog");
    await dialogo.getByLabel("Tipo", { exact: true }).selectOption("basado");
    await dialogo.getByLabel("ID padre").fill(idPadre);
    await dialogo.getByRole("button", { name: "Registrar" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.locator(".ct-ok")).toHaveText("Tipo cambiado: ahora es un Contrato basado.");
  }

  reg.nota(
    "Paso 1: se enlaza la familia de AM 10 ({10, 65, 87}) y se toma la cola de las familias 1 y 10",
  );
  await iniciarSesion(page, "tramitadora");
  const alternar = await page.request.post("/api/expedientes/65/e2e", { data: {} });
  expect(alternar.status()).toBe(200);
  expect(psql(reg, padre(65)).filas).toEqual([["10"]]);
  const antes = psql(reg, cola);
  const ficherosAntes = readdirSync(carpeta);

  reg.nota("Paso 2: en el buscador, Cambiar Tipo del basado 65 a basado del AM 1");
  await cambiarABasado("1");
  await foto(page, "BD09", "cambiado-a-otro-am");
  expect(psql(reg, padre(65)).filas).toEqual([["1"]]);

  reg.nota(
    "Paso 3: una fila por familia: primero la nueva (raíz 1), después la que deja (raíz 10)",
  );
  const despues = psql(reg, cola);
  expect(despues.filas).toHaveLength(antes.filas.length + 2);
  const nuevas = despues.filas.slice(antes.filas.length);
  expect(nuevas.map((f) => [f[0], f[2], f[3]])).toEqual([
    ["1", "Auto", "Enviado"],
    ["10", "Auto", "Enviado"],
  ]);
  const nombres = nuevas.map((f) => `${f[0]}_${f[1]}_${f[4]}.json`);
  expect(
    readdirSync(carpeta)
      .filter((f) => !ficherosAntes.includes(f))
      .sort(),
  ).toEqual([...nombres].sort());
  for (const [i, nombre] of nombres.entries()) {
    const bytes = readFileSync(join(carpeta, nombre));
    reg.literal(`${nombre}: ${bytes.length} bytes`, bytes.subarray(0, 200).toString("utf8"));
    expect(createHash("md5").update(bytes).digest("hex")).toBe(nuevas[i]?.[5]);
  }
  const familia1 = readFileSync(join(carpeta, nombres[0] as string), "utf8");
  const familia10 = readFileSync(join(carpeta, nombres[1] as string), "utf8");
  expect(familia1).toMatch(/"idexpediente": 65[,\r\n]/i);
  expect(familia10).not.toMatch(/"idexpediente": 65[,\r\n]/i);

  reg.nota(
    "Paso 4: se devuelve el 65 a su padre (AM 10): solo avisa la familia 10, porque el AM 1 no está enlazado",
  );
  await cambiarABasado("10");
  expect(psql(reg, padre(65)).filas).toEqual([["10"]]);
  expect(psql(reg, cola).filas).toHaveLength(despues.filas.length + 1);
  const desvincular = await page.request.post("/api/expedientes/65/e2e", { data: {} });
  expect(desvincular.status()).toBe(200);

  reg.nota("Paso 5: pruebas automáticas");
  expect.soft(vitest(reg, "tests/e2e-aviso-escrituras.test.ts")).toMatch(/passed/);
});

test(titulo("BU31"), async ({ page }) => {
  const reg = new Registro("BU31");
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  // La tabla de No Conformidades deja de estar disponible mientras dura el caso y se restablece siempre.
  psql(
    reg,
    "ALTER TABLE noconformidades_legacy.tbnoconformidades RENAME TO tbnoconformidades_apartada",
  );
  try {
    await page.locator(".bq-lc-am").locator('tbody tr[data-id="140"]').click();
    await page
      .locator(".bq-lc-am")
      .getByRole("toolbar")
      .getByRole("button", { name: "Eliminar" })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí", exact: true }).click();
    await expect(page.locator(".bq-lc-am").getByRole("alert")).toHaveText(
      "No se ha podido comprobar si el expediente se usa en No Conformidades. No se ha eliminado nada; inténtelo más tarde o avise al administrador.",
    );
    await expect(page.locator(".bq-lc-am").locator('tbody tr[data-id="140"]')).toBeVisible();
    await foto(page, "BU31", "503-no-se-puede-comprobar");
  } finally {
    psql(
      reg,
      "ALTER TABLE noconformidades_legacy.tbnoconformidades_apartada RENAME TO tbnoconformidades",
    );
  }
  const n = psql(
    reg,
    "SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 140",
  );
  expect(n.filas[0]?.[0]).toBe("1");
});

test(titulo("BD10"), async () => {
  const reg = new Registro("BD10");
  const fks = psql(
    reg,
    "SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text IN ('agedys_legacy.tbfacturascliente','agedys_legacy.tbgtvcontratosexpedientes','agedys_legacy.tbproyectos','gestion_riesgos_legacy.tbproyectos','noconformidades_legacy.tbnoconformidades','condor_legacy.tbsolicitudes','condor_legacy.tbpeticionessub')",
  );
  // Una clave ajena hacia tbexpedientes en cada una de las siete que Eliminar sigue comprobando (odd/tasks/fk-idexpediente.md S1,
  // réplica 0020; sin las de las tres copias viejas, que retira la 0021).
  expect(fks.filas[0]?.[0]).toBe("7");
  const dpd = psql(
    reg,
    "SELECT codproyectos FROM agedys_legacy.tbproyectos WHERE idexpediente = 140 ORDER BY id_proyectos",
  );
  expect(dpd.filas.map((f) => f[0])).toEqual(["DPD-UAT-0140-A", "DPD-UAT-0140-B"]);
  const salida = vitest(
    reg,
    "tests/eliminar-dependencias.test.ts",
    "tests/esquema-legacy-0016.test.ts",
    "tests/esquema-legacy-0020.test.ts",
    "tests/esquema-legacy-0021.test.ts",
    "tests/eliminar-copias-viejas.test.ts",
    "tests/eliminar-fk.test.ts",
    "tests/eliminar.test.ts",
  );
  expect(salida).toMatch(/\d+ passed/);
  expect(salida).not.toMatch(/failed/);
});

test(titulo("BD11"), async () => {
  const reg = new Registro("BD11");
  const fks = psql(
    reg,
    "SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text IN ('expedientes_legacy.tbe2ecola','expedientes_legacy.tbe2eenlaces')",
  );
  expect(fks.filas[0]?.[0]).toBe("0");
  const salida = vitest(reg, "tests/eliminar-dependencias.test.ts", "-t", "bloquea solo lo vivo");
  expect(salida).toMatch(/15 passed/);
  expect(salida).not.toMatch(/failed/);
});

test(titulo("BD12"), async ({ page }) => {
  const reg = new Registro("BD12");
  const ultimoCambioDeAdministradora =
    "SELECT count(*) FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = 900017;";

  reg.nota("Paso 1: el técnico recibe el pie vacío (el legacy lo oculta a quien no administra)");
  await iniciarSesion(page, "tecnico");
  const tecnico = await page.request.get("/api/busqueda/ultimo-cambio");
  const cuerpoTecnico = await tecnico.text();
  reg.literal(`GET /api/busqueda/ultimo-cambio (técnico) -> ${tecnico.status()}`, cuerpoTecnico);
  expect(tecnico.status()).toBe(200);
  expect(JSON.parse(cuerpoTecnico)).toEqual({ texto: null });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();

  reg.nota("Paso 2: la administradora, sin cambios registrados, recibe «Aún sin registrar»");
  const antes = psql(reg, ultimoCambioDeAdministradora);
  expect(antes.filas).toEqual([["0"]]);
  await iniciarSesion(page, "admin");
  const admin = await page.request.get("/api/busqueda/ultimo-cambio");
  const cuerpoAdmin = await admin.text();
  reg.literal(`GET /api/busqueda/ultimo-cambio (administradora) -> ${admin.status()}`, cuerpoAdmin);
  expect(admin.status()).toBe(200);
  expect(JSON.parse(cuerpoAdmin)).toEqual({ texto: "Aún sin registrar" });

  reg.nota("Paso 3: leer no escribe nada en TbUltimoCambio");
  expect(psql(reg, ultimoCambioDeAdministradora).filas).toEqual([["0"]]);

  reg.nota("Paso 4: pruebas automáticas del pie");
  expect.soft(vitest(reg, "tests/busqueda-ultimo-cambio.test.ts")).toMatch(/passed/);
});
