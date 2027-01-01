import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ADMIN, type Entorno, levantar, type Peticion, VISITANTE } from "./entorno.js";

/** Lo mismo que `recorrido.test.ts`, con la imagen real de Expedientes en lugar de una aplicación mínima. */
const EXPEDIENTES = 19;
const CONDOR = 23;
const NINGUNO = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: false,
  EsUsuarioCalidadAvisos: false,
};
type Persona = { id: number; correo: string; nombre: string; clave: string; cookie: string };

let e: Entorno;
let admin = "";
let administra: Persona;
let consulta: Persona;
let ajena: Persona;
const tokensCreados: string[] = [];

beforeAll(async () => {
  e = await levantar("expedientes", { conTokens: true });
  admin = await entrar(ADMIN.correo, ADMIN.clave);
  const de = (idAplicacion: number, permiso: Partial<typeof NINGUNO>) => [
    { idAplicacion, permisos: { ...NINGUNO, ...permiso } },
  ];
  administra = await registrar("Administra", de(EXPEDIENTES, { EsUsuarioAdministrador: true }));
  consulta = await registrar("Consulta", de(EXPEDIENTES, { EsUsuarioTecnico: true }));
  ajena = await registrar("Ajena", de(CONDOR, { EsUsuarioAdministrador: true }));
});
afterAll(() => e?.parar());

