import { expect, iniciarSesion, test, titulo } from "./ayudas";
import { aplicarPreparacion, psql, Registro, vitest } from "./desarrollo";

/*
 * Alta de un usuario técnico desde la ficha, casos de desarrollo (EXP-104, D13-D16): lo que queda escrito en las dos
 * tablas de la Lanzadera y en la auditoría, sin interfaz. La preparación crea los usuarios que necesitan
 * (uat/datos/preparacion-ficha-tecnico.sql, idempotente).
 */

test.setTimeout(600_000);
test.beforeAll(() => {
  aplicarPreparacion("preparacion-ficha-tecnico.sql");
});

const U = "lanzadera_legacy.tbusuariosaplicaciones";
const P = "lanzadera_legacy.tbusuariosaplicacionespermisos";
const RUTA = "/api/usuarios-tecnicos";
const IP = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;

test(titulo("D13"), async ({ page }) => {
  const reg = new Registro("D13");
  const horaMadrid = () =>
    psql(reg, "SELECT to_char(now() AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD HH24:MI');")
      .filas[0]?.[0] as string;
  reg.nota("Paso 1: hora de Madrid antes del alta");
  const horaAntes = horaMadrid();
  await iniciarSesion(page, "tramitadora");
  const cuerpo = {
    nombre: "  Uat D13 Técnico  ",
    correo: "  UAT.D13@Telefonica.COM ",
    matricula: " UAT-D13 ",
  };

  reg.nota("Paso 2: POST /api/usuarios-tecnicos como tramitadora");
  const alta = await page.request.post(RUTA, { data: cuerpo });
  const json = (await alta.json()) as { id: number; creado: boolean; matriculaAsignada: null };
  reg.literal(`POST ${RUTA} -> ${alta.status()}`, JSON.stringify(json));
  expect(alta.status()).toBe(201);
  expect(json).toEqual({ id: json.id, creado: true, matriculaAsignada: null });

  reg.nota("Paso 3: la fila del usuario y su permiso (y la hora de Madrid después del alta)");
  const horaDespues = horaMadrid();
  const usuario = psql(
    reg,
    `SELECT id, correousuario, nombre, usuariored, matricula, to_char(fechaalta, 'YYYY-MM-DD HH24:MI') AS alta, activado, esadministrador, usuarioimborrable, passwordnuncacaduca, mantenerlanzaderaabierta, tienequecambiarlacontrasenia, permisosasignados, paratareasprogramadas, observaciones, coalesce(password, 'NULL') AS password, coalesce(telefono, 'NULL') AS telefono, coalesce(movil, 'NULL') AS movil, coalesce(fechabaja::text, 'NULL') AS fechabaja FROM ${U} WHERE lower(correousuario) = 'uat.d13@telefonica.com';`,
  ).filas;
  expect(usuario).toEqual([
    [
      String(json.id),
      "uat.d13@telefonica.com",
      "Uat D13 Técnico",
      "UAT-D13",
      "UAT-D13",
      expect.stringMatching(new RegExp(`^(${horaAntes}|${horaDespues})$`)),
      "-1",
      "No",
      "0",
      "0",
      "0",
      "-1",
      "0",
      "0",
      "Usuario dado de alta desde Expedientes por Tramitadora 01",
      "NULL",
      "NULL",
      "NULL",
      "NULL",
    ],
  ]);
  expect(json.id).toBeGreaterThan(880007);
  expect(
    psql(reg, `SELECT * FROM ${P} WHERE correousuario = 'uat.d13@telefonica.com';`).filas,
  ).toEqual([["uat.d13@telefonica.com", "19", "No", "No", "No", "No", "Sí", "No", "No"]]);

  reg.nota("Paso 4: la auditoría de la web lleva la IP");
  const auditoria = psql(
    reg,
    "SELECT metodo, ruta, ip, resultado, detalle->>'operacion' AS operacion, detalle->>'resultado' AS resultado_alta, detalle->>'idUsuario' AS id_usuario FROM expedientes.auditoria WHERE detalle ? 'operacion' ORDER BY id DESC LIMIT 1;",
  ).filas[0] as string[];
  expect(auditoria[0]).toBe("POST");
  expect(auditoria[1]).toBe(RUTA);
  expect(auditoria[2]).toMatch(IP);
  expect(auditoria.slice(3)).toEqual(["201", "alta_usuario_tecnico", "alta", String(json.id)]);

  reg.nota("Paso 5: repetir el alta no duplica nada");
  const repetida = await page.request.post(RUTA, { data: cuerpo });
  reg.literal(`POST ${RUTA} -> ${repetida.status()}`, await repetida.text());
  expect(repetida.status()).toBe(200);
  expect(await repetida.json()).toEqual({ id: json.id, creado: false, matriculaAsignada: null });
  expect(
    psql(
      reg,
      `SELECT (SELECT count(*) FROM ${U} WHERE lower(correousuario) = 'uat.d13@telefonica.com') AS usuarios, (SELECT count(*) FROM ${P} WHERE correousuario = 'uat.d13@telefonica.com') AS permisos;`,
    ).filas,
  ).toEqual([["1", "1"]]);
});

