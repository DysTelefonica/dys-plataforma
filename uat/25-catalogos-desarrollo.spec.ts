import { execFileSync } from "node:child_process";
import type { APIResponse, Browser, Page } from "@playwright/test";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import {
  aplicarPreparacion,
  cacheDe,
  lineasDeRegistro,
  psql,
  Registro,
  retirarCache,
  sembrarCacheDesfasada,
  vitest,
} from "./desarrollo";

/*
 * UAT de la edición de catálogos: casos de desarrollo (GD*). Datos de docs/uat/preparacion-catalogos.sql
 * (ids 99N001-99N006 y expedientes 99601-99603). Cada caso crea sus propias filas por la API; los que usan las
 * filas del fixture solo las leen o deshacen lo que hacen.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-catalogos.sql"));

type Cat = {
  clave: string;
  tabla: string;
  id: string;
  nombre: string;
  etiqueta: string;
  base: number;
  enUso: string;
};
const LISTA = "\nUAT-CT-01\nUAT-CT-02";
const CATS: Cat[] = [
  {
    clave: "ejercitos",
    tabla: "tbejercitos",
    id: "idejercito",
    nombre: "ejercito",
    etiqueta: "Ejercito",
    base: 991000,
    enUso: `Ese Ejercito forma parte de estos expedientes ${LISTA}`,
  },
  {
    clave: "cpv",
    tabla: "tbcpv",
    id: "idcpv",
    nombre: "cpv",
    etiqueta: "CPV",
    base: 992000,
    enUso: `Ese CPV forma parte de estos expedientes ${LISTA}`,
  },
  {
    clave: "grados",
    tabla: "tbgradosclasificacion",
    id: "idgradoclasificacion",
    nombre: "gradoclasificacion",
    etiqueta: "GradoClasificacion",
    base: 993000,
    enUso: "Al menos un expediente usa este grado de clasificación",
  },
  {
    clave: "organos",
    tabla: "tborganoscontratacion",
    id: "idorganocontratacion",
    nombre: "organocontratacion",
    etiqueta: "OrganoContratacion",
    base: 994000,
    enUso: "Al menos un expediente usa este OrganoContratacion",
  },
  {
    clave: "oficinas",
    tabla: "tboficinasprograma",
    id: "idoficinaprograma",
    nombre: "oficinaprograma",
    etiqueta: "OficinaPrograma",
    base: 995000,
    enUso: "Al menos un expediente usa este OficinaPrograma",
  },
];
const NA = "Es una opción Estructural que otras herramientas necesitan.No se puede borrar";

const T = (t: string) => `expedientes_legacy.${t}`;

/** Una petición a la API con su respuesta registrada: método, ruta, estado y cuerpo. */
async function llamar(reg: Registro, respuesta: Promise<APIResponse>, que: string) {
  const res = await respuesta;
  const cuerpo = await res.text();
  reg.literal(`${que} -> ${res.status()}`, cuerpo || "(sin cuerpo)");
  return { estado: res.status(), cuerpo, json: () => JSON.parse(cuerpo || "null") };
}

/** Huella (md5) del contenido de los cinco catálogos y de lo que podrían tocar. */
function huella(reg: Registro): string {
  const tablas = [
    ...CATS.map((c) => c.tabla),
    "tbexpedientes",
    "tbexpedientescpvs",
    "tbexpedientesconentidades",
  ];
  const partes = tablas.map(
    (t) => `(SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM ${T(t)} x)`,
  );
  return (
    psql(reg, `SELECT md5(concat_ws('/', ${partes.join(", ")})) AS huella;`).filas[0]?.[0] ?? ""
  );
}

/** Una página nueva, con su propia sesión (o sin ella) y la dirección de la aplicación del UAT. */
async function pagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: process.env.UAT_BASE_URL });
  return await contexto.newPage();
}

async function sesion(browser: Browser, cuenta: "tecnico" | "tramitadora"): Promise<Page> {
  const page = await pagina(browser);
  await iniciarSesion(page, cuenta);
  return page;
}

