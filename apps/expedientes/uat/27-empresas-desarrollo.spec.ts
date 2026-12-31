import { execFileSync } from "node:child_process";
import type { APIResponse, Browser, Page } from "@playwright/test";
import { expect, iniciarSesion, test, titulo } from "./ayudas";
import {
  aplicarPreparacion,
  entregarPendientes,
  lineasDeRegistro,
  psql,
  Registro,
  vitest,
} from "./desarrollo";

/*
 * UAT de la edición de empresas: casos de desarrollo (MD*). Datos de uat/datos/preparacion-empresas.sql (empresas
 * 99700001-99700028 y expedientes 99701-99709 y 99720-99726). Cada caso crea sus propias empresas por la API; los que usan las del
 * fixture solo las leen o deshacen lo que hacen. Los avisos a E2E se ven en `tbe2ecola`.
 */
test.setTimeout(600_000);
test.beforeAll(() => aplicarPreparacion("preparacion-empresas.sql"));

const T = (t: string) => `expedientes_legacy.${t}`;
const OTRAS = [
  "hpst_legacy.tbusuarios",
  "hpst_legacy.tbusuarioshistoricos",
  "hpst_legacy.tbusuariossica",
  "hpst_legacy.tbusuariossubcontratas",
  "solicitudes_hps_legacy.tbsolicitudes",
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores",
];
const E = {
  editar: 99700001,
  otra: 99700003,
  enExpedientes: 99700004,
  hpsUsuario: 99700005,
  hpsEmpresa: 99700006,
  histUsuario: 99700007,
  histEmpresa: 99700008,
  sica: 99700009,
  subUsuario: 99700010,
  subTramitadora: 99700011,
  solUsuario: 99700012,
  solTramitadora: 99700013,
  riesgos: 99700014,
  varias: 99700015,
  sinCambios: 99700016,
  familia: 99700017,
  control: 99700018,
};
const ORIGINAL = {
  nombre: "UAT emp libre editar",
  cif: "UATE-0001",
  nemotecnico: "UATE01",
  direccion: "Calle Ficticia 1",
  cp: "28001",
  ciudad: "Madrid",
  tramitadoraHps: "No",
};
const FAMILIA = {
  nombre: "UAT emp familia E2E",
  cif: "UATE-0017",
  nemotecnico: "UATE17",
  tramitadoraHps: "No",
};
const SIN_CAMBIOS = {
  nombre: "UAT emp sin cambios",
  cif: "UATE-0016",
  nemotecnico: "UATE16",
  direccion: "Calle Ficticia 16",
  cp: "08001",
  ciudad: "Barcelona",
  tramitadoraHps: "Sí",
};
const enUso = (donde: string) =>
  `Esta empresa está en uso y no se puede eliminar: se usa ${donde}.`;

/** Una petición a la API con su respuesta registrada: método, ruta, estado y cuerpo. */
async function llamar(reg: Registro, respuesta: Promise<APIResponse>, que: string) {
  const res = await respuesta;
  const cuerpo = await res.text();
  reg.literal(`${que} -> ${res.status()}`, cuerpo || "(sin cuerpo)");
  return { estado: res.status(), cuerpo, json: () => JSON.parse(cuerpo || "null") };
}

/** Huella (md5) del contenido de las empresas, sus vínculos, las seis tablas de otras aplicaciones y la E2E. */
function huella(reg: Registro): string {
  const tablas = [
    T("tbsuministradores"),
    T("tbexpedientessuministradores"),
    T("tbexpedientes"),
    T("tbexpedientesconentidades"),
    T("tbe2eenlaces"),
    T("tbe2ecola"),
    T("tbultimocambio"),
    ...OTRAS,
  ];
  const partes = tablas.map(
    (t) => `(SELECT coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM ${t} x)`,
  );
  return (
    psql(reg, `SELECT md5(concat_ws('/', ${partes.join(", ")})) AS huella;`).filas[0]?.[0] ?? ""
  );
}

/** Una página nueva, con su propia sesión (o sin ella). */
async function pagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: process.env.UAT_BASE_URL });
  return await contexto.newPage();
}
async function sesion(
  browser: Browser,
  cuenta: "tecnico" | "tramitadora" | "admin",
): Promise<Page> {
  const page = await pagina(browser);
  await iniciarSesion(page, cuenta);
  return page;
}

const RUTA = "/api/entidades/empresas";

