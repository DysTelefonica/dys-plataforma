import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { cacheDe, psql, Registro, retirarCache, sembrarCacheDesfasada, vitest } from "./desarrollo";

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
  }

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();

  reg.nota("Paso 2: Administradora en «Ver como» bloqueada con 403 en escrituras y Mostrar estado");
  await iniciarSesion(page, "admin");
  await page.getByRole("link", { name: "Personas" }).click();
  await page.getByRole("button", { name: "Ver como Carla" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Motivo").fill("Prueba UAT BD01 solo lectura");
  await dialogo.getByRole("button", { name: "Empezar a ver como Carla" }).click();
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
    "Paso 1: fila desfasada de la caché, máximo de OrdinalE2E y TbUltimoCambio antes de enlazar",
  );
  const desfasada = sembrarCacheDesfasada(reg, 8);
  const maximo = Number(
    psql(reg, "SELECT max(ordinale2e) FROM expedientes_legacy.tbexpedientes;").filas[0]?.[0],
  );
  expect(maximo).toBeGreaterThan(0);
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
  // La familia se recorre en anchura desde la raíz; el ordinal es MAX + posición (1, 2, 3).
  expect(enlaces.filas.map((f) => [f[0], f[1]])).toEqual([
    ["8", String(maximo + 1)],
    ["101", String(maximo + 2)],
    ["142", String(maximo + 3)],
  ]);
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
  expect(usuarios).toContain("persona.prueba06");
  expect(usuarios).toContain("persona.prueba16");

  reg.nota("Paso 2: búsqueda de usuariored sin distinguir mayúsculas (PERSONA.PRUEBA01 = No)");
  psql(
    reg,
    "DELETE FROM expedientes_legacy.tbconfmostrarestado WHERE lower(usuariored) = 'persona.prueba01'; INSERT INTO expedientes_legacy.tbconfmostrarestado (usuariored, mostrarestado) VALUES ('PERSONA.PRUEBA01', 'No');",
  );
  await iniciarSesion(page, "admin");
  const resp = await page.request.get("/api/preferencias/mostrar-estado");
  const cuerpo = await resp.text();
  reg.literal(`GET /api/preferencias/mostrar-estado (Marta) -> ${resp.status()}`, cuerpo);
  expect(resp.status()).toBe(200);
  expect(JSON.parse(cuerpo)).toEqual({ mostrarEstado: false, guardado: true });

  reg.nota("Paso 3: pruebas automáticas de mostrar-estado");
  expect.soft(vitest(reg, "tests/mostrar-estado.test.ts")).toMatch(/passed/);
});