test(titulo("GD01"), async ({ page }) => {
  const reg = new Registro("GD01");
  await iniciarSesion(page, "tramitadora");
  for (const c of CATS) {
    reg.nota(`${c.clave}: alta con espacios y sin descripción`);
    const a = await llamar(
      reg,
      page.request.post(`/api/entidades/${c.clave}`, {
        data: { nombre: " UAT GD01 ", descripcion: "   " },
      }),
      `POST /api/entidades/${c.clave}`,
    );
    expect(a.estado).toBe(201);
    expect(a.json()).toMatchObject({ nombre: "UAT GD01", descripcion: null });
    const id1: number = a.json().id;
    const fila = psql(
      reg,
      `SELECT ${c.id}, ${c.nombre}, length(${c.nombre}) AS longitud, descripcion IS NULL AS descripcion_nula FROM ${T(c.tabla)} WHERE ${c.id} = ${id1};`,
    ).filas;
    expect(fila).toEqual([[String(id1), "UAT GD01", "8", "t"]]);
    const b = await llamar(
      reg,
      page.request.post(`/api/entidades/${c.clave}`, { data: { nombre: "UAT GD01 bis" } }),
      `POST /api/entidades/${c.clave} (segunda alta)`,
    );
    expect(b.estado).toBe(201);
    expect(b.json().id).toBeGreaterThan(id1);
    for (const [descripcion, esperada] of [
      ["Con texto", "Con texto"],
      ["", null],
    ] as const) {
      const e = await llamar(
        reg,
        page.request.put(`/api/entidades/${c.clave}/${id1}`, {
          data: { nombre: "UAT GD01", descripcion },
        }),
        `PUT /api/entidades/${c.clave}/${id1} (descripción «${descripcion}»)`,
      );
      expect(e.estado).toBe(200);
      const guardada = psql(
        reg,
        `SELECT descripcion IS NULL AS nula, coalesce(descripcion, '') AS descripcion FROM ${T(c.tabla)} WHERE ${c.id} = ${id1};`,
      ).filas;
      expect(guardada).toEqual([esperada === null ? ["t", ""] : ["f", esperada]]);
    }
  }
});

