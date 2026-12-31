import { randomBytes } from "node:crypto";
import { crearVerificadorPase } from "@dys/identidad";
import { generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { type Aplicacion, crearAplicacion } from "./aplicacion.js";
import { ADMIN, type Entorno, levantar, type Peticion, VISITANTE } from "./entorno.js";

/*
 * Una persona, de principio a fin: la registran, elige su contraseña, abre una aplicación, pierde el permiso, la ven
 * como otra persona… Los pasos van en orden y cada uno parte de lo que deja el anterior.
 */
const EXPEDIENTES = 19;
const CORREO = `prueba.${randomBytes(8).toString("hex")}@ejemplo.invalid`;
const CLAVE = `clave-${randomBytes(8).toString("hex")}`;
const NOMBRE = "Persona de prueba";
const SEIS = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: true,
  EsUsuarioCalidadAvisos: false,
};

let e: Entorno;
/** En `/desarrollo/`, con la clave `servicios-comunes`. */
let app: Aplicacion;
let expedientes: Aplicacion;
let admin = "";
let persona = "";
let personaId = 0;
let paseViejo = "";

beforeAll(async () => {
  e = await levantar(async (jwks) => {
    app = await crearAplicacion(jwks, "servicios-comunes");
    expedientes = await crearAplicacion(jwks, "expedientes");
    return { comunes: app.puerto, expedientes: expedientes.puerto };
  });
});
afterAll(async () => {
  e?.parar();
  await app?.cerrar();
  await expedientes?.cerrar();
});
beforeEach(() => {
  app.llegadas.length = 0;
  app.motivos.length = 0;
  expedientes.llegadas.length = 0;
});