test(titulo("MD01"), async ({ page }) => {
  const reg = new Registro("MD01");
  await iniciarSesion(page, "tramitadora");
  const alta = await llamar(
    reg,
    page.request.post(RUTA, {
      data: {
        nombre: " UAT MD01 ",
        cif: " UATN-MD01 ",
        nemotecnico: "   ",
        direccion: "  Calle  ",
        tramitadoraHps: "quizás",
      },
    }),
    "POST /api/entidades/empresas",
  );
  expect(alta.estado).toBe(201);
  expect(alta.json()).toMatchObject({
    nombre: "UAT MD01",
    cif: "UATN-MD01",
    nemotecnico: null,
    direccion: "Calle",
    cp: null,
    ciudad: null,
    tramitadoraHps: "No",
    descripcion: null,
  });
  const id: number = alta.json().id;
  expect(
    psql(
      reg,
      `SELECT nombre, cif, nemotecnico IS NULL AS nem_nulo, direccion, tramitadorahps, descripcion IS NULL AS desc_nula, consorciopropio IS NULL AS consorcio_nulo FROM ${T("tbsuministradores")} WHERE idsuministrador = ${id};`,
    ).filas,
  ).toEqual([["UAT MD01", "UATN-MD01", "t", "Calle", "No", "t", "t"]]);

  reg.nota("La edición respeta la descripción y el consorcio propio del fixture");
  const edicion = await llamar(
    reg,
    page.request.put(`${RUTA}/${E.editar}`, { data: { ...ORIGINAL, ciudad: "Bilbao" } }),
    `PUT ${RUTA}/${E.editar}`,
  );
  expect(edicion.estado).toBe(200);
  expect(
    psql(
      reg,
      `SELECT ciudad, descripcion, consorciopropio FROM ${T("tbsuministradores")} WHERE idsuministrador = ${E.editar};`,
    ).filas,
  ).toEqual([["Bilbao", "Descripción interna", "Sí"]]);
  const vuelta = await llamar(
    reg,
    page.request.put(`${RUTA}/${E.editar}`, { data: ORIGINAL }),
    `PUT ${RUTA}/${E.editar} (se deja como estaba)`,
  );
  expect(vuelta.estado).toBe(200);

  const hps = await llamar(
    reg,
    page.request.put(`${RUTA}/${id}`, {
      data: {
        nombre: "UAT MD01",
        cif: "UATN-MD01",
        direccion: "Calle",
        tramitadoraHps: "sí",
      },
    }),
    `PUT ${RUTA}/${id} (TramitadoraHPS «sí»)`,
  );
  expect(hps.estado).toBe(200);
  expect(hps.json().tramitadoraHps).toBe("Sí");
  expect(
    psql(reg, `SELECT tramitadorahps FROM ${T("tbsuministradores")} WHERE idsuministrador = ${id};`)
      .filas,
  ).toEqual([["Sí"]]);
});