test(titulo("GD02"), async ({ page, browser }) => {
  const reg = new Registro("GD02");
  await iniciarSesion(page, "tramitadora");
  const tecnico = await sesion(browser, "tecnico");
  const anonimo = await pagina(browser);
  const antes = huella(reg);
  reg.nota(`Huella antes: ${antes}`);
  for (const c of CATS) {
    const url = `/api/entidades/${c.clave}`;
    const duplicado = `Ese nombre de ${c.etiqueta} ya está registrado`;
    const falta = `Falta el campo ${c.etiqueta}`;
    const casos: [string, () => Promise<APIResponse>, number, string][] = [
      [
        `POST ${url} {nombre: ""}`,
        () => page.request.post(url, { data: { nombre: "" } }),
        409,
        falta,
      ],
      [
        `POST ${url} {nombre: "   "}`,
        () => page.request.post(url, { data: { nombre: "   " } }),
        409,
        falta,
      ],
      [
        `POST ${url} «UAT cat otro»`,
        () => page.request.post(url, { data: { nombre: "UAT cat otro" } }),
        409,
        duplicado,
      ],
      [
        `POST ${url} «UAT CAT OTRO»`,
        () => page.request.post(url, { data: { nombre: "UAT CAT OTRO" } }),
        409,
        duplicado,
      ],
      [
        `PUT ${url}/${c.base + 1} «uat cat otro»`,
        () => page.request.put(`${url}/${c.base + 1}`, { data: { nombre: "uat cat otro" } }),
        409,
        duplicado,
      ],
      [
        `PUT ${url}/${c.base + 6} sin cambios`,
        () =>
          page.request.put(`${url}/${c.base + 6}`, {
            data: { nombre: "UAT cat sin cambios", descripcion: "Sin tocar" },
          }),
        409,
        "No hay cambios que guardar",
      ],
      [
        `DELETE ${url}/${c.base + 5} («N/A»)`,
        () => page.request.delete(`${url}/${c.base + 5}`),
        409,
        NA,
      ],
      [
        `DELETE ${url}/${c.base + 4} (en uso)`,
        () => page.request.delete(`${url}/${c.base + 4}`),
        409,
        c.enUso,
      ],
      [
        `PUT ${url}/${c.base + 900} (no existe)`,
        () => page.request.put(`${url}/${c.base + 900}`, { data: { nombre: "UAT nada" } }),
        404,
        "No se ha encontrado ese registro.",
      ],
      [
        `DELETE ${url}/${c.base + 900} (no existe)`,
        () => page.request.delete(`${url}/${c.base + 900}`),
        404,
        "No se ha encontrado ese registro.",
      ],
      [
        `DELETE ${url}/abc`,
        () => page.request.delete(`${url}/abc`),
        400,
        "Parámetros no válidos: id.",
      ],
      [
        `POST ${url} {nombre: 7}`,
        () => page.request.post(url, { data: { nombre: 7 } }),
        400,
        "Parámetros no válidos: nombre.",
      ],
      [
        `POST ${url} (técnico)`,
        () => tecnico.request.post(url, { data: { nombre: "UAT técnico" } }),
        403,
        "Solo las personas tramitadoras pueden modificar las entidades.",
      ],
      [
        `PUT ${url}/${c.base + 1} (técnico)`,
        () => tecnico.request.put(`${url}/${c.base + 1}`, { data: { nombre: "UAT técnico" } }),
        403,
        "Solo las personas tramitadoras pueden modificar las entidades.",
      ],
      [
        `DELETE ${url}/${c.base + 2} (técnico)`,
        () => tecnico.request.delete(`${url}/${c.base + 2}`),
        403,
        "Solo las personas tramitadoras pueden modificar las entidades.",
      ],
      [
        `POST ${url} (sin sesión)`,
        () => anonimo.request.post(url, { data: { nombre: "UAT anónimo" } }),
        401,
        "Sesión no iniciada.",
      ],
    ];
    for (const [que, respuesta, estado, mensaje] of casos) {
      const r = await llamar(reg, respuesta(), que);
      expect(r.estado, que).toBe(estado);
      expect(r.json().error, que).toBe(mensaje);
    }
  }
  const despues = huella(reg);
  reg.nota(`Huella después: ${despues}`);
  expect(despues).toBe(antes);
});

test(titulo("GD03"), async ({ page }) => {
  const reg = new Registro("GD03");
  await iniciarSesion(page, "tramitadora");
  const leer = () => [
    psql(
      reg,
      "SELECT idexpediente, idgradoclasificacion, idorganocontratacion, idoficinaprograma, idejercito FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (99601, 99602, 99603) ORDER BY 1;",
    ).texto,
    psql(
      reg,
      "SELECT idcpvexpediente, idcpv, idexpediente FROM expedientes_legacy.tbexpedientescpvs WHERE idexpediente IN (99601, 99602) ORDER BY 1;",
    ).texto,
  ];
  const antes = leer();
  expect(antes[1]).toContain("992004¦99601");
  for (const c of CATS) {
    const r = await llamar(
      reg,
      page.request.delete(`/api/entidades/${c.clave}/${c.base + 4}`),
      `DELETE /api/entidades/${c.clave}/${c.base + 4}`,
    );
    expect(r.estado).toBe(409);
    expect(r.json().error).toBe(c.enUso);
    const sigue = psql(reg, `SELECT count(*) FROM ${T(c.tabla)} WHERE ${c.id} = ${c.base + 4};`)
      .filas[0]?.[0];
    expect(sigue).toBe("1");
  }
  expect(leer()).toEqual(antes);
});

