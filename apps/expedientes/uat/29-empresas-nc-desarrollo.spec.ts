import type { APIResponse, Browser, Page } from "@playwright/test";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, lineasDeRegistro, psql, Registro, vitest } from "./desarrollo";

/*
 * UAT de NC-1, casos de desarrollo (MD14 a MD21 de uat/datos/casos-empresas.json). `TbNoConformidades.JuridicaExp` se
 * lee con SQL en la base desechable: el `xmin` de cada fila cambia si y solo si la fila se ha escrito, así que prueba
 * también «no se escribe lo que no cambia». Datos de uat/datos/preparacion-empresas.sql (empresas 99700030-99700034,
 * expedientes 99730-99737, no conformidades 99741001-99741011 y la fila de riesgos 99742001); cada caso parte de
 * ese estado (`restablecer`).
 */
test.setTimeout(600_000);

const N = "noconformidades_legacy.tbnoconformidades";
const POR_EXPEDIENTE = (exp: number) => `/api/expedientes/${exp}/suministradores`;
const UNC30 = 99700030;
const UNC31 = 99700031;

/** Deja el fixture NC-1 como lo escribe la preparación: borra lo que cuelga de él y la vuelve a aplicar (idempotente). */
function restablecer(reg: Registro) {
  psql(reg, `DELETE FROM ${N} WHERE idnoconformidad BETWEEN 99741001 AND 99741011;`);
  psql(
    reg,
    "DELETE FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente BETWEEN 99730 AND 99737;",
  );
  psql(reg, "DELETE FROM gestion_riesgos_legacy.tbproyectos WHERE idproyecto = 99742001;");
  psql(
    reg,
    "UPDATE expedientes_legacy.tbsuministradores SET nombre = 'UAT NC renombrar', nemotecnico = 'UNC34' WHERE idsuministrador = 99700034;",
  );
  aplicarPreparacion("preparacion-empresas.sql");
  reg.nota("Fixture NC-1 restablecido con uat/datos/preparacion-empresas.sql");
}

type Fila = { exp: string; cadena: string | null; version: string };
/** Las once no conformidades del fixture: expediente, `juridicaexp` (null si es NULL) y versión de la fila (`xmin`). */
function estado(reg: Registro): Map<number, Fila> {
  const { filas } = psql(
    reg,
    `SELECT idnoconformidad AS nc, idexpediente AS exp, juridicaexp, (juridicaexp IS NULL) AS es_nulo, xmin::text AS version FROM ${N} WHERE idnoconformidad BETWEEN 99741001 AND 99741011 ORDER BY 1;`,
  );
  return new Map(
    filas.map(([nc, exp, cadena, nulo, version]) => [
      Number(nc),
      { exp: exp ?? "", cadena: nulo === "t" ? null : (cadena ?? ""), version: version ?? "" },
    ]),
  );
}
const cadenas = (e: Map<number, Fila>, ...ids: number[]) => ids.map((i) => e.get(i)?.cadena);
/** Las filas indicadas conservan valor y versión (no se han escrito). */
function intactas(antes: Map<number, Fila>, despues: Map<number, Fila>, ...ids: number[]) {
  for (const id of ids) expect(despues.get(id), `NC ${id}`).toEqual(antes.get(id));
}

async function llamar(reg: Registro, respuesta: Promise<APIResponse>, que: string) {
  const res = await respuesta;
  const cuerpo = await res.text();
  reg.literal(
    `${que} -> ${res.status()}`,
    cuerpo.length > 600 ? `${cuerpo.slice(0, 600)}…` : cuerpo || "(sin cuerpo)",
  );
  return { estado: res.status(), json: () => JSON.parse(cuerpo || "null") };
}

async function pagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: process.env.UAT_BASE_URL });
  return await contexto.newPage();
}