test(titulo("MD02"), async ({ page }) => {
  const reg = new Registro("MD02");
  await iniciarSesion(page, "tramitadora");
  const antes = huella(reg);
  reg.nota(`Huella antes: ${antes}`);
  const largo = "x".repeat(256);
  const NUEVA = { nombre: "UAT MD02", cif: "UATN-MD02" };
  const casos: [string, () => Promise<APIResponse>, number, string | RegExp][] = [
    [
      "POST sin nombre",
      () => page.request.post(RUTA, { data: { nombre: "", cif: "UATN-MD02" } }),
      409,
      "Falta el campo Nombre",
    ],
    [
      "POST sin CIF",
      () => page.request.post(RUTA, { data: { nombre: "UAT MD02", cif: " " } }),
      409,
      "Falta el campo CIF",
    ],
    [
      "POST con el CIF «uate-0003»",
      () => page.request.post(RUTA, { data: { ...NUEVA, cif: "uate-0003" } }),
      409,
      "Ese CIF de Suministrador ya está registrado",
    ],
    [
      "POST con el CIF « UATE-0003 »",
      () => page.request.post(RUTA, { data: { ...NUEVA, cif: " UATE-0003 " } }),
      409,
      "Ese CIF de Suministrador ya está registrado",
    ],
    [
      "POST con el nemotécnico «uate03»",
      () => page.request.post(RUTA, { data: { ...NUEVA, nemotecnico: "uate03" } }),
      409,
      "Ese Nemotécnico de Suministrador ya está registrado",
    ],
    [
      "POST con 256 caracteres en el nombre",
      () => page.request.post(RUTA, { data: { ...NUEVA, nombre: largo } }),
      400,
      "El nombre no puede tener más de 255 caracteres.",
    ],
    [
      "POST con 256 caracteres en la ciudad",
      () => page.request.post(RUTA, { data: { ...NUEVA, ciudad: largo } }),
      400,
      "La ciudad no puede tener más de 255 caracteres.",
    ],
    [
      "POST con descripción (el formulario no la tiene)",
      () => page.request.post(RUTA, { data: { ...NUEVA, descripcion: "x" } }),
      400,
      /^Parámetros no válidos/,
    ],
    [
      `PUT ${E.sinCambios} sin cambios`,
      () => page.request.put(`${RUTA}/${E.sinCambios}`, { data: SIN_CAMBIOS }),
      409,
      "No hay cambios que guardar",
    ],
    [
      `PUT ${E.editar} con el CIF «uate-0003»`,
      () => page.request.put(`${RUTA}/${E.editar}`, { data: { ...ORIGINAL, cif: "uate-0003" } }),
      409,
      "Ese CIF de Suministrador ya está registrado",
    ],
    [
      `PUT ${E.editar} con el nemotécnico «uate03»`,
      () =>
        page.request.put(`${RUTA}/${E.editar}`, { data: { ...ORIGINAL, nemotecnico: "uate03" } }),
      409,
      "Ese Nemotécnico de Suministrador ya está registrado",
    ],
    [
      `PUT ${E.editar} sin nombre`,
      () => page.request.put(`${RUTA}/${E.editar}`, { data: { ...ORIGINAL, nombre: "  " } }),
      409,
      "Falta el campo Nombre",
    ],
    [
      "PUT de una empresa que no existe",
      () => page.request.put(`${RUTA}/99799999`, { data: ORIGINAL }),
      404,
      "No se ha encontrado ese registro.",
    ],
  ];
  for (const [que, peticion, estado, mensaje] of casos) {
    const r = await llamar(reg, peticion(), que);
    expect(r.estado, que).toBe(estado);
    if (typeof mensaje === "string") expect(r.json().error, que).toBe(mensaje);
    else expect(r.json().error, que).toMatch(mensaje);
  }
  const despues = huella(reg);
  reg.nota(`Huella después: ${despues}`);
  expect(despues).toBe(antes);
});

test(titulo("MD03"), async ({ page, browser }) => {
  const reg = new Registro("MD03");
  await iniciarSesion(page, "tramitadora");
  const tecnico = await sesion(browser, "tecnico");
  const anonimo = await pagina(browser);
  const admin = await sesion(browser, "admin");
  const sujeto = psql(
    reg,
    "SELECT id FROM expedientes.usuarios WHERE email = 'tramitadora01@ejemplo.invalid';",
  ).filas[0]?.[0];
  const inicio = await llamar(
    reg,
    admin.request.post("/api/suplantacion", {
      data: { sujetoId: Number(sujeto), motivo: "Prueba UAT de las empresas", minutos: 30 },
    }),
    "POST /api/suplantacion (Ver como Tramitadora)",
  );
  expect(inicio.estado).toBe(201);
  const antes = huella(reg);
  reg.nota(`Huella antes: ${antes}`);
  const cuerpo = { nombre: "UAT MD03", cif: "UATN-MD03" };
  const identidades: [string, Page | null, number, string][] = [
    ["técnico", tecnico, 403, "Solo las personas tramitadoras pueden modificar las entidades."],
    ["sin sesión", anonimo, 401, "Sesión no iniciada."],
    ["«Ver como»", admin, 403, "Solo lectura: estás viendo como otra persona"],
  ];
  for (const [quien, p, estado, mensaje] of identidades) {
    const contexto = (p as Page).request;
    for (const [metodo, peticion] of [
      ["POST", () => contexto.post(RUTA, { data: cuerpo })],
      ["PUT", () => contexto.put(`${RUTA}/${E.editar}`, { data: { ...ORIGINAL, ciudad: "Otra" } })],
      ["DELETE", () => contexto.delete(`${RUTA}/${E.sinCambios}`)],
    ] as const) {
      const r = await llamar(reg, peticion(), `${metodo} ${RUTA} (${quien})`);
      expect(r.estado, `${metodo} ${quien}`).toBe(estado);
      expect(r.json().error, `${metodo} ${quien}`).toBe(mensaje);
    }
  }
  const despues = huella(reg);
  reg.nota(`Huella después: ${despues}`);
  expect(despues).toBe(antes);
});