test(titulo("GD04"), async ({ page }) => {
  const reg = new Registro("GD04");
  await iniciarSesion(page, "tramitadora");
  const [x, y] = await Promise.all([
    llamar(
      reg,
      page.request.post("/api/entidades/ejercitos", { data: { nombre: "UAT GD04 carrera" } }),
      "POST /api/entidades/ejercitos «UAT GD04 carrera»",
    ),
    llamar(
      reg,
      page.request.post("/api/entidades/ejercitos", { data: { nombre: "uat gd04 CARRERA" } }),
      "POST /api/entidades/ejercitos «uat gd04 CARRERA»",
    ),
  ]);
  expect([x.estado, y.estado].sort()).toEqual([201, 409]);
  const perdedora = x.estado === 409 ? x : y;
  expect(perdedora.json().error).toBe("Ese nombre de Ejercito ya está registrado");
  const filas = psql(
    reg,
    "SELECT count(*) FROM expedientes_legacy.tbejercitos WHERE lower(ejercito) = 'uat gd04 carrera';",
  ).filas;
  expect(filas).toEqual([["1"]]);
});

test(titulo("GD05"), async () => {
  const reg = new Registro("GD05");
  const resumen = vitest(
    reg,
    "tests/entidades-escritura.test.ts",
    "-t",
    "la comprobación va después de bloquear la fila",
  );
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^1 passed/);
});

test(titulo("GD06"), async ({ page }) => {
  const reg = new Registro("GD06");
  await iniciarSesion(page, "tramitadora");
  const desfasada = sembrarCacheDesfasada(reg, 99601);
  try {
    const cuenta = () =>
      [
        psql(reg, "SELECT count(*) FROM expedientes_legacy.tbe2ecola;").filas[0]?.[0],
        psql(reg, "SELECT count(*) FROM expedientes_legacy.tbultimocambio;").filas[0]?.[0],
        psql(
          reg,
          "SELECT idejercito, fechaultimocambio, idusuarioultimocambio FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 99601;",
        ).texto,
      ] as const;
    const antes = cuenta();
    const r = await llamar(
      reg,
      page.request.put("/api/entidades/ejercitos/991004", {
        data: { nombre: "UAT cat en uso renombrado", descripcion: "Usada por expedientes" },
      }),
      "PUT /api/entidades/ejercitos/991004",
    );
    expect(r.estado).toBe(200);
    expect(cacheDe(reg, 99601)).toEqual([desfasada]);
    expect(cuenta()).toEqual(antes);
    const deVuelta = await llamar(
      reg,
      page.request.put("/api/entidades/ejercitos/991004", {
        data: { nombre: "UAT cat en uso", descripcion: "Usada por expedientes" },
      }),
      "PUT /api/entidades/ejercitos/991004 (se deja como estaba)",
    );
    expect(deVuelta.estado).toBe(200);
  } finally {
    retirarCache(reg, 99601);
  }
});

test(titulo("GD07"), async ({ page }) => {
  const reg = new Registro("GD07");
  await iniciarSesion(page, "tramitadora");
  const a = await llamar(
    reg,
    page.request.post("/api/entidades/cpv", { data: { nombre: "UAT GD07", descripcion: "Texto" } }),
    "POST /api/entidades/cpv «UAT GD07»",
  );
  expect(a.estado).toBe(201);
  const id: number = a.json().id;
  expect(
    (
      await llamar(
        reg,
        page.request.put(`/api/entidades/cpv/${id}`, {
          data: { nombre: "UAT GD07", descripcion: "Otro texto" },
        }),
        `PUT /api/entidades/cpv/${id}`,
      )
    ).estado,
  ).toBe(200);
  const dup = await llamar(
    reg,
    page.request.post("/api/entidades/cpv", { data: { nombre: "UAT gd07" } }),
    "POST /api/entidades/cpv «UAT gd07» (duplicado)",
  );
  expect(dup.estado).toBe(409);
  expect(
    (
      await llamar(
        reg,
        page.request.delete(`/api/entidades/cpv/${id}`),
        `DELETE /api/entidades/cpv/${id}`,
      )
    ).estado,
  ).toBe(204);
  // El registro se escribe al vuelo: se da un margen a que llegue al fichero.
  await page.waitForTimeout(500);
  const lineas = lineasDeRegistro(reg, "entidad.");
  const de = (accion: string, outcome: string) =>
    lineas.filter(
      (l) => JSON.stringify(l).includes(`"${accion}"`) && JSON.stringify(l).includes(outcome),
    );
  expect(de("entidad.create", "success").length).toBeGreaterThanOrEqual(1);
  expect(de("entidad.update", "success").length).toBeGreaterThanOrEqual(1);
  expect(de("entidad.delete", "success").length).toBeGreaterThanOrEqual(1);
  expect(de("entidad.create", "failure").length).toBeGreaterThanOrEqual(1);
  const propias = lineas.filter((l) => JSON.stringify(l).includes(`cpv:${id}`));
  expect(propias.length).toBeGreaterThanOrEqual(3);
  for (const l of lineas) {
    expect(JSON.stringify(l)).not.toContain("UAT GD07");
    expect(JSON.stringify(l)).not.toContain("Otro texto");
  }
});