test(titulo("MD14"), async ({ page }) => {
  const reg = new Registro("MD14");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const inicial = estado(reg);
  expect(cadenas(inicial, 99741001, 99741002)).toEqual([null, "ANTIGUA"]);

  const alfa = await llamar(
    reg,
    page.request.post(POR_EXPEDIENTE(99730), { data: { idsuministrador: UNC30, idpadre: null } }),
    "POST empresa UNC30 en 99730",
  );
  expect(alfa.estado).toBe(201);
  const uno = estado(reg);
  expect(cadenas(uno, 99741001, 99741002)).toEqual(["UNC30", "UNC30"]);

  const beta = await llamar(
    reg,
    page.request.post(POR_EXPEDIENTE(99730), { data: { idsuministrador: UNC31, idpadre: null } }),
    "POST empresa UNC31 en 99730",
  );
  expect(beta.estado).toBe(201);
  const dos = estado(reg);
  expect(cadenas(dos, 99741001, 99741002)).toEqual(["UNC30|UNC31", "UNC30|UNC31"]);

  const sube = await llamar(
    reg,
    page.request.patch(`${POR_EXPEDIENTE(99737)}/99719010`, { data: { idpadre: null } }),
    "PATCH sube UNC31 a la raíz de 99737",
  );
  expect(sube.estado).toBe(200);
  const subida = estado(reg);
  expect(cadenas(subida, 99741010)).toEqual(["UNC30|UNC31"]);
  const baja = await llamar(
    reg,
    page.request.patch(`${POR_EXPEDIENTE(99737)}/99719010`, { data: { idpadre: 99719009 } }),
    "PATCH baja UNC31 bajo UNC30 en 99737",
  );
  expect(baja.estado).toBe(200);
  const bajada = estado(reg);
  expect(cadenas(bajada, 99741010)).toEqual(["UNC30"]);

  // Ni el expediente de control, ni la NC sin idexpediente, ni los demás cambian de valor ni de versión.
  intactas(
    inicial,
    bajada,
    99741003,
    99741004,
    99741005,
    99741006,
    99741007,
    99741008,
    99741009,
    99741011,
  );
  expect(cadenas(bajada, 99741007, 99741011)).toEqual(["UAT-NC-CONTROL", "SIN-IDEXPEDIENTE"]);
});

test(titulo("MD15"), async ({ page }) => {
  const reg = new Registro("MD15");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const inicial = estado(reg);
  expect(cadenas(inicial, 99741003, 99741004)).toEqual(["UNC30|UNC31", "UNC30|UNC31"]);

  const unaMenos = await llamar(
    reg,
    page.request.delete(`${POR_EXPEDIENTE(99731)}/99719002`),
    "DELETE UNC31 de 99731",
  );
  expect(unaMenos.estado).toBe(200);
  expect(cadenas(estado(reg), 99741003, 99741004)).toEqual(["UNC30", "UNC30"]);

  const ninguna = await llamar(
    reg,
    page.request.delete(`${POR_EXPEDIENTE(99731)}/99719001`),
    "DELETE UNC30 de 99731",
  );
  expect(ninguna.estado).toBe(200);
  const vacio = estado(reg);
  expect(cadenas(vacio, 99741003, 99741004)).toEqual([null, null]);

  const noExiste = await llamar(
    reg,
    page.request.delete(`${POR_EXPEDIENTE(99731)}/99799999`),
    "DELETE relación que no existe en 99731",
  );
  expect(noExiste.estado).toBe(404);
  expect(noExiste.json().error).toBe("La empresa no está en este expediente.");
  const dependencias = await llamar(
    reg,
    page.request.delete(`${POR_EXPEDIENTE(99737)}/99719009`),
    "DELETE UNC30 de 99737 (tiene una subcontratista)",
  );
  expect(dependencias.estado).toBe(409);
  expect(dependencias.json().error).toBe("Tiene dependencias.");
  const final = estado(reg);
  intactas(vacio, final, ...[...vacio.keys()]);
  expect(cadenas(final, 99741010)).toEqual(["UNC30"]);
});