test(titulo("MD04"), async ({ page }) => {
  const reg = new Registro("MD04");
  await iniciarSesion(page, "tramitadora");
  const vinculos = () =>
    psql(reg, `SELECT count(*) FROM ${T("tbexpedientessuministradores")};`).filas[0]?.[0];
  const otras = () =>
    psql(
      reg,
      `SELECT ${OTRAS.map((t) => `(SELECT count(*) FROM ${t})`).join(", ")};`,
    ).filas[0]?.join(",");
  const casos: [string, number, string][] = [
    ["Expedientes (3 vínculos)", E.enExpedientes, enUso("en Expedientes (3 filas)")],
    ["HPS: TbUsuarios.IDEmpresaUsuario", E.hpsUsuario, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuarios.IDEmpresaHPS", E.hpsEmpresa, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosHistoricos.IDEmpresaUsuario", E.histUsuario, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosHistoricos.IDEmpresaHPS", E.histEmpresa, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosSICA.IDEmpresaTramitadora", E.sica, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosSubcontratas.IDEmpresaUsuario", E.subUsuario, enUso("en HPS (1 fila)")],
    [
      "HPS: TbUsuariosSubcontratas.IDEmpresaTramitadora",
      E.subTramitadora,
      enUso("en HPS (1 fila)"),
    ],
    ["Solicitudes HPS: IDEmpresaUsuario", E.solUsuario, enUso("en Solicitudes HPS (1 fila)")],
    [
      "Solicitudes HPS: IDEmpresaTramitadora",
      E.solTramitadora,
      enUso("en Solicitudes HPS (1 fila)"),
    ],
    ["Gestión de Riesgos", E.riesgos, enUso("en Gestión de Riesgos (1 fila)")],
    [
      "varias aplicaciones",
      E.varias,
      enUso(
        "en Expedientes (2 filas), en HPS (3 filas), en Solicitudes HPS (2 filas) y en Gestión de Riesgos (1 fila)",
      ),
    ],
  ];
  const vinculosAntes = vinculos();
  const otrasAntes = otras();
  expect(
    psql(
      reg,
      `SELECT count(*) FROM ${T("tbexpedientessuministradores")} WHERE idsuministrador = ${E.enExpedientes};`,
    ).filas,
  ).toEqual([["3"]]);
  for (const [que, id, mensaje] of casos) {
    const r = await llamar(
      reg,
      page.request.delete(`${RUTA}/${id}`),
      `DELETE ${RUTA}/${id} (${que})`,
    );
    expect(r.estado, que).toBe(409);
    expect(r.json().error, que).toBe(mensaje);
    expect(
      psql(reg, `SELECT count(*) FROM ${T("tbsuministradores")} WHERE idsuministrador = ${id};`)
        .filas,
      que,
    ).toEqual([["1"]]);
  }
  expect(vinculos()).toBe(vinculosAntes);
  expect(otras()).toBe(otrasAntes);
  reg.nota("Una empresa libre sí se borra, y solo ella");
  const total = psql(reg, `SELECT count(*) FROM ${T("tbsuministradores")};`).filas[0]?.[0];
  const alta = await llamar(
    reg,
    page.request.post(RUTA, { data: { nombre: "UAT MD04 libre", cif: "UATN-MD04" } }),
    `POST ${RUTA}`,
  );
  expect(alta.estado).toBe(201);
  const libre = await llamar(
    reg,
    page.request.delete(`${RUTA}/${alta.json().id}`),
    `DELETE ${RUTA}/${alta.json().id}`,
  );
  expect(libre.estado).toBe(204);
  expect(psql(reg, `SELECT count(*) FROM ${T("tbsuministradores")};`).filas[0]?.[0]).toBe(total);
  expect(vinculos()).toBe(vinculosAntes);
});

test(titulo("MD05"), async () => {
  const reg = new Registro("MD05");
  const contenedor = process.env.UAT_CONTENEDOR as string;
  const ids = [
    E.hpsUsuario,
    E.hpsEmpresa,
    E.histUsuario,
    E.histEmpresa,
    E.sica,
    E.subUsuario,
    E.subTramitadora,
    E.solUsuario,
    E.solTramitadora,
    E.riesgos,
  ];
  for (const id of ids) {
    const sentencia = `DELETE FROM ${T("tbsuministradores")} WHERE idsuministrador = ${id};`;
    let salida: string;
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
    expect(salida, String(id)).toContain("violates foreign key constraint");
  }
  expect(
    psql(
      reg,
      `SELECT count(*) FROM ${T("tbsuministradores")} WHERE idsuministrador IN (${ids.join(", ")});`,
    ).filas,
  ).toEqual([["10"]]);
});

test(titulo("MD06"), async ({ page }) => {
  const reg = new Registro("MD06");
  await iniciarSesion(page, "tramitadora");
  const [a, b] = await Promise.all([
    llamar(
      reg,
      page.request.post(RUTA, { data: { nombre: "UAT MD06 A", cif: "UATN-MD06" } }),
      "POST A",
    ),
    llamar(
      reg,
      page.request.post(RUTA, { data: { nombre: "UAT MD06 B", cif: "UATN-MD06" } }),
      "POST B",
    ),
  ]);
  expect([a.estado, b.estado].sort()).toEqual([201, 409]);
  const ganadora = a.estado === 201 ? a : b;
  const perdedora = a.estado === 201 ? b : a;
  expect(perdedora.json().error).toBe("Ese CIF de Suministrador ya está registrado");
  expect(
    psql(reg, `SELECT count(*) FROM ${T("tbsuministradores")} WHERE lower(cif) = 'uatn-md06';`)
      .filas,
  ).toEqual([["1"]]);
  const id: number = ganadora.json().id;
  const base = { nombre: "UAT MD06", cif: "UATN-MD06" };
  const [ea, eb] = await Promise.all([
    llamar(
      reg,
      page.request.put(`${RUTA}/${id}`, {
        data: { ...base, direccion: "Calle A", cp: "11111", ciudad: "Ciudad A" },
      }),
      "PUT A",
    ),
    llamar(
      reg,
      page.request.put(`${RUTA}/${id}`, {
        data: { ...base, direccion: "Calle B", cp: "22222", ciudad: "Ciudad B" },
      }),
      "PUT B",
    ),
  ]);
  expect([ea.estado, eb.estado]).toEqual([200, 200]);
  const guardada = psql(
    reg,
    `SELECT direccion, cp, ciudad FROM ${T("tbsuministradores")} WHERE idsuministrador = ${id};`,
  ).filas[0];
  expect([
    ["Calle A", "11111", "Ciudad A"],
    ["Calle B", "22222", "Ciudad B"],
  ]).toContainEqual(guardada);
  reg.nota("Baja concurrente con una referencia de HPS sin confirmar (S10)");
  const resumen = vitest(reg, "tests/empresas-escritura.test.ts", "-t", "S10");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^1 passed/);
});

