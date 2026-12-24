import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
 * UAT de la edición de catálogos: casos de desarrollo (GD*). Datos de uat/datos/preparacion-catalogos.sql
 * (ids 99N001-99N008 y expedientes 99601-99604, 99611-99614, 99621-99628 y 99630-99635). Cada caso crea sus propias filas por la API; los
 * que usan las filas del fixture solo las leen o deshacen lo que hacen. Los avisos a E2E se ven en `tbe2ecola`,
 * porque la aplicación del UAT lleva `E2E_CARPETA_ENTRADA` (adaptador real).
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
  /** Cómo nombra el legacy el campo en «Ese nombre de … ya está registrado» si no es la etiqueta. */
  enDuplicado?: string;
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
  {
    clave: "comerciales",
    tabla: "tbcomerciales",
    id: "idcomercial",
    nombre: "comercial",
    etiqueta: "Comercial",
    enDuplicado: "comercial",
    base: 997000,
    enUso: `Ese comercial forma parte de estos expedientes ${LISTA}`,
  },
  {
    clave: "lugares",
    tabla: "tblugaresejecucion",
    id: "idlugarejecucion",
    nombre: "lugarejecucion",
    etiqueta: "LugarEjecucion",
    base: 998000,
    enUso: `Ese Lugar de Ejecución forma parte de estos expedientes ${LISTA}`,
  },
  {
    clave: "pecal",
    tabla: "tbpecal",
    id: "idpecal",
    nombre: "pecal",
    etiqueta: "PECAL",
    base: 999000,
    enUso: `Esa PECAL forma parte de estos expedientes ${LISTA}`,
  },
  {
    clave: "racs",
    tabla: "tbracs",
    id: "idrac",
    nombre: "rac",
    etiqueta: "RAC",
    base: 9910000,
    enUso: `Ese RAC forma parte de estos expedientes ${LISTA}`,
  },
];
/** Los cuatro catálogos con tabla de relación con los expedientes (los que recalculan y avisan a E2E al renombrarse). */
const RELACIONES = CATS.slice(5);
const TABLA_RELACION: Record<string, string> = {
  comerciales: "tbexpedientescomerciales",
  lugares: "tbexpedienteslugaresejecucion",
  pecal: "tbexpedientespecal",
  racs: "tbexpedientesracs",
};
const NA = "Es una opción Estructural que otras herramientas necesitan.No se puede borrar";

const T = (t: string) => `expedientes_legacy.${t}`;

/** Una petición a la API con su respuesta registrada: método, ruta, estado y cuerpo. */
async function llamar(reg: Registro, respuesta: Promise<APIResponse>, que: string) {
  const res = await respuesta;
  const cuerpo = await res.text();
  reg.literal(`${que} -> ${res.status()}`, cuerpo || "(sin cuerpo)");
  return { estado: res.status(), cuerpo, json: () => JSON.parse(cuerpo || "null") };
}

/** Huella (md5) del contenido de los nueve catálogos y de lo que podrían tocar. */
function huella(reg: Registro): string {
  const tablas = [
    ...CATS.map((c) => c.tabla),
    "tbexpedientes",
    "tbexpedientescpvs",
    ...Object.values(TABLA_RELACION),
    "tbexpedientesconentidades",
    "tbe2eenlaces",
    "tbe2ecola",
    "tbultimocambio",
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
    const duplicado = `Ese nombre de ${c.enDuplicado ?? c.etiqueta} ya está registrado`;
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
  const relaciones = () =>
    Object.values(TABLA_RELACION).map(
      (t) =>
        psql(
          reg,
          `SELECT count(*), md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) FROM ${T(t)} x;`,
        ).texto,
    );
  const antes = leer();
  const relacionesAntes = relaciones();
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
  expect(relaciones()).toEqual(relacionesAntes);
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
  const cuenta = () =>
    psql(
      reg,
      `SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) FROM ${T("tbsuministradores")} t;`,
    ).filas;
  const antes = cuenta();
  const r = await llamar(
    reg,
    page.request.post("/api/entidades/empresas", { data: { nombre: "UAT sin CIF", cif: "" } }),
    "POST /api/entidades/empresas",
  );
  expect(r.estado).toBe(409);
  expect(r.json().error).toBe("Falta el campo CIF");
  expect(cuenta()).toEqual(antes);
});

