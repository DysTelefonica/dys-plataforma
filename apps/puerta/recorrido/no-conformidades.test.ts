import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ADMIN, type Entorno, levantar, type Peticion } from "./entorno.js";

/** La entrada en No Conformidades, con las imágenes reales de la puerta, la Lanzadera y la aplicación. */
const NO_CONFORMIDADES = 8;
const EXPEDIENTES = 19;
const TECNICO = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: true,
  EsUsuarioCalidadAvisos: false,
};
const YO = "/nc/api/me";
const NAVEGAR = { "Sec-Fetch-Mode": "navigate", Accept: "text/html" };
type Persona = { id: number; correo: string; nombre: string; clave: string; cookie: string };

let e: Entorno;
let admin = "";
let conPermiso: Persona;
let sinPermiso: Persona;

beforeAll(async () => {
  e = await levantar("no-conformidades");
  admin = await entrar(ADMIN.correo, ADMIN.clave);
  conPermiso = await registrar("Persona Prueba01", NO_CONFORMIDADES);
  sinPermiso = await registrar("Persona Prueba02", EXPEDIENTES);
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
async function registrar(nombre: string, idAplicacion: number): Promise<Persona> {
  const correo = `prueba-${randomBytes(6).toString("hex")}@ejemplo.invalid`;
  const clave = `clave-${randomBytes(8).toString("hex")}`;
  const permisos = [{ idAplicacion, permisos: TECNICO }];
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

it("quien tiene permiso la encuentra en el menú de la Lanzadera y entra sin otra contraseña", async () => {
  const { aplicaciones } = JSON.parse((await con(conPermiso.cookie, "/api/me")).texto);
  expect(aplicaciones.map((a: { clave: string; url: string }) => [a.clave, a.url])).toEqual([
    ["nc", "/nc/"],
  ]);
  const yo = await con(conPermiso.cookie, YO);
  expect(yo.estado, yo.texto).toBe(200);
  expect(JSON.parse(yo.texto)).toMatchObject({ nombre: conPermiso.nombre });
});

it("la web se abre en /nc/, con sus ficheros", async () => {
  const pagina = await con(conPermiso.cookie, "/nc/", { cabeceras: NAVEGAR });
  expect(pagina.estado).toBe(200);
  expect(pagina.texto).toContain("<title>No Conformidades</title>");
  const ficheros = [...pagina.texto.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(ficheros.some((f) => f.endsWith(".js"))).toBe(true);
  for (const fichero of ficheros) {
    expect(fichero).toMatch(/^\/nc\//);
    const r = await con(conPermiso.cookie, fichero);
    expect(r.estado, fichero).toBe(200);
    expect(r.cabeceras["content-type"], fichero).not.toContain("text/html");
  }
});

it("quien no tiene permiso en No Conformidades no entra", async () => {
  const r = await con(sinPermiso.cookie, YO);
  expect(r.estado).toBe(403);
  expect(r.texto).not.toContain(sinPermiso.nombre);
});

it("sin sesión, la API responde 401 y la página lleva a la Lanzadera y vuelve", async () => {
  expect((await e.ir(YO)).estado).toBe(401);
  const pagina = await e.ir("/nc/lista?a=1", { cabeceras: NAVEGAR });
  expect(pagina.estado).toBe(302);
  expect(pagina.cabeceras.location).toMatch(/\/\?volver=\/nc\/lista\?a=1$/);
});

it("viendo como otra persona solo se lee; actuando como ella se escribe lo que ella pueda, y queda anotado", async () => {
  const motivo = "Comprobar No Conformidades";
  await administrar("/api/suplantacion", { sujetoId: conPermiso.id, motivo, minutos: 15 });
  const vista = await con(admin, YO);
  expect(vista.estado, vista.texto).toBe(200);
  const yo = { nombre: conPermiso.nombre, rol: "tecnico", tablero: false };
  const actor = "Administrador de pruebas";
  expect(JSON.parse(vista.texto)).toEqual({ ...yo, suplantacion: { actor, modo: "ver" } });
  // La corta la Lanzadera, que lo anota en su auditoría: no llega a la aplicación.
  const escritura = await con(admin, YO, { metodo: "POST", cuerpo: {} });
  expect(escritura.estado, escritura.texto).toBe(403);

  await administrar("/api/suplantacion/actuar", { motivo });
  const actuando = await con(admin, YO);
  expect(actuando.estado, actuando.texto).toBe(200);
  expect(JSON.parse(actuando.texto)).toEqual({ ...yo, suplantacion: { actor, modo: "actuar" } });
  // Confirmada, llega a la aplicación. Quien actúa es administrador, pero mandan los permisos de la otra persona.
  const confirmada = await con(admin, YO, {
    metodo: "POST",
    cuerpo: {},
    cabeceras: { "X-Confirmar-Actuar": "1" },
  });
  expect(confirmada.estado, confirmada.texto).toBe(403);
  expect(JSON.parse(confirmada.texto).error).toMatch(/^Solo Calidad y los administradores/);

  // Las dos personas, solo por su identificador, y solo lo que ha llegado a la aplicación.
  const filas = e.psql(
    `select metodo, ruta, modo, sujeto_id, actor_id <> sujeto_id from noconformidades.auditoria order by id`,
    "aplicacion",
  );
  expect(filas.split("\n").map((f) => f.trim())).toEqual([
    `GET|/api/me|ver|${conPermiso.id}|t`,
    `GET|/api/me|actuar|${conPermiso.id}|t`,
    `POST|/api/me|actuar|${conPermiso.id}|t`,
  ]);

  await administrar("/api/suplantacion/salir");
  const propia = await con(admin, YO);
  expect(propia.estado).toBe(200);
  expect(JSON.parse(propia.texto)).toMatchObject({ nombre: actor });
});

it("ningún registro lleva pases, cookies, claves, nombres ni correos", () => {
  const texto = e.registros();
  expect(texto).toContain("no-conformidades-web");
  expect(texto).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./);
  const sesion = (cookie: string) => decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0];
  for (const dato of [
    ...[...e.secretos, ADMIN.correo, sesion(admin)],
    ...[conPermiso, sinPermiso].flatMap((p) => [p.correo, p.nombre, p.clave, sesion(p.cookie)]),
  ]) {
    expect(dato).toBeTruthy();
    expect(texto.includes(dato ?? "")).toBe(false);
  }
});