test(titulo("MD16"), async ({ page }) => {
  const reg = new Registro("MD16");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const inicial = estado(reg);
  expect(cadenas(inicial, 99741005, 99741006)).toEqual(["DESACTUALIZADA", null]);

  const primera = await llamar(
    reg,
    page.request.post("/api/expedientes/99732/actualizar-informe"),
    "POST actualizar-informe de 99732 (1.ª vez)",
  );
  expect(primera.estado).toBe(200);
  expect(primera.json()).toEqual({ actualizadas: 2 });
  const uno = estado(reg);
  expect(cadenas(uno, 99741005, 99741006)).toEqual(["UNC32", "UNC32"]);

  const segunda = await llamar(
    reg,
    page.request.post("/api/expedientes/99732/actualizar-informe"),
    "POST actualizar-informe de 99732 (2.ª vez)",
  );
  expect(segunda.estado).toBe(200);
  expect(segunda.json()).toEqual({ actualizadas: 0 });
  const dos = estado(reg);
  expect(dos.get(99741005)).toEqual(uno.get(99741005));
  expect(dos.get(99741006)).toEqual(uno.get(99741006));

  const sinNc = await llamar(
    reg,
    page.request.post("/api/expedientes/99734/actualizar-informe"),
    "POST actualizar-informe de 99734 (sin no conformidades)",
  );
  expect(sinNc.estado).toBe(200);
  expect(sinNc.json()).toEqual({ actualizadas: 0 });
  const noExiste = await llamar(
    reg,
    page.request.post("/api/expedientes/99799999/actualizar-informe"),
    "POST actualizar-informe de un expediente que no existe",
  );
  expect(noExiste.estado).toBe(404);
  expect(noExiste.json().error).toBe("Expediente no encontrado.");
  const malo = await llamar(
    reg,
    page.request.post("/api/expedientes/abc/actualizar-informe"),
    "POST actualizar-informe de «abc»",
  );
  expect(malo.estado).toBe(400);
  expect(malo.json().error).toBe("El identificador del expediente no es válido.");
  const final = estado(reg);
  intactas(
    inicial,
    final,
    99741001,
    99741002,
    99741003,
    99741004,
    99741007,
    99741008,
    99741009,
    99741010,
    99741011,
  );
});

test(titulo("MD17"), async () => {
  const reg = new Registro("MD17");
  const resumen = vitest(reg, "tests/juridica-nc.test.ts", "-t", "reglas de la cadena");
  expect(resumen).toMatch(/\b8 passed\b/);
  expect(resumen).not.toMatch(/failed/);
});

test(titulo("MD18"), async ({ page }) => {
  const reg = new Registro("MD18");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const inicial = estado(reg);
  const ORIGINAL = {
    nombre: "UAT NC renombrar",
    cif: "UATC-0034",
    nemotecnico: "UNC34",
    tramitadoraHps: "No",
  };
  const poner = (cuerpo: object, que: string) =>
    llamar(reg, page.request.put("/api/entidades/empresas/99700034", { data: cuerpo }), que);

  const renombra = await poner({ ...ORIGINAL, nemotecnico: "UNC34X" }, "PUT nemotécnico UNC34X");
  expect(renombra.estado).toBe(200);
  const uno = estado(reg);
  expect(cadenas(uno, 99741008)).toEqual(["UNC34X"]);
  // En 99736 es subcontratista: su cadena («UNC30») no cambia y la fila no se escribe.
  intactas(inicial, uno, 99741007, 99741009, 99741010, 99741011);

  const soloNombre = await poner(
    { ...ORIGINAL, nombre: "UAT NC renombrada", nemotecnico: "UNC34X" },
    "PUT solo el nombre",
  );
  expect(soloNombre.estado).toBe(200);
  intactas(uno, estado(reg), ...[...uno.keys()]);

  const devuelve = await poner(ORIGINAL, "PUT de vuelta al original");
  expect(devuelve.estado).toBe(200);
  const final = estado(reg);
  expect(cadenas(final, 99741008)).toEqual(["UNC34"]);
  intactas(inicial, final, 99741007, 99741009, 99741010, 99741011);
});