test(titulo("GD10"), async () => {
  const reg = new Registro("GD10");
  const resumen = vitest(reg, "tests/entidades-escritura.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^317 passed/);
});

/** El cuerpo de la fila «UAT cat familia» (99N007) de cada catálogo con relaciones, con otro nombre si se pide. */
const familia = (c: Cat, nombre = "UAT cat familia") => ({
  nombre,
  descripcion: "Usada por una familia enlazada",
  ...(c.clave === "racs" ? { correo: "familia@ejemplo.invalid" } : {}),
});

/** Mayor `idcola` de la cola de E2E y las raíces encoladas después, en orden. */
const maxCola = (reg: Registro) =>
  Number(psql(reg, `SELECT coalesce(max(idcola), 0) FROM ${T("tbe2ecola")};`).filas[0]?.[0]);
const encoladas = (reg: Registro, desde: number) =>
  psql(reg, `SELECT idexpediente FROM ${T("tbe2ecola")} WHERE idcola > ${desde} ORDER BY idcola;`)
    .filas.map((f) => Number(f[0]))
    .filter((n) => !Number.isNaN(n));

const cadenas = (reg: Registro) =>
  psql(
    reg,
    `SELECT idexpediente, coalesce(cadenapecal, '(NULL)') AS cadenapecal, coalesce(pecal, '(NULL)') AS pecal FROM ${T("tbexpedientes")} WHERE idexpediente BETWEEN 99601 AND 99614 ORDER BY 1;`,
  ).filas;

test(titulo("GD11"), async ({ page }) => {
  const reg = new Registro("GD11");
  await iniciarSesion(page, "tramitadora");
  const pecal = CATS[7] as Cat;
  const antes = cadenas(reg);
  expect(antes.find((f) => f[0] === "99612")).toEqual([
    "99612",
    "UAT cat familia|UAT cat otro",
    "Sí",
  ]);
  const r = await llamar(
    reg,
    page.request.put(`/api/entidades/pecal/${pecal.base + 7}`, {
      data: familia(pecal, "ZZ UAT renombrada"),
    }),
    `PUT /api/entidades/pecal/${pecal.base + 7} «ZZ UAT renombrada»`,
  );
  expect(r.estado).toBe(200);
  const despues = cadenas(reg);
  const cambia = (f: string[]) => {
    const [id] = f;
    if (id === "99612") return ["99612", "UAT cat otro|ZZ UAT renombrada", "Sí"];
    if (id === "99611" || id === "99613" || id === "99614") return [id, "ZZ UAT renombrada", "Sí"];
    return f;
  };
  expect(despues).toEqual(antes.map(cambia));
  for (const id of ["99601", "99602", "99603", "99604"]) {
    expect(despues.find((f) => f[0] === id)).toEqual(antes.find((f) => f[0] === id));
  }
  const devuelve = await llamar(
    reg,
    page.request.put(`/api/entidades/pecal/${pecal.base + 7}`, { data: familia(pecal) }),
    `PUT /api/entidades/pecal/${pecal.base + 7} (se deja como estaba)`,
  );
  expect(devuelve.estado).toBe(200);
  expect(cadenas(reg)).toEqual(antes);
});

test(titulo("GD12"), async ({ page }) => {
  const reg = new Registro("GD12");
  await iniciarSesion(page, "tramitadora");
  const pecal = CATS[7] as Cat;
  const largo = "p".repeat(255);
  const cabe = await llamar(
    reg,
    page.request.put(`/api/entidades/pecal/${pecal.base + 4}`, {
      data: { nombre: largo, descripcion: "Usada por expedientes" },
    }),
    `PUT /api/entidades/pecal/${pecal.base + 4} (nombre de 255 caracteres)`,
  );
  expect(cabe.estado).toBe(200);
  expect(
    psql(
      reg,
      `SELECT length(cadenapecal), pecal FROM ${T("tbexpedientes")} WHERE idexpediente = 99601;`,
    ).filas,
  ).toEqual([["255", "Sí"]]);
  const devuelve = await llamar(
    reg,
    page.request.put(`/api/entidades/pecal/${pecal.base + 4}`, {
      data: { nombre: "UAT cat en uso", descripcion: "Usada por expedientes" },
    }),
    `PUT /api/entidades/pecal/${pecal.base + 4} (se deja como estaba)`,
  );
  expect(devuelve.estado).toBe(200);
  const antes = huella(reg);
  reg.nota(`Huella antes: ${antes}`);
  const noCabe = await llamar(
    reg,
    page.request.put(`/api/entidades/pecal/${pecal.base + 7}`, {
      data: familia(pecal, "q".repeat(250)),
    }),
    `PUT /api/entidades/pecal/${pecal.base + 7} (250 caracteres: la cadena del 99612 pasaría de 255)`,
  );
  expect(noCabe.estado).toBe(409);
  expect(noCabe.json().error).toBe(
    "Con ese nombre, la cadena de PECAL de algún expediente superaría los 255 caracteres.",
  );
  const despues = huella(reg);
  reg.nota(`Huella después: ${despues}`);
  expect(despues).toBe(antes);
});

test(titulo("GD13"), async ({ page }) => {
  const reg = new Registro("GD13");
  await iniciarSesion(page, "tramitadora");
  for (const c of RELACIONES) {
    reg.nota(
      `${c.clave}: renombrar «UAT cat familia» (usada por 99611-99614; 99604 usa otra fila)`,
    );
    const desde = maxCola(reg);
    const r = await llamar(
      reg,
      page.request.put(`/api/entidades/${c.clave}/${c.base + 7}`, {
        data: familia(c, "UAT cat familia renombrada"),
      }),
      `PUT /api/entidades/${c.clave}/${c.base + 7}`,
    );
    expect(r.estado).toBe(200);
    expect(encoladas(reg, desde), c.clave).toEqual([99611, 99613]);
    const vuelta = maxCola(reg);
    const d = await llamar(
      reg,
      page.request.put(`/api/entidades/${c.clave}/${c.base + 7}`, { data: familia(c) }),
      `PUT /api/entidades/${c.clave}/${c.base + 7} (se deja como estaba)`,
    );
    expect(d.estado).toBe(200);
    expect(encoladas(reg, vuelta), `${c.clave} (vuelta)`).toEqual([99611, 99613]);
    reg.nota(`${c.clave}: renombrar una fila sin uso («UAT cat libre editar») no encola nada`);
    const sinUso = maxCola(reg);
    const libre = await llamar(
      reg,
      page.request.put(`/api/entidades/${c.clave}/${c.base + 1}`, {
        data: {
          nombre: "UAT cat libre editar renombrada",
          descripcion: "Descripción original",
        },
      }),
      `PUT /api/entidades/${c.clave}/${c.base + 1}`,
    );
    expect(libre.estado).toBe(200);
    expect(encoladas(reg, sinUso), `${c.clave} (sin uso)`).toEqual([]);
    const l = await llamar(
      reg,
      page.request.put(`/api/entidades/${c.clave}/${c.base + 1}`, {
        data: { nombre: "UAT cat libre editar", descripcion: "Descripción original" },
      }),
      `PUT /api/entidades/${c.clave}/${c.base + 1} (se deja como estaba)`,
    );
    expect(l.estado).toBe(200);
  }
  reg.nota("La cola, con los expedientes que enlazó la preparación y los avisos de este caso");
  psql(
    reg,
    `SELECT idcola, idexpediente, tipoorigen, estado FROM ${T("tbe2ecola")} ORDER BY idcola;`,
  );
});

test(titulo("GD14"), async ({ page }) => {
  const reg = new Registro("GD14");
  await iniciarSesion(page, "tramitadora");
  const rac = CATS[8] as Cat;
  const cuerpo = (correo: string, descripcion = "Usada por una familia enlazada") => ({
    nombre: "UAT cat familia",
    descripcion,
    correo,
  });
  const correoDe = (id: number) =>
    psql(reg, `SELECT coalesce(correo, '(NULL)') FROM ${T("tbracs")} WHERE idrac = ${id};`)
      .filas[0]?.[0];
  const url = (n: number) => `/api/entidades/racs/${rac.base + n}`;
  let desde = maxCola(reg);
  const soloCorreo = await llamar(
    reg,
    page.request.put(url(7), { data: cuerpo("solo.correo@ejemplo.invalid") }),
    `PUT ${url(7)} (solo el correo)`,
  );
  expect(soloCorreo.estado).toBe(200);
  expect(correoDe(rac.base + 7)).toBe("solo.correo@ejemplo.invalid");
  expect(encoladas(reg, desde)).toEqual([99611, 99613]);
  desde = maxCola(reg);
  const soloDescripcion = await llamar(
    reg,
    page.request.put(url(7), {
      data: cuerpo("solo.correo@ejemplo.invalid", "Solo cambia la descripción"),
    }),
    `PUT ${url(7)} (solo la descripción)`,
  );
  expect(soloDescripcion.estado).toBe(200);
  expect(encoladas(reg, desde)).toEqual([]);
  const vuelve = await llamar(
    reg,
    page.request.put(url(7), { data: cuerpo("familia@ejemplo.invalid") }),
    `PUT ${url(7)} (se deja como estaba)`,
  );
  expect(vuelve.estado).toBe(200);
  desde = maxCola(reg);
  const sinUso = await llamar(
    reg,
    page.request.put(url(8), {
      data: {
        nombre: "UAT cat con correo",
        descripcion: "Para el correo",
        correo: "otro.sin.uso@ejemplo.invalid",
      },
    }),
    `PUT ${url(8)} (RAC sin uso, solo el correo)`,
  );
  expect(sinUso.estado).toBe(200);
  expect(encoladas(reg, desde)).toEqual([]);
  const resto = await llamar(
    reg,
    page.request.put(url(8), {
      data: {
        nombre: "UAT cat con correo",
        descripcion: "Para el correo",
        correo: "con.correo@ejemplo.invalid",
      },
    }),
    `PUT ${url(8)} (se deja como estaba)`,
  );
  expect(resto.estado).toBe(200);
});

test(titulo("GD15"), async ({ page }) => {
  const reg = new Registro("GD15");
  await iniciarSesion(page, "tramitadora");
  const relaciones = () =>
    RELACIONES.map(
      (c) =>
        psql(
          reg,
          `SELECT count(*), md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) FROM ${T(TABLA_RELACION[c.clave] as string)} x;`,
        ).texto,
    );
  const antes = relaciones();
  for (const c of RELACIONES) {
    for (const n of [4, 7]) {
      const r = await llamar(
        reg,
        page.request.delete(`/api/entidades/${c.clave}/${c.base + n}`),
        `DELETE /api/entidades/${c.clave}/${c.base + n}`,
      );
      expect(r.estado).toBe(409);
      const prefijo = c.enUso.slice(0, c.enUso.indexOf("\n"));
      expect(r.json().error).toBe(
        n === 4 ? c.enUso : `${prefijo}\nUAT-CT-11\nUAT-CT-12\nUAT-CT-13\nUAT-CT-14`,
      );
      expect(
        psql(reg, `SELECT count(*) FROM ${T(c.tabla)} WHERE ${c.id} = ${c.base + n};`)
          .filas[0]?.[0],
      ).toBe("1");
    }
  }
  expect(relaciones()).toEqual(antes);
});

test(titulo("GD16"), async ({ page }) => {
  const reg = new Registro("GD16");
  await iniciarSesion(page, "tramitadora");
  const desfasada = sembrarCacheDesfasada(reg, 99611);
  try {
    const estado = () =>
      [
        psql(reg, `SELECT count(*) FROM ${T("tbultimocambio")};`).filas[0]?.[0],
        ...Object.values(TABLA_RELACION).map(
          (t) =>
            psql(
              reg,
              `SELECT count(*), md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) FROM ${T(t)} x;`,
            ).texto,
        ),
      ] as const;
    const antes = estado();
    for (const c of RELACIONES) {
      const r = await llamar(
        reg,
        page.request.put(`/api/entidades/${c.clave}/${c.base + 7}`, {
          data: familia(c, "UAT cat familia renombrada"),
        }),
        `PUT /api/entidades/${c.clave}/${c.base + 7}`,
      );
      expect(r.estado).toBe(200);
      const d = await llamar(
        reg,
        page.request.put(`/api/entidades/${c.clave}/${c.base + 7}`, { data: familia(c) }),
        `PUT /api/entidades/${c.clave}/${c.base + 7} (se deja como estaba)`,
      );
      expect(d.estado).toBe(200);
      expect(cacheDe(reg, 99611)).toEqual([desfasada]);
    }
    expect(estado()).toEqual(antes);
  } finally {
    retirarCache(reg, 99611);
  }
});

test(titulo("GD17"), async () => {
  const reg = new Registro("GD17");
  const resumen = vitest(reg, "tests/entidades-escritura.test.ts", "-t", "S10: una fila enlazada");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^4 passed/);
});