/** Mayor `idcola` de la cola de E2E y las raíces encoladas después, en orden. */
const maxCola = (reg: Registro) =>
  Number(psql(reg, `SELECT coalesce(max(idcola), 0) FROM ${T("tbe2ecola")};`).filas[0]?.[0]);
const encoladas = (reg: Registro, desde: number) =>
  psql(reg, `SELECT idexpediente FROM ${T("tbe2ecola")} WHERE idcola > ${desde} ORDER BY idcola;`)
    .filas.map((f) => Number(f[0]))
    .filter((n) => !Number.isNaN(n));

test(titulo("MD07"), async ({ page }) => {
  const reg = new Registro("MD07");
  await iniciarSesion(page, "tramitadora");
  const cache = () =>
    psql(reg, `SELECT count(*) FROM ${T("tbexpedientesconentidades")};`).filas[0]?.[0];
  const cacheAntes = cache();
  const poner = async (id: number, cuerpo: object, que: string) => {
    const r = await llamar(
      reg,
      page.request.put(`${RUTA}/${id}`, { data: cuerpo }),
      `PUT ${RUTA}/${id} (${que})`,
    );
    expect(r.estado, que).toBe(200);
  };
  const colaDe = async (id: number, cuerpo: object, original: object, que: string) => {
    const desde = maxCola(reg);
    await poner(id, cuerpo, que);
    const nuevas = encoladas(reg, desde);
    await poner(id, original, `${que}: se deja como estaba`);
    return nuevas;
  };
  reg.nota(
    "Renombrar (nombre o solo mayúsculas) exporta por cada expediente enlazado de familias distintas",
  );
  for (const [que, cambio] of [
    ["nombre", { nombre: "UAT emp familia renombrada" }],
    ["solo mayúsculas del nombre", { nombre: "UAT EMP FAMILIA E2E" }],
  ] as const) {
    expect(await colaDe(E.familia, { ...FAMILIA, ...cambio }, FAMILIA, que), que).toEqual([
      99706, 99707,
    ]);
  }
  reg.nota(
    "El nemotécnico no va en el JSON de E2E (solo el nombre de la empresa): entregado lo pendiente, la huella no cambia y no se encola nada",
  );
  entregarPendientes(reg, 99706, 99707);
  for (const [que, cambio] of [
    ["nemotécnico", { nemotecnico: "UATE17B" }],
    ["CIF", { cif: "UATN-MD07" }],
    ["dirección", { direccion: "Otra calle" }],
    ["código postal", { cp: "99999" }],
    ["ciudad", { ciudad: "Lugo" }],
    ["TramitadoraHPS", { tramitadoraHps: "Sí" }],
  ] as const) {
    expect(await colaDe(E.familia, { ...FAMILIA, ...cambio }, FAMILIA, que), que).toEqual([]);
  }
  reg.nota(
    "La empresa de control solo avisa por su propio expediente; una sin expedientes no avisa",
  );
  const control = { nombre: "UAT emp control E2E", cif: "UATE-0018", nemotecnico: "UATE18" };
  expect(
    await colaDe(
      E.control,
      { ...control, nombre: "UAT emp control renombrada" },
      control,
      "control",
    ),
  ).toEqual([99709]);
  expect(
    await colaDe(
      E.editar,
      { ...ORIGINAL, nombre: "UAT emp sin uso renombrada" },
      ORIGINAL,
      "sin uso",
    ),
  ).toEqual([]);
  expect(cache()).toBe(cacheAntes);
  reg.nota("La cola, con los expedientes que enlazó la preparación y los avisos de este caso");
  psql(
    reg,
    `SELECT idcola, idexpediente, tipoorigen, estado FROM ${T("tbe2ecola")} WHERE idexpediente BETWEEN 99701 AND 99709 ORDER BY idcola;`,
  );
});