async function entrar(email: string, password: string) {
  const r = await e.ir("/api/auth/login", { metodo: "POST", cuerpo: { email, password } });
  expect(r.estado).toBe(204);
  return (r.cabeceras["set-cookie"]?.[0] ?? "").split(";")[0] ?? "";
}
const con = (cookie: string, ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
  e.ir(ruta, { ...resto, cabeceras: { Cookie: cookie, ...cabeceras } });
async function administrar(ruta: string, cuerpo?: unknown) {
  const r = await con(admin, ruta, { metodo: "POST", cuerpo });
  expect(r.estado, `${ruta}: ${r.texto}`).toBeLessThan(300);
  return r.texto ? JSON.parse(r.texto) : undefined;
}
async function registrar(nombre: string, permisos: unknown): Promise<Persona> {
  const correo = `${nombre.toLowerCase()}.${randomBytes(6).toString("hex")}@ejemplo.invalid`;
  const clave = `clave-${randomBytes(8).toString("hex")}`;
  const unico = correo.split("@")[0];
  const { id } = await administrar("/api/admin/personas", {
    correo,
    nombre,
    matricula: unico,
    usuarioRed: unico,
    permisos,
  });
  const { token } = await administrar(`/api/admin/personas/${id}/enlace`);
  const uso = await e.ir("/api/acceso", { metodo: "POST", cuerpo: { token, password: clave } });
  expect(uso.estado).toBe(204);
  return { id, correo, nombre, clave, cookie: await entrar(correo, clave) };
}

const yo = async (cookie: string) => {
  const r = await con(cookie, "/expedientes/api/me");
  expect(r.estado, r.texto).toBe(200);
  return JSON.parse(r.texto);
};
/** Un alta sencilla, con un nombre distinto cada vez: repetido da 409. */
const escribir = async (cookie: string, cabeceras: Peticion["cabeceras"] = {}) =>
  (
    await con(cookie, "/expedientes/api/entidades/ejercitos", {
      metodo: "POST",
      cuerpo: { nombre: `Prueba ${randomBytes(6).toString("hex")}`, descripcion: "" },
      cabeceras,
    })
  ).estado;
const CONFIRMAR = { "X-Confirmar-Actuar": "1" };

it("sin servicios comunes instalados, lo que pregunta el menú de la Lanzadera da 404", async () => {
  for (const ruta of ["/desarrollo/api/me", "/desarrollo/api/catalogos"]) {
    expect((await con(admin, ruta)).estado, ruta).toBe(404);
  }
  expect((await con(admin, "/api/me")).estado).toBe(200);
});

it("sin sesión no se entra, y el acceso propio de Expedientes ya no existe", async () => {
  expect((await e.ir("/expedientes/api/me")).estado).toBe(401);
  const login = await con(administra.cookie, "/expedientes/api/auth/login", {
    metodo: "POST",
    cuerpo: { email: administra.correo, password: administra.clave },
  });
  expect(login.estado).toBe(404);
});

it("quien administra Expedientes entra sin otra contraseña y puede escribir", async () => {
  expect(await yo(administra.cookie)).toMatchObject({
    usuario: { nombre: administra.nombre },
    perfil: "Tramitación",
    esAdmin: false,
    suplantacion: null,
    porLanzadera: true,
  });
  expect(await escribir(administra.cookie)).toBe(201);
});

it("quien solo tiene otro permiso consulta y no escribe", async () => {
  expect(await yo(consulta.cookie)).toMatchObject({ perfil: "Consulta", esAdmin: false });
  expect(await escribir(consulta.cookie)).toBe(403);
});

it("quien no tiene permiso en Expedientes no llega a entrar", async () => {
  expect((await con(ajena.cookie, "/expedientes/api/me")).estado).toBe(403);
  expect(await escribir(ajena.cookie)).toBe(403);
});

it("la persona administradora general tramita y administra, sin permiso propio", async () => {
  expect(await yo(admin)).toMatchObject({
    usuario: { nombre: "Administrador de pruebas" },
    perfil: "Tramitación",
    esAdmin: true,
  });
  expect(await escribir(admin)).toBe(201);
});

it("el pase que ponga el navegador no cuenta", async () => {
  const r = await con(consulta.cookie, "/expedientes/api/me", {
    cabeceras: { "x-lanzadera-pase": "a.b.c" },
  });
  expect(JSON.parse(r.texto)).toMatchObject({ usuario: { nombre: consulta.nombre } });
});

it("«ver como» no escribe; «actuar como» escribe si se confirma, y constan las dos personas", async () => {
  const motivo = "Comprobar Expedientes";
  await administrar("/api/suplantacion", { sujetoId: administra.id, motivo, minutos: 15 });
  expect(await yo(admin)).toMatchObject({
    usuario: { nombre: administra.nombre },
    perfil: "Tramitación",
    esAdmin: false,
    suplantacion: {
      actor: { nombre: "Administrador de pruebas" },
      sujeto: { nombre: administra.nombre },
      modo: "ver",
    },
  });
  expect(await escribir(admin, CONFIRMAR)).toBe(403);

  await administrar("/api/suplantacion/actuar", { motivo });
  expect(await escribir(admin)).toBe(428);
  expect(await escribir(admin, CONFIRMAR)).toBe(201);
  const filas = e.psql(
    `select a.nombre, s.nombre, x.resultado, x.ip from expedientes.auditoria x
      join expedientes.usuarios a on a.id = x.actor_id join expedientes.usuarios s on s.id = x.sujeto_id
      where x.metodo = 'POST' and x.resultado = 201`,
    "aplicacion",
  );
  expect(filas.split("\n").map((f) => f.trim())).toEqual([
    // La dirección es la de la persona, no la de la puerta ni la del proxy de fuera.
    `Administrador de pruebas|${administra.nombre}|201|${VISITANTE}`,
  ]);
  const avisos = JSON.parse((await con(administra.cookie, "/expedientes/api/avisos")).texto);
  expect(avisos.noLeidos).toBe(1);
  expect(avisos.avisos[0].texto).toMatch(/^Administrador de pruebas /);

  await administrar("/api/suplantacion/salir");
  expect(await escribir(admin, CONFIRMAR)).toBe(403);
  expect(await yo(admin)).toMatchObject({ esAdmin: true, suplantacion: null });
});

it("la web se abre en /expedientes/, con sus ficheros, y sin sesión lleva al acceso y vuelve", async () => {
  const NAVEGAR = { "Sec-Fetch-Mode": "navigate", Accept: "text/html" };
  const pagina = await con(administra.cookie, "/expedientes/", { cabeceras: NAVEGAR });
  expect(pagina.estado).toBe(200);
  expect(pagina.texto).toContain("<title>Expedientes</title>");
  const ficheros = [...pagina.texto.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(ficheros.some((f) => f.endsWith(".js"))).toBe(true);
  for (const fichero of ficheros) {
    expect(fichero).toMatch(/^\/expedientes\//);
    const r = await con(administra.cookie, fichero);
    expect(r.estado, fichero).toBe(200);
    expect(r.cabeceras["content-type"], fichero).not.toContain("text/html");
  }
  // Una ruta de dentro, como al recargar o al abrir un enlace guardado.
  const dentro = await con(administra.cookie, "/expedientes/expedientes/900", {
    cabeceras: NAVEGAR,
  });
  expect(dentro.estado).toBe(200);
  expect(dentro.texto).toContain("<title>Expedientes</title>");

  const sinSesion = await e.ir("/expedientes/expedientes/900?a=1", { cabeceras: NAVEGAR });
  expect(sinSesion.estado).toBe(302);
  expect(sinSesion.cabeceras.location).toMatch(/\/\?volver=\/expedientes\/expedientes\/900\?a=1$/);
});

it("un anexo del máximo entra y sale intacto, y uno mayor recibe siempre el 413 de Expedientes", async () => {
  e.psql(
    `insert into expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion)
      values (900, 'Expediente de prueba', 'ANX/900', '2025-01-01 08:00:00', '1')`,
    "aplicacion",
  );
  const anexos = "/expedientes/api/expedientes/900/anexos";
  const contenido = randomBytes(50 * 1024 * 1024);
  const alta = await con(administra.cookie, `${anexos}?nombre=grande.pdf`, {
    metodo: "POST",
    cuerpo: contenido,
  });
  expect(alta.estado, alta.texto).toBe(201);
  const bajada = await con(administra.cookie, `${anexos}/${JSON.parse(alta.texto).id}`);
  expect(bajada.estado).toBe(200);
  expect(bajada.octetos.equals(contenido)).toBe(true);

  // Varias veces: si la aplicación cortase sin leer el resto, la puerta daría a veces un 502.
  const mayor = Buffer.alloc(50 * 1024 * 1024 + 1);
  for (let i = 0; i < 20; i += 1) {
    const r = await con(administra.cookie, `${anexos}?nombre=mayor.pdf`, {
      metodo: "POST",
      cuerpo: mayor,
    });
    expect(r.estado).toBe(413);
    expect(JSON.parse(r.texto).error).toBeTruthy();
  }
  const lista = JSON.parse((await con(administra.cookie, anexos)).texto);
  expect(lista.anexos.map((a: { nombre: string }) => a.nombre)).toEqual(["grande.pdf"]);

  const ajeno = await con(consulta.cookie, `${anexos}?nombre=otro.pdf`, {
    metodo: "POST",
    cuerpo: Buffer.from("x"),
  });
  expect(ajeno.estado).toBe(403);
});

it("con la dirección completa en la línea de petición tampoco se entra sin sesión", async () => {
  const lista = "/expedientes/api/expedientes";
  // `request` de Node escribe la ruta tal cual: fetch la normalizaría.
  for (const origen of [
    "http://lanzadera.invalid",
    "http://otro.invalid",
    "https://otro.invalid:8443",
  ]) {
    const r = await e.ir(`${origen}${lista}`);
    expect(r.estado, origen).toBe(401);
    expect(r.texto).not.toContain("Expediente de prueba");
    expect((await con(ajena.cookie, `${origen}${lista}`)).estado, origen).toBe(403);
    // Con permiso, lo mismo que por la ruta normal: la petición sí llega a la aplicación.
    const normal = await con(administra.cookie, lista);
    expect(normal.estado).toBe(200);
    expect(normal.texto).toContain("Expediente de prueba");
    expect((await con(administra.cookie, `${origen}${lista}`)).texto).toBe(normal.texto);
  }
});

it("sin Sec-Fetch-Site, una escritura pasa con el Origin de la web y se rechaza con otro esquema, otro sitio o ninguno", async () => {
  const WEB = "https://lanzadera.invalid";
  // Como un navegador que no manda `Sec-Fetch-Site`: queda el `Origin`, o nada.
  const sinSitio = (origin?: string) => ({ "Sec-Fetch-Site": undefined, Origin: origin });
  const enlaces = () => e.psql("select count(*) from lanzadera.enlaces_acceso");
  const enlace = async (cabeceras: Peticion["cabeceras"]) =>
    (await con(admin, `/api/admin/personas/${consulta.id}/enlace`, { metodo: "POST", cabeceras }))
      .estado;
  const casos: [string, (c: Peticion["cabeceras"]) => Promise<number>][] = [
    ["Lanzadera", enlace],
    ["Expedientes", (c) => escribir(administra.cookie, c)],
  ];
  for (const [aplicacion, escribirCon] of casos) {
    const antes = enlaces();
    expect(await escribirCon(sinSitio(WEB)), `${aplicacion}: Origin de la web`).toBe(201);
    const tras = enlaces();
    for (const [motivo, cabeceras] of [
      ["Origin con otro esquema", sinSitio("http://lanzadera.invalid")],
      ["Origin de otro sitio", sinSitio("https://otro.invalid")],
      ["Origin con otro puerto", sinSitio(`${WEB}:8443`)],
      ["ni Origin ni Sec-Fetch-Site", sinSitio()],
    ] as const) {
      expect(await escribirCon(cabeceras), `${aplicacion}: ${motivo}`).toBe(403);
    }
    // Lo rechazado no deja nada: de la Lanzadera, ni una fila más que la de la escritura que pasó.
    expect(enlaces()).toBe(aplicacion === "Lanzadera" ? String(Number(antes) + 1) : tras);
  }
});

it("con token personal de solo lectura, la puerta da pase v2 a Expedientes, filtra /api/ordenes y bloquea escrituras y ámbitos no concedidos", async () => {
  const crear = await con(admin, "/api/tokens", {
    metodo: "POST",
    cuerpo: {
      nombre: "Asistente Expedientes",
      dias: 30,
      ambitos: ["expedientes.expedientes:leer", "expedientes.tareas:leer"],
      contrasena: ADMIN.clave,
    },
  });
  expect(crear.estado, crear.texto).toBe(201);
  const { valor } = JSON.parse(crear.texto) as { id: number; valor: string };
  tokensCreados.push(valor);
  const conToken = (ruta: string, resto: Peticion = {}) =>
    e.ir(ruta, { ...resto, cabeceras: { Authorization: `Bearer ${valor}`, ...resto.cabeceras } });

  const yoToken = await conToken("/api/token/yo");
  expect(yoToken.estado, yoToken.texto).toBe(200);
  expect(JSON.parse(yoToken.texto).aplicaciones).toEqual([
    { clave: "expedientes", nombre: "Expedientes", base: "/expedientes/" },
  ]);

  const ordenesRes = await conToken("/expedientes/api/ordenes");
  expect(ordenesRes.estado, ordenesRes.texto).toBe(200);
  const { ordenes } = JSON.parse(ordenesRes.texto) as {
    ordenes: { nombre: string; parte: string; metodo: string }[];
  };
  expect(ordenes.map((o) => o.nombre)).toEqual(
    expect.arrayContaining(["listar-expedientes", "ver-tareas"]),
  );
  expect(ordenes.every((o) => o.metodo === "GET")).toBe(true);
  expect(ordenes.every((o) => o.parte === "expedientes" || o.parte === "tareas")).toBe(true);

  expect((await conToken("/expedientes/api/expedientes")).estado).toBe(200);

  // Sin el ámbito expedientes.suministradores:leer se rechaza con 403 token_sin_ambito.
  const sinAmbito = await conToken("/expedientes/api/suministradores");
  expect(sinAmbito.estado, sinAmbito.texto).toBe(403);
  expect(JSON.parse(sinAmbito.texto).codigo).toBe("token_sin_ambito");

  // Una escritura en Expedientes con token se rechaza con 403.
  const escritura = await conToken("/expedientes/api/entidades/ejercitos", {
    metodo: "POST",
    cuerpo: { nombre: `Token ${randomBytes(6).toString("hex")}`, descripcion: "" },
  });
  expect(escritura.estado, escritura.texto).toBe(403);
});

it("al salir de la Lanzadera se sale también de Expedientes", async () => {
  const salida = await con(consulta.cookie, "/api/auth/logout", { metodo: "POST" });
  expect(salida.estado).toBe(204);
  expect((await con(consulta.cookie, "/expedientes/api/me")).estado).toBe(401);
});

it("ningún registro lleva pases, cookies, claves ni correos", () => {
  const texto = e.registros();
  // La plantilla de la ruta, que escribe la aplicación; la dirección recibida no la escribe nadie.
  expect(texto).toContain("/api/entidades/:clave");
  expect(texto).not.toContain("/api/entidades/ejercitos");
  expect(texto).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./);
  const sesion = (cookie: string) => decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0];
  for (const dato of [
    ...[...e.secretos, ADMIN.correo, sesion(admin), ...tokensCreados],
    ...[administra, consulta, ajena].flatMap((p) => [p.correo, p.clave, sesion(p.cookie)]),
  ]) {
    expect(dato).toBeTruthy();
    expect(texto.includes(dato ?? "")).toBe(false);
  }
});