test(titulo("GD18"), async ({ page }) => {
  const reg = new Registro("GD18");
  await iniciarSesion(page, "tramitadora");
  for (const [clave, tabla, columna, mensaje] of [
    [
      "lugares",
      "tblugaresejecucion",
      "lugarejecucion",
      "Ese nombre de LugarEjecucion ya está registrado",
    ],
    ["racs", "tbracs", "rac", "Ese nombre de RAC ya está registrado"],
  ] as const) {
    const [x, y] = await Promise.all([
      llamar(
        reg,
        page.request.post(`/api/entidades/${clave}`, { data: { nombre: "UAT GD18 carrera" } }),
        `POST /api/entidades/${clave} «UAT GD18 carrera»`,
      ),
      llamar(
        reg,
        page.request.post(`/api/entidades/${clave}`, { data: { nombre: "uat gd18 CARRERA" } }),
        `POST /api/entidades/${clave} «uat gd18 CARRERA»`,
      ),
    ]);
    expect([x.estado, y.estado].sort()).toEqual([201, 409]);
    expect((x.estado === 409 ? x : y).json().error).toBe(mensaje);
    expect(
      psql(reg, `SELECT count(*) FROM ${T(tabla)} WHERE lower(${columna}) = 'uat gd18 carrera';`)
        .filas,
    ).toEqual([["1"]]);
  }
});