test(titulo("MD19"), async ({ page, browser }) => {
  const reg = new Registro("MD19");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const tecnico = await pagina(browser);
  await iniciarSesion(tecnico, "tecnico");
  const anonimo = await pagina(browser);
  const admin = await pagina(browser);
  await iniciarSesion(admin, "admin");
  const sujeto = psql(
    reg,
    "SELECT id FROM expedientes.usuarios WHERE email = 'tramitadora01@ejemplo.invalid';",
  ).filas[0]?.[0];
  const ver = await llamar(
    reg,
    admin.request.post("/api/suplantacion", {
      data: { sujetoId: Number(sujeto), motivo: "Prueba UAT de NC-1", minutos: 30 },
    }),
    "POST /api/suplantacion (Ver como Tramitadora)",
  );
  expect(ver.estado).toBe(201);
  const actuar = await pagina(browser);
  await iniciarSesion(actuar, "admin");
  for (const [p, motivo] of [[actuar, "Prueba UAT de NC-1 (actuar)"]] as const) {
    expect(
      (
        await llamar(
          reg,
          p.request.post("/api/suplantacion", {
            data: { sujetoId: Number(sujeto), motivo, minutos: 30 },
          }),
          "POST /api/suplantacion (Ver como Tramitadora, segunda sesión)",
        )
      ).estado,
    ).toBe(201);
    expect(
      (
        await llamar(
          reg,
          p.request.post("/api/suplantacion/actuar", {
            data: { motivo: "Prueba UAT de NC-1 sin confirmar" },
          }),
          "POST /api/suplantacion/actuar",
        )
      ).estado,
    ).toBe(200);
  }

  const huella = () => {
    const ncs = estado(reg);
    const vinculos = psql(
      reg,
      "SELECT md5(string_agg(x::text, '|' ORDER BY idexpedientesuministrador)) AS vinculos FROM expedientes_legacy.tbexpedientessuministradores x WHERE idexpediente BETWEEN 99730 AND 99737;",
    ).filas[0]?.[0];
    return { ncs: [...ncs.entries()], vinculos };
  };
  const antes = huella();
  const identidades: [string, Page, number, string][] = [
    [
      "técnico",
      tecnico,
      403,
      "Solo las personas tramitadoras pueden modificar las empresas del expediente.",
    ],
    ["sin sesión", anonimo, 401, "Sesión no iniciada."],
    ["«Ver como»", admin, 403, "Solo lectura: estás viendo como otra persona"],
    [
      "«Actuar como» sin confirmar",
      actuar,
      428,
      "Confirma la acción: falta la cabecera X-Confirmar-Actuar.",
    ],
  ];
  for (const [quien, p, esperado, mensaje] of identidades) {
    const r = p.request;
    for (const [metodo, peticion] of [
      [
        "POST",
        () => r.post(POR_EXPEDIENTE(99730), { data: { idsuministrador: UNC30, idpadre: null } }),
      ],
      ["PATCH", () => r.patch(`${POR_EXPEDIENTE(99737)}/99719010`, { data: { idpadre: null } })],
      ["DELETE", () => r.delete(`${POR_EXPEDIENTE(99731)}/99719001`)],
      ["POST actualizar-informe", () => r.post("/api/expedientes/99732/actualizar-informe")],
    ] as const) {
      const res = await llamar(reg, peticion(), `${metodo} (${quien})`);
      expect(res.estado, `${metodo} ${quien}`).toBe(esperado);
      expect(res.json().error, `${metodo} ${quien}`).toBe(mensaje);
    }
  }
  expect(huella()).toEqual(antes);
});

test(titulo("MD20"), async ({ page }) => {
  const reg = new Registro("MD20");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const vinculos = () =>
    psql(
      reg,
      "SELECT count(*) AS vinculos_99730, (SELECT contratistaprincipal FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 99730) AS cabecera, (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS ultimos_cambios FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = 99730;",
    ).filas[0];
  const inicial = estado(reg);
  const antes = vinculos();
  psql(
    reg,
    "CREATE FUNCTION public.uat_nc1_fallo() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo provocado por la UAT'; END $$; CREATE TRIGGER uat_nc1_fallo BEFORE UPDATE ON noconformidades_legacy.tbnoconformidades FOR EACH ROW EXECUTE FUNCTION public.uat_nc1_fallo();",
  );
  try {
    const res = await llamar(
      reg,
      page.request.post(POR_EXPEDIENTE(99730), { data: { idsuministrador: UNC30, idpadre: null } }),
      "POST empresa UNC30 en 99730 con el UPDATE de las no conformidades roto",
    );
    expect(res.estado).toBe(500);
  } finally {
    psql(
      reg,
      "DROP TRIGGER uat_nc1_fallo ON noconformidades_legacy.tbnoconformidades; DROP FUNCTION public.uat_nc1_fallo();",
    );
  }
  expect(vinculos()).toEqual(antes);
  expect(antes?.[0]).toBe("0");
  intactas(inicial, estado(reg), ...[...inicial.keys()]);

  const atomicidad = vitest(reg, "tests/juridica-nc.test.ts", "-t", "atomicidad");
  expect(atomicidad).toMatch(/\b6 passed\b/);
  expect(atomicidad).not.toMatch(/failed/);
  const rol = vitest(reg, "tests/juridica-nc.test.ts", "-t", "el rol de la web");
  expect(rol).toMatch(/\b2 passed\b/);
  expect(rol).not.toMatch(/failed/);
});