test(titulo("D14"), async ({ page }) => {
  const reg = new Registro("D14");
  const huellaUsuarios = `SELECT md5(string_agg(u::text, ',' ORDER BY u.id)) FROM ${U} u;`;
  const permisos = (correo: string) =>
    psql(
      reg,
      `SELECT idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos FROM ${P} WHERE correousuario = '${correo}' ORDER BY idaplicacion;`,
    ).filas;
  const xmin = () =>
    psql(reg, `SELECT xmin::text FROM ${P} WHERE correousuario = 'uat.tecnica@telefonica.com';`)
      .filas;

  reg.nota("Paso 1: huella de la tabla de usuarios y xmin del permiso ya dado");
  const antesUsuarios = psql(reg, huellaUsuarios).filas;
  const antesXmin = xmin();
  expect(permisos("uat.sinpermiso@telefonica.com")).toEqual([]);
  expect(permisos("uat.banderas@telefonica.com")).toEqual([
    ["19", "Sí", "Sí", "No", "Sí", "No", "Sí", "Sí"],
    ["20", "No", "No", "No", "No", "No", "No", "No"],
  ]);

  reg.nota("Paso 2: POST con el correo de cada una");
  await iniciarSesion(page, "tramitadora3");
  for (const correo of [
    "uat.sinpermiso@telefonica.com",
    "uat.banderas@telefonica.com",
    "uat.tecnica@telefonica.com",
  ]) {
    const res = await page.request.post(RUTA, { data: { nombre: "Quien sea", correo } });
    reg.literal(`POST ${RUTA} (${correo}) -> ${res.status()}`, await res.text());
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { creado: boolean }).creado).toBe(false);
  }

  reg.nota("Paso 3: los permisos y la huella");
  expect(permisos("uat.sinpermiso@telefonica.com")).toEqual([
    ["19", "No", "No", "No", "No", "Sí", "No", "No"],
  ]);
  expect(permisos("uat.banderas@telefonica.com")).toEqual([
    ["19", "Sí", "Sí", "No", "Sí", "Sí", "Sí", "Sí"],
    ["20", "No", "No", "No", "No", "No", "No", "No"],
  ]);
  expect(psql(reg, huellaUsuarios).filas).toEqual(antesUsuarios);
  expect(xmin()).toEqual(antesXmin);
});