test(titulo("GD19"), async ({ page }) => {
  const reg = new Registro("GD19");
  await iniciarSesion(page, "tramitadora");
  const correoDe = (id: number) =>
    psql(reg, `SELECT coalesce(correo, '(NULL)') FROM ${T("tbracs")} WHERE idrac = ${id};`)
      .filas[0]?.[0];
  const alta = async (nombre: string, correo?: string | null) =>
    llamar(
      reg,
      page.request.post("/api/entidades/racs", { data: { nombre, correo } }),
      `POST /api/entidades/racs «${nombre}» (correo: ${JSON.stringify(correo)})`,
    );
  const recortado = await alta("UAT GD19 recortado", "  x@ejemplo.invalid  ");
  expect(recortado.estado).toBe(201);
  expect(correoDe(recortado.json().id)).toBe("x@ejemplo.invalid");
  for (const [nombre, correo] of [
    ["UAT GD19 sin correo", undefined],
    ["UAT GD19 espacios", "   "],
  ] as const) {
    const r = await alta(nombre, correo);
    expect(r.estado).toBe(201);
    expect(correoDe(r.json().id)).toBe("(NULL)");
  }
  const justo = await alta("UAT GD19 255", "c".repeat(255));
  expect(justo.estado).toBe(201);
  expect(
    psql(reg, `SELECT length(correo) FROM ${T("tbracs")} WHERE idrac = ${justo.json().id};`).filas,
  ).toEqual([["255"]]);
  const largo = await alta("UAT GD19 256", "c".repeat(256));
  expect(largo.estado).toBe(400);
  expect(largo.json().error).toBe("El correo no puede tener más de 255 caracteres.");
  expect(
    psql(reg, `SELECT count(*) FROM ${T("tbracs")} WHERE rac = 'UAT GD19 256';`).filas,
  ).toEqual([["0"]]);
  // Distinto del lugar de 300 caracteres de GU23, que ya está en la tabla.
  const texto = Array.from({ length: 80 }, (_, i) => `Sede${i + 1}`)
    .join(";")
    .slice(0, 300);
  const lugar = await llamar(
    reg,
    page.request.post("/api/entidades/lugares", { data: { nombre: texto } }),
    "POST /api/entidades/lugares (300 caracteres)",
  );
  expect(lugar.estado).toBe(201);
  expect(
    psql(
      reg,
      `SELECT length(lugarejecucion) FROM ${T("tblugaresejecucion")} WHERE idlugarejecucion = ${lugar.json().id};`,
    ).filas,
  ).toEqual([["300"]]);
  const antes = psql(reg, `SELECT count(*) FROM ${T("tblugaresejecucion")};`).filas[0]?.[0];
  const aleatorio = randomBytes(12_000).toString("base64");
  const noCabe = await llamar(
    reg,
    page.request.post("/api/entidades/lugares", { data: { nombre: aleatorio } }),
    "POST /api/entidades/lugares (12.000 caracteres sin repeticiones)",
  );
  expect(noCabe.estado).toBe(400);
  expect(noCabe.json().error).toBe("El nombre es demasiado largo para guardarse.");
  expect(psql(reg, `SELECT count(*) FROM ${T("tblugaresejecucion")};`).filas[0]?.[0]).toBe(antes);
});