test(titulo("MD08"), async () => {
  const reg = new Registro("MD08");
  const resumen = vitest(reg, "tests/empresas-escritura.test.ts", "-t", "falla cerrado");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^3 passed/);
});

test(titulo("MD09"), async () => {
  const reg = new Registro("MD09");
  const claves = psql(
    reg,
    `SELECT conrelid::regclass AS tabla, conname, confdeltype, convalidated, confrelid::regclass AS destino FROM pg_constraint WHERE contype = 'f' AND confrelid = 'expedientes_legacy.tbsuministradores'::regclass AND conrelid::regclass::text IN (${OTRAS.map((t) => `'${t}'`).join(", ")}) ORDER BY 1, 2;`,
  ).filas;
  expect(claves).toHaveLength(10);
  for (const [, , borrado, , destino] of claves) {
    expect(borrado).toBe("a");
    expect(destino).toBe(T("tbsuministradores"));
  }
  expect(claves.filter((c) => c[3] === "f").map((c) => c[1])).toEqual([
    "fk_tbusuarioshistoricos_idempresausuario_tbsuministradores",
  ]);
  expect(
    psql(
      reg,
      "SELECT conname FROM pg_constraint WHERE conname IN ('fk_tbproyectosedicionestbproyectosedicionessuministradores', 'fk_tbjustificacionestbsolicitudes', 'fk_tbresponsablestbsolicitudes');",
    ).filas,
  ).toEqual([]);
  const resumen = vitest(reg, "tests/esquema-legacy-0015.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^5 passed/);
});

test(titulo("MD10"), async ({ page }) => {
  const reg = new Registro("MD10");
  await iniciarSesion(page, "tramitadora");
  const cuerpo = { nombre: "UAT MD10", cif: "UATN-MD10" };
  const alta = await llamar(reg, page.request.post(RUTA, { data: cuerpo }), `POST ${RUTA}`);
  expect(alta.estado).toBe(201);
  const id: number = alta.json().id;
  expect(
    (
      await llamar(
        reg,
        page.request.put(`${RUTA}/${id}`, { data: { ...cuerpo, ciudad: "Lugo" } }),
        `PUT ${RUTA}/${id}`,
      )
    ).estado,
  ).toBe(200);
  expect(
    (await llamar(reg, page.request.delete(`${RUTA}/${id}`), `DELETE ${RUTA}/${id}`)).estado,
  ).toBe(204);
  const rechazada = await llamar(
    reg,
    page.request.delete(`${RUTA}/${E.enExpedientes}`),
    `DELETE ${RUTA}/${E.enExpedientes}`,
  );
  expect(rechazada.estado).toBe(409);
  // El registro se escribe al vuelo: se da un margen a que llegue al fichero.
  await page.waitForTimeout(500);
  const lineas = lineasDeRegistro(reg, "entidad.");
  const de = (accion: string, resultado: string, recurso: string) =>
    lineas.filter((l) => {
      const texto = JSON.stringify(l);
      return texto.includes(`"${accion}"`) && texto.includes(resultado) && texto.includes(recurso);
    });
  expect(de("entidad.create", "success", "empresas").length).toBeGreaterThanOrEqual(1);
  expect(de("entidad.update", "success", `empresas:${id}`).length).toBe(1);
  expect(de("entidad.delete", "success", `empresas:${id}`).length).toBe(1);
  const fallo = de("entidad.delete", "failure", `empresas:${E.enExpedientes}`);
  expect(fallo.length).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(fallo[0])).toContain("409");
  for (const l of lineas) {
    expect(JSON.stringify(l)).not.toContain("UAT MD10");
    expect(JSON.stringify(l)).not.toContain("UATN-MD10");
  }
});