test(titulo("D15"), async ({ page }) => {
  const reg = new Registro("D15");
  const huella = `SELECT (SELECT md5(string_agg(u::text, ',' ORDER BY u.id)) FROM ${U} u) AS usuarios, (SELECT md5(string_agg(p::text, ',' ORDER BY p.correousuario, p.idaplicacion)) FROM ${P} p) AS permisos, (SELECT count(*) FROM expedientes.auditoria WHERE detalle ? 'operacion') AS altas;`;
  const buena = {
    nombre: "Uat D15 Rechazada",
    correo: "uat.d15@telefonica.com",
    matricula: "UAT-D15",
  };
  const lanzar = async (
    cliente: typeof page.request,
    etiqueta: string,
    cuerpo: object,
    estado: number,
    mensaje: string,
  ) => {
    const res = await cliente.post(RUTA, { data: cuerpo });
    const texto = await res.text();
    reg.literal(`${etiqueta}: POST ${RUTA} -> ${res.status()}`, texto);
    expect(res.status(), etiqueta).toBe(estado);
    expect(((JSON.parse(texto) as { error?: string }).error ?? "").trim(), etiqueta).toBe(mensaje);
  };
  const consulta = async (cliente: typeof page.request, etiqueta: string, estado: number) => {
    const res = await cliente.get(`${RUTA}/existente?correo=uat.existente@telefonica.com`);
    reg.literal(`${etiqueta}: GET ${RUTA}/existente -> ${res.status()}`, await res.text());
    expect(res.status(), etiqueta).toBe(estado);
  };
  const SIN_SESION = "Sesión no iniciada.";
  const SOLO_TRAMITADORAS = "Solo las personas tramitadoras pueden dar de alta usuarios técnicos.";

  reg.nota("Paso 1: huella de las dos tablas y de la auditoría de altas");
  const antes = psql(reg, huella).filas;

  reg.nota("Paso 2: sin sesión");
  await lanzar(page.request, "Sin sesión", buena, 401, SIN_SESION);
  await consulta(page.request, "Sin sesión", 401);

  reg.nota("Paso 3: con sesión de técnico");
  await iniciarSesion(page, "tecnico");
  await lanzar(page.request, "Técnico", buena, 403, SOLO_TRAMITADORAS);
  await consulta(page.request, "Técnico", 403);

  reg.nota("Paso 4: la administradora en «Ver como» Tramitadora 01");
  await page.context().clearCookies();
  await iniciarSesion(page, "admin");
  const tramitadora1 = Number(
    psql(reg, "SELECT id FROM expedientes.usuarios WHERE email = 'tramitadora01@ejemplo.invalid';")
      .filas[0]?.[0],
  );
  const inicio = await page.request.post("/api/suplantacion", {
    data: { sujetoId: tramitadora1, motivo: "Prueba UAT D15", minutos: 15 },
  });
  expect(inicio.status()).toBe(201);
  await lanzar(
    page.request,
    "Ver como",
    buena,
    403,
    "Solo lectura: estás viendo como otra persona",
  );
  expect((await page.request.post("/api/suplantacion/salir")).status()).toBe(200);

  reg.nota("Paso 5: la tramitadora, con lo que el helper rechaza");
  await page.context().clearCookies();
  await iniciarSesion(page, "tramitadora4");
  const casos: [string, object, number, string][] = [
    ["Nombre vacío", { ...buena, nombre: "" }, 400, "Ha de indicar el nombre"],
    ["Correo vacío", { ...buena, correo: "" }, 400, "Ha de indicar el correo"],
    [
      "Otro dominio",
      { ...buena, correo: "alguien@otro.example" },
      400,
      "Ha de indicar el correo con formato válido",
    ],
    [
      "Nombre repetido",
      { ...buena, nombre: "Uat Técnica Repetida" },
      409,
      "Ya existe en la base de datos un nombre idéntico",
    ],
    [
      "Matrícula repetida",
      { ...buena, matricula: "UAT-REP" },
      409,
      "Ya existe en la base de datos una Matricula idéntica",
    ],
    [
      "Usuario de red repetido",
      { ...buena, matricula: "uat.red.rep" },
      409,
      "Ya existe en la base de datos un Usuario de Red idéntico",
    ],
    [
      "Usuario de baja",
      { nombre: "Quien sea", correo: "uat.baja@telefonica.com" },
      409,
      "El usuario está de baja en la Lanzadera; pida al administrador que lo reactive",
    ],
  ];
  for (const [etiqueta, cuerpo, estado, mensaje] of casos) {
    await lanzar(page.request, etiqueta, cuerpo, estado, mensaje);
  }

  reg.nota("Paso 6: la huella es idéntica");
  expect(psql(reg, huella).filas).toEqual(antes);
});

test(titulo("D16"), async () => {
  const reg = new Registro("D16");
  reg.nota(
    "Paso 1: pruebas de la alta, de la réplica 0017, del bloqueo y del choque con otra aplicación",
  );
  const resumen = vitest(reg, "tests/usuario-tecnico.test.ts", "tests/esquema-legacy-0017.test.ts");
  expect(resumen).toMatch(/^\d+ passed/);
  expect(resumen).not.toContain("failed");
});