// ---- Alta rápida desde la ficha (T10) ----

test(titulo("GD20"), async ({ page }) => {
  const reg = new Registro("GD20");
  await iniciarSesion(page, "tramitadora");
  const ENLACE = "/api/expedientes/99628/comerciales";
  const estado = () => {
    const f = psql(
      reg,
      `SELECT (SELECT count(*) FROM ${T("tbexpedientescomerciales")} WHERE idexpediente = 99628) AS vinculos,
              (SELECT count(*) > 0 FROM ${T("tbultimocambio")} WHERE idexpediente = 99628) AS con_ultimo_cambio,
              (SELECT string_agg(DISTINCT idusuariocambio::text, ',') FROM ${T("tbultimocambio")} WHERE idexpediente = 99628) AS usuario;`,
    ).filas[0];
    return f ?? [];
  };
  const limpiarUltimoCambio = () =>
    psql(reg, `DELETE FROM ${T("tbultimocambio")} WHERE idexpediente = 99628;`);

  reg.nota("Antes de nada: el expediente 99628 está enlazado a E2E y sin comerciales");
  expect(estado()).toEqual(["0", "f", ""]);
  const desde = maxCola(reg);

  reg.nota("1. Alta en el catálogo (lo que hace el «+»): ni vínculo, ni último cambio, ni aviso");
  const alta = await llamar(
    reg,
    page.request.post("/api/entidades/comerciales", { data: { nombre: "UAT AR GD20" } }),
    "POST /api/entidades/comerciales",
  );
  expect(alta.estado).toBe(201);
  const id: number = alta.json().id;
  expect(estado()).toEqual(["0", "f", ""]);
  expect(encoladas(reg, desde)).toEqual([]);

  reg.nota("2. Enlace de la fila nueva (lo que hace después el «+»)");
  const enlace = await llamar(
    reg,
    page.request.post(ENLACE, { data: { idComercial: id } }),
    `POST ${ENLACE}`,
  );
  expect(enlace.estado).toBe(204);
  const efecto = estado();
  expect(efecto).toEqual(["1", "t", "900003"]);
  expect(encoladas(reg, desde)).toEqual([99628]);

  reg.nota("3. Control: se quita el vínculo y se enlaza un comercial que ya existía (997001)");
  const idRel = psql(
    reg,
    `SELECT idcomercialexpediente FROM ${T("tbexpedientescomerciales")} WHERE idexpediente = 99628;`,
  ).filas[0]?.[0];
  const baja = await llamar(
    reg,
    page.request.delete(`${ENLACE}/${idRel}`),
    `DELETE ${ENLACE}/${idRel}`,
  );
  expect(baja.estado).toBe(204);
  limpiarUltimoCambio();
  const vuelta = maxCola(reg);
  const normal = await llamar(
    reg,
    page.request.post(ENLACE, { data: { idComercial: 997001 } }),
    `POST ${ENLACE}`,
  );
  expect(normal.estado).toBe(204);
  expect(estado()).toEqual(efecto);
  expect(encoladas(reg, vuelta)).toEqual([99628]);
  psql(
    reg,
    `SELECT idcola, idexpediente, tipoorigen, estado FROM ${T("tbe2ecola")} WHERE idcola > ${desde} ORDER BY idcola;`,
  );
  // Se deja el expediente como estaba.
  const idRel2 = psql(
    reg,
    `SELECT idcomercialexpediente FROM ${T("tbexpedientescomerciales")} WHERE idexpediente = 99628;`,
  ).filas[0]?.[0];
  await llamar(reg, page.request.delete(`${ENLACE}/${idRel2}`), `DELETE ${ENLACE}/${idRel2}`);
});