test(titulo("MD11"), async ({ page }) => {
  const reg = new Registro("MD11");
  await iniciarSesion(page, "tramitadora");
  const mismoNemotecnico = () =>
    psql(
      reg,
      `SELECT count(*) FROM ${T("tbsuministradores")} WHERE lower(nemotecnico) = lower('UATN-MD11');`,
    ).filas;
  const altas = await Promise.all(
    ["A", "B", "C", "D"].map((letra) =>
      llamar(
        reg,
        page.request.post(RUTA, {
          data: {
            nombre: `UAT MD11 ${letra}`,
            cif: `UATN-MD11-${letra}`,
            nemotecnico: "UATN-MD11",
          },
        }),
        `POST ${letra}`,
      ),
    ),
  );
  expect(altas.map((a) => a.estado).sort()).toEqual([201, 409, 409, 409]);
  for (const perdedora of altas.filter((a) => a.estado === 409)) {
    expect(perdedora.json().error).toBe("Ese Nemotécnico de Suministrador ya está registrado");
  }
  expect(mismoNemotecnico()).toEqual([["1"]]);
  const ids: number[] = [];
  for (const letra of ["X", "Y"]) {
    const nueva = await llamar(
      reg,
      page.request.post(RUTA, { data: { nombre: `UAT MD11 ${letra}`, cif: `UATN-MD11-${letra}` } }),
      `POST ${letra} (sin nemotécnico)`,
    );
    expect(nueva.estado).toBe(201);
    ids.push(nueva.json().id);
  }
  const [ex, ey] = await Promise.all(
    ids.map((id, i) =>
      llamar(
        reg,
        page.request.put(`${RUTA}/${id}`, {
          data: {
            nombre: `UAT MD11 ${i ? "Y" : "X"}`,
            cif: `UATN-MD11-${i ? "Y" : "X"}`,
            nemotecnico: i ? "uatn-md11-ed" : "UATN-MD11-ED",
          },
        }),
        `PUT ${id}`,
      ),
    ),
  );
  expect([ex?.estado, ey?.estado].sort()).toEqual([200, 409]);
  expect([ex, ey].find((r) => r?.estado === 409)?.json().error).toBe(
    "Ese Nemotécnico de Suministrador ya está registrado",
  );
  expect(
    psql(
      reg,
      `SELECT count(*) FROM ${T("tbsuministradores")} WHERE lower(nemotecnico) = 'uatn-md11-ed';`,
    ).filas,
  ).toEqual([["1"]]);
});

test(titulo("MD12"), async ({ page }) => {
  const reg = new Registro("MD12");
  await iniciarSesion(page, "tramitadora");
  const ultimosCambios = () =>
    psql(reg, `SELECT count(*) FROM ${T("tbultimocambio")} WHERE idexpediente IN (99722, 99723);`)
      .filas[0]?.[0];
  reg.nota(
    "Antes de nada: 99722 está enlazado a E2E, 99723 no, y las dos usan la empresa 99700025",
  );
  expect(
    psql(
      reg,
      `SELECT x.idexpediente, e.ordinale2e FROM ${T("tbexpedientessuministradores")} x JOIN ${T("tbexpedientes")} e ON e.idexpediente = x.idexpediente WHERE x.idsuministrador = 99700025 ORDER BY 1;`,
    ).filas,
  ).toEqual([
    ["99722", "5924"],
    ["99723", ""],
  ]);
  const desde = maxCola(reg);
  const sinCambios = ultimosCambios();

  reg.nota(
    "1. «Ver detalle» de la ficha del 99722: renombrar la empresa con el formulario es la misma edición de Entidades",
  );
  await page.goto("/expedientes/99722?pestana=suministradores");
  await page.locator(".fi-nodo", { hasText: "UAT emp ficha E2E" }).first().click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nombre").fill("UAT emp ficha E2E renombrada");
  await dlg.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator(".fs-live")).toContainText(
    "Empresa «UAT emp ficha E2E renombrada» guardada.",
  );
  expect(
    psql(reg, `SELECT nombre FROM ${T("tbsuministradores")} WHERE idsuministrador = 99700025;`)
      .filas,
  ).toEqual([["UAT emp ficha E2E renombrada"]]);

  reg.nota(
    "2. Aviso a E2E por familia solo del expediente enlazado y sin último cambio (el legacy no lo registra al editar una empresa)",
  );
  expect(encoladas(reg, desde)).toEqual([99722]);
  expect(ultimosCambios()).toBe(sinCambios);
  psql(
    reg,
    `SELECT idcola, idexpediente, tipoorigen, estado FROM ${T("tbe2ecola")} WHERE idcola > ${desde} ORDER BY idcola;`,
  );

  reg.nota("3. Se deja la empresa como estaba");
  const vuelta = await llamar(
    reg,
    page.request.put(`${RUTA}/99700025`, {
      data: { nombre: "UAT emp ficha E2E", cif: "UATE-0025", nemotecnico: "UATE25" },
    }),
    "PUT /api/entidades/empresas/99700025",
  );
  expect(vuelta.estado).toBe(200);
});