test(titulo("GD08"), async () => {
  const reg = new Registro("GD08");
  const contenedor = process.env.UAT_CONTENEDOR as string;
  const sentencia =
    "INSERT INTO expedientes_legacy.tbejercitos (ejercito) VALUES ('UAT CAT OTRO');";
  let salida = "";
  try {
    execFileSync(
      "docker",
      ["exec", contenedor, "psql", "-U", "postgres", "-d", "expedientes", "-c", sentencia],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    salida = "(sin error)";
  } catch (e) {
    salida = String((e as { stderr?: string }).stderr ?? e);
  }
  reg.literal(`psql -U postgres -d expedientes -c "${sentencia}"`, salida);
  expect(salida).toContain('violates unique constraint "tbejercitos_ejercito_ci"');
  const filas = psql(
    reg,
    "SELECT ejercito FROM expedientes_legacy.tbejercitos WHERE lower(ejercito) = 'uat cat otro';",
  ).filas;
  expect(filas).toEqual([["UAT cat otro"]]);
});

test(titulo("GD09"), async ({ page, browser }) => {
  const reg = new Registro("GD09");
  await iniciarSesion(page, "tramitadora");
  const tecnico = await sesion(browser, "tecnico");
  const anonimo = await pagina(browser);
  const lista = await llamar(
    reg,
    page.request.get("/api/entidades/ejercitos?q=uat%20cat"),
    "GET ejercitos?q=uat cat",
  );
  expect(lista.estado).toBe(200);
  const nombres: string[] = lista.json().filas.map((f: { nombre: string }) => f.nombre);
  expect(nombres).toEqual(
    [...nombres].sort((p, q) => p.localeCompare(q, "es", { sensitivity: "base" })),
  );
  expect(nombres).toContain("UAT cat otro");
  const t = await llamar(
    reg,
    tecnico.request.get("/api/entidades/ejercitos"),
    "GET ejercitos (técnico)",
  );
  expect(t.estado).toBe(403);
  expect(t.json().error).toBe("Solo las personas tramitadoras pueden consultar las entidades.");
  const s = await llamar(
    reg,
    anonimo.request.get("/api/entidades/ejercitos"),
    "GET ejercitos (sin sesión)",
  );
  expect(s.estado).toBe(401);
  expect(s.json().error).toBe("Sesión no iniciada.");
  const tablas = ["tbcomerciales", "tbsuministradores", "tblugaresejecucion", "tbpecal", "tbracs"];
  const cuenta = () =>
    psql(
      reg,
      `SELECT ${tablas
        .map(
          (x) =>
            `(SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) FROM ${T(x)} t)`,
        )
        .join(", ")};`,
    ).filas;
  const antes = cuenta();
  for (const clave of ["comerciales", "empresas", "lugares", "pecal", "racs"]) {
    const r = await llamar(
      reg,
      page.request.post(`/api/entidades/${clave}`, { data: { nombre: "UAT todavía no" } }),
      `POST /api/entidades/${clave}`,
    );
    expect(r.estado).toBe(404);
    expect(r.json().error).toBe("Este catálogo todavía no se puede modificar.");
  }
  expect(cuenta()).toEqual(antes);
});

test(titulo("GD10"), async () => {
  const reg = new Registro("GD10");
  const resumen = vitest(reg, "tests/entidades-escritura.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^141 passed/);
});