test(titulo("GD21"), async ({ page }) => {
  const reg = new Registro("GD21");
  await iniciarSesion(page, "tramitadora");
  const huellaExpedientes = () =>
    psql(
      reg,
      `SELECT md5(concat_ws('/', ${[
        "tbexpedientes",
        ...Object.values(TABLA_RELACION),
        "tbexpedientescpvs",
      ]
        .map(
          (t) =>
            `(SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM ${T(t)} x)`,
        )
        .join(", ")})) AS huella;`,
    ).filas[0]?.[0];

  reg.nota("1. El alta del «+» de General (un grado) no escribe ningún expediente");
  const antes = huellaExpedientes();
  const grados = Number(
    psql(reg, `SELECT count(*) FROM ${T("tbgradosclasificacion")};`).filas[0]?.[0],
  );
  const alta = await llamar(
    reg,
    page.request.post("/api/entidades/grados", { data: { nombre: "UAT AR GD21" } }),
    "POST /api/entidades/grados",
  );
  expect(alta.estado).toBe(201);
  expect(
    Number(psql(reg, `SELECT count(*) FROM ${T("tbgradosclasificacion")};`).filas[0]?.[0]),
  ).toBe(grados + 1);
  expect(huellaExpedientes()).toBe(antes);

  reg.nota(
    "2. Los rechazos del «+» (vacío, espacios y duplicado) no dejan rastro en ninguna tabla",
  );
  const huellaAntes = huella(reg);
  for (const c of CATS) {
    const url = `/api/entidades/${c.clave}`;
    const duplicado = `Ese nombre de ${c.enDuplicado ?? c.etiqueta} ya está registrado`;
    for (const [nombre, mensaje] of [
      ["", `Falta el campo ${c.etiqueta}`],
      ["     ", `Falta el campo ${c.etiqueta}`],
      ["UAT CAT OTRO", duplicado],
    ] as const) {
      const r = await llamar(
        reg,
        page.request.post(url, { data: { nombre } }),
        `POST ${url} «${nombre}»`,
      );
      expect(r.estado, `${c.clave} «${nombre}»`).toBe(409);
      expect(r.json().error).toBe(mensaje);
    }
  }
  expect(huella(reg)).toBe(huellaAntes);
});