test(titulo("MD21"), async ({ page }) => {
  const reg = new Registro("MD21");
  await iniciarSesion(page, "tramitadora");
  restablecer(reg);
  const huellas = () => ({
    ncSinJuridicaexp: psql(
      reg,
      `SELECT md5(string_agg((to_jsonb(n) - 'juridicaexp')::text, '|' ORDER BY idnoconformidad)) AS nc_sin_juridicaexp FROM ${N} n;`,
    ).filas[0]?.[0],
    riesgos: psql(
      reg,
      "SELECT md5(string_agg(p::text, '|' ORDER BY idproyecto)) AS riesgos, count(*) AS filas, max(cadenanombreautorizados) AS cadenanombreautorizados FROM gestion_riesgos_legacy.tbproyectos p;",
    ).filas[0],
  });
  const antes = huellas();
  expect(antes.riesgos?.[2]).toBe("UAT GR intacta");

  const primera = await llamar(
    reg,
    page.request.post(POR_EXPEDIENTE(99730), { data: { idsuministrador: UNC30, idpadre: null } }),
    "POST UNC30 en 99730",
  );
  expect(primera.estado).toBe(201);
  expect(
    (
      await llamar(
        reg,
        page.request.delete(`${POR_EXPEDIENTE(99731)}/99719002`),
        "DELETE UNC31 de 99731",
      )
    ).estado,
  ).toBe(200);
  expect(
    (
      await llamar(
        reg,
        page.request.post("/api/expedientes/99732/actualizar-informe"),
        "POST actualizar-informe de 99732",
      )
    ).estado,
  ).toBe(200);
  const cuerpo = { nombre: "UAT NC renombrar", cif: "UATC-0034", tramitadoraHps: "No" };
  expect(
    (
      await llamar(
        reg,
        page.request.put("/api/entidades/empresas/99700034", {
          data: { ...cuerpo, nemotecnico: "UNC34X" },
        }),
        "PUT nemotécnico UNC34X",
      )
    ).estado,
  ).toBe(200);
  expect(
    (
      await llamar(
        reg,
        page.request.put("/api/entidades/empresas/99700034", {
          data: { ...cuerpo, nemotecnico: "UNC34" },
        }),
        "PUT nemotécnico UNC34",
      )
    ).estado,
  ).toBe(200);

  const despues = huellas();
  expect(despues).toEqual(antes);
  const cadenasDespues = estado(reg);
  expect(cadenas(cadenasDespues, 99741001, 99741003, 99741005)).toEqual([
    "UNC30",
    "UNC30",
    "UNC32",
  ]);

  // El registro se escribe al vuelo: se da un margen a que llegue al fichero.
  await page.waitForTimeout(500);
  const lineas = lineasDeRegistro(reg, "expediente.juridicaexp.update");
  expect(lineas.length).toBeGreaterThanOrEqual(5);
  for (const l of lineas) {
    const texto = JSON.stringify(l);
    expect(texto).toContain('"success"');
    expect(texto).toMatch(/"filas":\d+/);
    expect(texto).not.toMatch(/UNC3[0-4]/);
  }
  expect(lineas.some((l) => JSON.stringify(l).includes('"id":"99730"'))).toBe(true);
  expect(lineas.some((l) => JSON.stringify(l).includes("empresas:99700034"))).toBe(true);
});