const entrar = async (email: string, password: string) => {
  const r = await e.ir("/api/auth/login", { metodo: "POST", cuerpo: { email, password } });
  expect(r.estado).toBe(204);
  const [cookie = ""] = r.cabeceras["set-cookie"] ?? [];
  expect(cookie).toMatch(/; Secure/);
  return cookie.split(";")[0] ?? "";
};
const con = (cookie: string, ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
  e.ir(ruta, { ...resto, cabeceras: { Cookie: cookie, ...cabeceras } });
const administrar = async (metodo: string, ruta: string, cuerpo?: unknown) => {
  const r = await con(admin, ruta, { metodo, cuerpo });
  expect(r.estado, `${metodo} ${ruta}: ${r.texto}`).toBeLessThan(300);
  return r.texto ? JSON.parse(r.texto) : undefined;
};
const yo = "/desarrollo/api/yo";
/** Lo que responde la aplicación si se le llama sin pasar por la puerta. */
const directaCon = async (pase: string, destino = app) =>
  (
    await fetch(`http://127.0.0.1:${destino.puerto}/api/yo`, {
      headers: { "x-lanzadera-pase": pase },
    })
  ).status;

it("la registran, elige su contraseña con el enlace y entra", async () => {
  admin = await entrar(ADMIN.correo, ADMIN.clave);
  const alta = await administrar("POST", "/api/admin/personas", {
    correo: CORREO,
    nombre: NOMBRE,
    matricula: "M-0001",
    usuarioRed: "uprueba01",
    permisos: [{ idAplicacion: EXPEDIENTES, permisos: SEIS }],
  });
  personaId = alta.id;
  const { token } = await administrar("POST", `/api/admin/personas/${personaId}/enlace`);
  const uso = await e.ir("/api/acceso", { metodo: "POST", cuerpo: { token, password: CLAVE } });
  expect(uso.estado).toBe(204);
  persona = await entrar(CORREO, CLAVE);
});

it("sin sesión la aplicación no recibe nada: 401, o al inicio de sesión si es una página", async () => {
  expect((await e.ir(yo)).estado).toBe(401);
  const pagina = await e.ir("/desarrollo/tareas?a=1&b=%C3%B1", {
    cabeceras: { "Sec-Fetch-Mode": "navigate", Accept: "text/html" },
  });
  expect(pagina.estado).toBe(302);
  expect(pagina.cabeceras.location).toMatch(/\/\?volver=\/desarrollo\/tareas\?a=1&b=%C3%B1$/);
  expect(app.llegadas).toEqual([]);
});

it("abre la aplicación con su identidad y sus permisos, y la cookie no llega", async () => {
  const r = await con(persona, yo);
  expect(r.estado).toBe(200);
  expect(JSON.parse(r.texto)).toMatchObject({
    nombre: NOMBRE,
    adminGeneral: false,
    permisos: { expedientes: { ...SEIS, EsUsuarioSinAcceso: false } },
  });
  expect(app.llegadas).toEqual([{ metodo: "GET", url: "/api/yo", pase: expect.any(String) }]);
  paseViejo = app.llegadas[0]?.pase ?? "";
});

it("el menú la lleva a /expedientes/, que recibe los siete permisos de esa aplicación y nada más", async () => {
  const { aplicaciones } = JSON.parse((await con(persona, "/api/me")).texto);
  expect(aplicaciones.map((a: { clave: string; url: string }) => [a.clave, a.url])).toEqual([
    ["expedientes", "/expedientes/"],
  ]);
  expect((await e.ir("/expedientes/api/yo")).estado).toBe(401);
  expect(expedientes.llegadas).toEqual([]);

  const r = await con(persona, "/expedientes/api/yo");
  expect(r.estado).toBe(200);
  expect(JSON.parse(r.texto)).toMatchObject({
    nombre: NOMBRE,
    adminGeneral: false,
    permisos: { ...SEIS, EsUsuarioSinAcceso: false },
  });
  expect(expedientes.llegadas).toEqual([
    { metodo: "GET", url: "/api/yo", pase: expect.any(String) },
  ]);
  // El pase de una no abre la otra.
  const suyo = expedientes.llegadas[0]?.pase ?? "";
  expect(await directaCon(suyo, expedientes)).toBe(200);
  expect(await directaCon(suyo)).toBe(401);
  expect(await directaCon(paseViejo, expedientes)).toBe(401);
});

it("un pase caducado no vale, y por la puerta se cambia por uno nuevo", async () => {
  app.adelantarReloj(66_000);
  try {
    expect(await directaCon(paseViejo)).toBe(401);
    expect(app.motivos).toEqual(["caducado"]);
  } finally {
    app.adelantarReloj(0);
  }
  app.llegadas.length = 0;
  const r = await con(persona, yo, { cabeceras: { "x-lanzadera-pase": paseViejo } });
  expect(r.estado).toBe(200);
  expect(app.llegadas[0]?.pase).toBeTruthy();
  expect(app.llegadas[0]?.pase).not.toBe(paseViejo);
});

it("un pase firmado con otra clave, retocado o de otra aplicación no vale", async () => {
  const [cabecera = "", datos = "", firma = ""] = paseViejo.split(".");
  const leer = (t: string) => JSON.parse(Buffer.from(t, "base64url").toString());
  const { privateKey } = await generateKeyPair("ES256");
  const ajeno = await new SignJWT(leer(datos)).setProtectedHeader(leer(cabecera)).sign(privateKey);
  const retocado = Buffer.from(JSON.stringify({ ...leer(datos), admin_general: true })).toString(
    "base64url",
  );
  const deExpedientes = await e.directo("/api/interno/pase", {
    Cookie: persona,
    "X-Puerta-Aplicacion": "expedientes",
    "X-Puerta-Metodo": "GET",
  });
  expect(deExpedientes.estado).toBe(204);
  const otro = String(deExpedientes.cabeceras["x-lanzadera-pase"]);

  for (const pase of [ajeno, `${cabecera}.${retocado}.${firma}`, otro]) {
    expect(await directaCon(pase)).toBe(401);
  }
  // Y al revés: el del tablero no abre Expedientes, que sí acepta el suyo.
  const expedientes = crearVerificadorPase({ jwks: e.jwks(), aud: "expedientes" });
  expect((await expedientes.verificar(otro)).ok).toBe(true);
  app.llegadas.length = 0;
  await con(persona, yo);
  expect((await expedientes.verificar(app.llegadas[0]?.pase ?? "")).ok).toBe(false);
});

it("por la puerta no se llega a la ruta que da los pases", async () => {
  const r = await con(persona, "/api/interno/pase", {
    cabeceras: { "X-Puerta-Aplicacion": "servicios-comunes", "X-Puerta-Metodo": "GET" },
  });
  expect(r.estado).toBe(404);
  expect(r.cabeceras["x-lanzadera-pase"]).toBeUndefined();
});

it("al quitarle el permiso deja de entrar en la siguiente petición, y al devolvérselo vuelve", async () => {
  const ruta = `/api/admin/personas/${personaId}/permisos`;
  const { aplicaciones } = await administrar("GET", ruta);
  const { valores } = aplicaciones.find(
    (a: { idAplicacion: number }) => a.idAplicacion === EXPEDIENTES,
  );
  await administrar("DELETE", `${ruta}/${EXPEDIENTES}`, { anterior: valores });
  expect((await con(persona, yo)).estado).toBe(403);
  expect((await con(persona, "/expedientes/api/yo")).estado).toBe(403);
  expect(app.llegadas).toEqual([]);
  expect(expedientes.llegadas).toEqual([]);
  await administrar("PUT", `${ruta}/${EXPEDIENTES}`, { anterior: null, nuevo: SEIS });
  expect((await con(persona, yo)).estado).toBe(200);
});

it("«ver como» solo lee y «actuar como» escribe si se confirma, siempre con las dos personas", async () => {
  await administrar("POST", "/api/suplantacion", {
    sujetoId: personaId,
    motivo: "Comprobar el recorrido",
    minutos: 15,
  });
  const vista = JSON.parse((await con(admin, yo)).texto);
  expect(vista).toMatchObject({
    nombre: NOMBRE,
    adminGeneral: false,
    suplantacion: { actor: { nombre: "Administrador de pruebas" }, modo: "ver" },
  });
  app.llegadas.length = 0;
  const confirmar = { "X-Confirmar-Actuar": "1" };
  const escribir = (cabeceras = {}) => con(admin, yo, { metodo: "POST", cuerpo: {}, cabeceras });
  expect((await escribir(confirmar)).estado).toBe(403);
  // El método y la aplicación los dice la puerta: lo que ponga el navegador no cuenta.
  const mentira = { "X-Puerta-Metodo": "GET", "X-Puerta-Aplicacion": "expedientes" };
  expect((await escribir({ ...confirmar, ...mentira })).estado).toBe(403);
  expect(app.llegadas).toEqual([]);

  await administrar("POST", "/api/suplantacion/actuar", { motivo: "Comprobar el recorrido" });
  expect((await escribir()).estado).toBe(428);
  const escrita = await escribir(confirmar);
  expect(escrita.estado).toBe(200);
  expect(JSON.parse(escrita.texto)).toMatchObject({
    nombre: NOMBRE,
    suplantacion: { actor: { nombre: "Administrador de pruebas" }, modo: "actuar" },
  });

  await administrar("POST", "/api/suplantacion/salir");
  app.llegadas.length = 0;
  expect((await escribir(confirmar)).estado).toBe(403);
  expect(app.llegadas).toEqual([]);
  const propia = JSON.parse((await con(admin, yo)).texto);
  expect(propia).toMatchObject({ nombre: "Administrador de pruebas", adminGeneral: true });
  expect(propia.suplantacion).toBeUndefined();
});

it("usar la aplicación cuenta como actividad de la sesión; lo que pide sola, no", async () => {
  const hace = () =>
    Number(
      e.psql(
        `select extract(epoch from now() - min(s.ultima_actividad)) from lanzadera.sesiones s join lanzadera.usuarios u on u.id = s.usuario_id where u.email = '${CORREO}'`,
      ),
    );
  e.psql("update lanzadera.sesiones set ultima_actividad = now() - interval '20 minutes'");
  expect((await con(persona, yo, { cabeceras: { "x-peticion-de-fondo": "1" } })).estado).toBe(200);
  expect(hace()).toBeGreaterThan(19 * 60);
  expect((await con(persona, yo)).estado).toBe(200);
  expect(hace()).toBeLessThan(60);
});

it.each([1, 8])("un cuerpo demasiado grande, de %i MB, siempre da 413", async (megas) => {
  // Muchas veces: si la Lanzadera cortase sin leerlo, la puerta vería a veces el corte antes que la respuesta (502).
  const cuerpo = { email: CORREO, password: "a".repeat(megas * 1024 * 1024 + 1) };
  const estados: Record<string, number> = {};
  for (let i = 0; i < 100; i += 1) {
    const estado = await e.ir("/api/auth/login", { metodo: "POST", cuerpo }).then(
      (r) => String(r.estado),
      (error: NodeJS.ErrnoException) => error.code ?? "error",
    );
    estados[estado] = (estados[estado] ?? 0) + 1;
  }
  expect(estados).toEqual({ 413: 100 });
});

it("al rotar la clave no se rechaza a nadie, y la retirada deja de valer", async () => {
  const kid = (pase: string) =>
    JSON.parse(Buffer.from(pase.split(".")[0] ?? "", "base64url").toString()).kid;
  const paseActual = async () => {
    app.llegadas.length = 0;
    expect((await con(persona, yo)).estado).toBe(200);
    return app.llegadas[0]?.pase ?? "";
  };
  const conVieja = await paseActual();

  e.claves("--preparar");
  app.cambiarClaves(e.jwks());
  expect(kid(await paseActual())).toBe(kid(conVieja));

  e.claves("--activar");
  await e.reiniciarLanzadera();
  const conNueva = await paseActual();
  expect(kid(conNueva)).not.toBe(kid(conVieja));
  // En el solape valen las dos. Reiniciar puede tardar más que un pase: se mira con el reloj de cuando se emitió.
  const emitido = JSON.parse(Buffer.from(conVieja.split(".")[1] ?? "", "base64url").toString()).iat;
  app.adelantarReloj(emitido * 1000 + 1000 - Date.now());
  expect(await directaCon(conVieja)).toBe(200);

  e.claves("--retirar");
  app.cambiarClaves(e.jwks());
  app.motivos.length = 0;
  expect(await directaCon(conVieja)).toBe(401);
  expect(app.motivos).not.toContain("caducado");
  app.adelantarReloj(0);
  await paseActual();
});

it("al salir, la siguiente petición a la aplicación ya no entra", async () => {
  expect((await con(persona, "/api/auth/logout", { metodo: "POST" })).estado).toBe(204);
  expect((await con(persona, yo)).estado).toBe(401);
  expect(app.llegadas).toEqual([]);
});

it("queda anotado quién entró en la aplicación, una vez por sesión y resultado", async () => {
  const filas = e.psql(
    `select e.resultado, count(*) from lanzadera.entradas_aplicacion e join lanzadera.usuarios u on u.id = e.actor_id where u.email = '${CORREO}' and e.aplicacion = 'servicios-comunes' group by 1 order by 1`,
  );
  expect(filas.split("\n").map((f) => f.trim())).toEqual(["entrada|1", "sin_acceso|1"]);
});

it("los registros llevan la dirección del visitante y ningún pase, cookie, clave ni correo", async () => {
  const texto = e.registros();
  expect(texto).toContain(VISITANTE);
  const valorDe = (cookie: string) => decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0];
  for (const dato of [
    ...[...e.secretos, CLAVE, CORREO, ADMIN.correo, NOMBRE],
    ...[paseViejo, paseViejo.split(".")[1], paseViejo.split(".")[2]],
    ...[valorDe(admin), valorDe(persona)],
  ]) {
    expect(dato).toBeTruthy();
    expect(texto.includes(dato ?? "")).toBe(false);
  }
});

it("la Lanzadera se para enseguida; sin ella nadie entra: 503", async () => {
  const inicio = Date.now();
  e.pararLanzadera();
  // Si no atendiera la señal, Docker esperaría 10 segundos antes de cortarla.
  expect(Date.now() - inicio).toBeLessThan(5_000);
  expect((await con(admin, yo)).estado).toBe(503);
  expect(app.llegadas).toEqual([]);
});