test(titulo("MD13"), async ({ page, browser }) => {
  const reg = new Registro("MD13");
  const anonima = await pagina(browser);
  const tecnica = await sesion(browser, "tecnico");
  await iniciarSesion(page, "tramitadora");
  const DETALLE = "/api/suministradores";

  reg.nota("1. Quien tramita lee todos los campos del formulario de la empresa");
  const tramitadora = await llamar(
    reg,
    page.request.get(`${DETALLE}/99700023`),
    `GET ${DETALLE}/99700023`,
  );
  expect(tramitadora.estado).toBe(200);
  expect(tramitadora.json()).toEqual({
    id: 99700023,
    nombre: "UAT emp ficha detalle",
    cif: "UATE-0023",
    nemotecnico: "UATE23",
    direccion: "Calle Ficticia 23",
    cp: "45001",
    ciudad: "Toledo",
    tramitadoraHps: "Sí",
    descripcion: "Descripción ficha",
  });

  reg.nota(
    "2. El técnico también lo lee (el legacy abre «Ver detalle» a cualquiera), pero no entra en el Gestor de entidades (S5)",
  );
  const tecnico = await llamar(
    reg,
    tecnica.request.get(`${DETALLE}/99700023`),
    `GET ${DETALLE}/99700023 (técnico)`,
  );
  expect(tecnico.estado).toBe(200);
  expect(tecnico.json()).toEqual(tramitadora.json());
  const gestor = await llamar(reg, tecnica.request.get(RUTA), `GET ${RUTA} (técnico)`);
  expect(gestor.estado).toBe(403);
  expect(gestor.json().error).toBe(
    "Solo las personas tramitadoras pueden consultar las entidades.",
  );

  reg.nota("3. Sin sesión, una empresa que no existe y un id que no es un entero positivo");
  const sinSesion = await llamar(
    reg,
    anonima.request.get(`${DETALLE}/99700023`),
    `GET ${DETALLE}/99700023 (sin sesión)`,
  );
  expect(sinSesion.estado).toBe(401);
  const noExiste = await llamar(
    reg,
    page.request.get(`${DETALLE}/99799999`),
    `GET ${DETALLE}/99799999`,
  );
  expect(noExiste.estado).toBe(404);
  expect(noExiste.json().error).toBe("No se ha encontrado ese registro.");
  for (const id of ["0", "-1", "abc"]) {
    const mala = await llamar(reg, page.request.get(`${DETALLE}/${id}`), `GET ${DETALLE}/${id}`);
    expect(mala.estado, id).toBe(400);
    expect(mala.json().error).toBe("Parámetros no válidos: id.");
  }

  reg.nota("4. La lectura no escribe nada");
  const antes = huella(reg);
  await llamar(reg, page.request.get(`${DETALLE}/99700023`), `GET ${DETALLE}/99700023`);
  await llamar(
    reg,
    tecnica.request.get(`${DETALLE}/99700023`),
    `GET ${DETALLE}/99700023 (técnico)`,
  );
  expect(huella(reg)).toBe(antes);

  reg.nota("5. Las pruebas de Vitest del detalle");
  const resumen = vitest(reg, "tests/suministradores.test.ts");
  reg.nota(`Resumen de Vitest: ${resumen}`);
  expect(resumen).toMatch(/^\d+ passed/);
  expect(resumen).not.toMatch(/failed/);
});