test(titulo("GD22"), async () => {
  const reg = new Registro("GD22");
  const resumen = vitest(reg, "tests/entidades-ficha.test.ts", "src/web/ficha-edicion.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^\d+ passed/);
  expect(resumen).not.toMatch(/failed/);
});

test(titulo("GD23"), async ({ page }) => {
  const reg = new Registro("GD23");
  await iniciarSesion(page, "tramitadora");
  await page.goto("/expedientes/99634?pestana=entidades");
  const bloque = (nombre: string) =>
    page
      .getByRole("tabpanel")
      .locator(".fi-grupo")
      .filter({ has: page.getByRole("heading", { name: nombre }) });
  const elegir = async (nombre: string, etiqueta: string, aviso: string) => {
    const g = bloque(nombre);
    await g.getByRole("combobox", { name: etiqueta, exact: true }).click();
    await g.getByRole("option", { name: /^UAT sel uno/ }).click();
    await expect(page.getByRole("status").filter({ hasText: aviso })).toBeVisible();
    await expect(g.locator(".fi-n")).toHaveText("1");
  };
  const vinculos = (tabla: string) =>
    psql(reg, `SELECT count(*) FROM ${T(tabla)} WHERE idexpediente = 99634;`).filas[0]?.[0];
  const ultimoCambio = () =>
    psql(
      reg,
      `SELECT count(*) > 0 AS con_ultimo_cambio, string_agg(DISTINCT idusuariocambio::text, ',') AS usuario FROM ${T("tbultimocambio")} WHERE idexpediente = 99634;`,
    ).filas[0];
  const avisados = (desde: number) => [...new Set(encoladas(reg, desde))];

  reg.nota(
    "Antes de nada: el expediente 99634 está enlazado a E2E y sin ninguna fila de los cinco catálogos",
  );
  for (const tabla of [
    "tbexpedientespecal",
    "tbexpedientescpvs",
    "tbexpedienteslugaresejecucion",
    "tbexpedientescomerciales",
    "tbexpedientesracs",
  ]) {
    expect(vinculos(tabla), tabla).toBe("0");
  }
  expect(ultimoCambio()).toEqual(["f", ""]);
  const desde = maxCola(reg);

  reg.nota(
    "1. Elegir un CPV en su combo: vínculo y último cambio, y ningún aviso a E2E (como el endpoint de CPV)",
  );
  await elegir("CPV", "Añadir CPV", "CPV añadido.");
  expect(vinculos("tbexpedientescpvs")).toBe("1");
  expect(ultimoCambio()).toEqual(["t", "900003"]);
  expect(avisados(desde)).toEqual([]);

  reg.nota("2. Elegir un comercial: vínculo y aviso a E2E del expediente");
  await elegir("Comerciales", "Añadir comercial", "Comercial añadido.");
  expect(vinculos("tbexpedientescomerciales")).toBe("1");
  expect(avisados(desde)).toEqual([99634]);

  reg.nota("3. Elegir una PECAL: vínculo, cabecera recalculada (cadenapecal y pecal) y aviso");
  await elegir("PECAL", "Añadir PECAL", "PECAL añadida.");
  expect(vinculos("tbexpedientespecal")).toBe("1");
  expect(
    psql(reg, `SELECT cadenapecal, pecal FROM ${T("tbexpedientes")} WHERE idexpediente = 99634;`)
      .filas[0],
  ).toEqual(["UAT sel uno", "Sí"]);

  reg.nota("4. Elegir un lugar y un RAC: vínculo y aviso");
  await elegir("Lugares de ejecución", "Añadir lugar de ejecución", "Lugar de ejecución añadido.");
  await elegir("RAC", "Añadir RAC", "RAC añadido.");
  expect(vinculos("tbexpedienteslugaresejecucion")).toBe("1");
  expect(vinculos("tbexpedientesracs")).toBe("1");
  expect(avisados(desde)).toEqual([99634]);
  expect(ultimoCambio()).toEqual(["t", "900003"]);
  psql(
    reg,
    `SELECT idcola, idexpediente, tipoorigen, estado FROM ${T("tbe2ecola")} WHERE idcola > ${desde} ORDER BY idcola;`,
  );
});

test(titulo("GD24"), async () => {
  const reg = new Registro("GD24");
  const resumen = vitest(reg, "src/web/combo-anadir.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^\d+ passed/);
  expect(resumen).not.toMatch(/failed/);
});
