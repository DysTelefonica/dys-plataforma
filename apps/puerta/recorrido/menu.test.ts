import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ADMIN, type Entorno, levantar, type Peticion } from "./entorno.js";

/*
 * Lo que el menú de la Lanzadera pregunta a servicios comunes para saber qué entradas enseñar, con las imágenes
 * reales. Sin ese servicio instalado, lo comprueba `expedientes.test.ts`.
 */
const EXPEDIENTES = 19;
const NO_CONFORMIDADES = 8;
const CONTRATOS = 18;
const NINGUNO = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: false,
  EsUsuarioCalidadAvisos: false,
};

let e: Entorno;
let admin = "";
let tramita = "";
let correoTramita = "";
let correoNinguna = "";
let sinAcceso = "";
let correoSinAcceso = "";
let soloCatalogo = "";
let ninguna = "";
let idSoloCatalogo = 0;

const con = (cookie: string, ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
  e.ir(ruta, { ...resto, cabeceras: { Cookie: cookie, ...cabeceras } });
async function entrar(email: string, password: string) {
  const r = await e.ir("/api/auth/login", { metodo: "POST", cuerpo: { email, password } });
  expect(r.estado).toBe(204);
  return (r.cabeceras["set-cookie"]?.[0] ?? "").split(";")[0] ?? "";
}
async function administrar(ruta: string, cuerpo?: unknown) {
  const r = await con(admin, ruta, { metodo: "POST", cuerpo });
  expect(r.estado, `${ruta}: ${r.texto}`).toBeLessThan(300);
  return r.texto ? JSON.parse(r.texto) : undefined;
}
async function registrar(idAplicacion: number, permiso: Partial<typeof NINGUNO>) {
  const correo = `prueba.${randomBytes(8).toString("hex")}@ejemplo.invalid`;
  const password = `clave-${randomBytes(8).toString("hex")}`;
  const permisos = [{ idAplicacion, permisos: { ...NINGUNO, ...permiso } }];
  const unico = correo.split("@")[0];
  const { id } = await administrar("/api/admin/personas", {
    correo,
    nombre: `Persona ${unico}`,
    matricula: unico,
    usuarioRed: unico,
    permisos,
  });
  const { token } = await administrar(`/api/admin/personas/${id}/enlace`);
  const uso = await e.ir("/api/acceso", { metodo: "POST", cuerpo: { token, password } });
  expect(uso.estado).toBe(204);
  return { id: id as number, correo, cookie: await entrar(correo, password) };
}

beforeAll(async () => {
  e = await levantar("servicios-comunes");
  admin = await entrar(ADMIN.correo, ADMIN.clave);
  const tramitadora = await registrar(EXPEDIENTES, { EsUsuarioAdministrador: true });
  tramita = tramitadora.cookie;
  correoTramita = tramitadora.correo;
  const consulta = await registrar(NO_CONFORMIDADES, { EsUsuarioTecnico: true });
  soloCatalogo = consulta.cookie;
  idSoloCatalogo = consulta.id;
  const sinPermiso = await registrar(CONTRATOS, { EsUsuarioTecnico: true });
  ninguna = sinPermiso.cookie;
  correoNinguna = sinPermiso.correo;
  // Solo los avisos de calidad: no dan entrada a ninguna aplicación.
  const rechazada = await registrar(CONTRATOS, { EsUsuarioCalidadAvisos: true });
  sinAcceso = rechazada.cookie;
  correoSinAcceso = rechazada.correo;
});
afterAll(() => e?.parar());

/** Las dos preguntas del menú: el estado de cada una y, si es 200, si hay algo que abrir. */
async function menu(cookie: string) {
  const [yo, catalogos] = await Promise.all(
    ["/desarrollo/api/me", "/desarrollo/api/catalogos"].map((ruta) =>
      con(cookie, ruta, { cabeceras: { "x-peticion-de-fondo": "1" } }),
    ),
  );
  const tablero = yo?.estado === 200 ? JSON.parse(yo.texto) : null;
  const lista = catalogos?.estado === 200 ? JSON.parse(catalogos.texto) : null;
  return {
    tablero: tablero !== null && (tablero.adminGeneral || tablero.aplicaciones.length > 0),
    catalogo: lista !== null && lista.length > 0,
  };
}

it("cada persona recibe lo que puede abrir", async () => {
  expect(await menu(admin)).toEqual({ tablero: true, catalogo: true });
  expect(await menu(tramita)).toEqual({ tablero: true, catalogo: true });
  expect(await menu(soloCatalogo)).toEqual({ tablero: false, catalogo: true });
  expect(await menu(ninguna)).toEqual({ tablero: false, catalogo: false });
});

/** Lo anotado de una persona en servicios comunes, como `resultado|cantidad` por línea. */
const anotado = (correo: string) =>
  e
    .psql(
      `select e.resultado, count(*) from lanzadera.entradas_aplicacion e join lanzadera.usuarios u on u.id = e.actor_id where u.email = '${correo}' and e.aplicacion = 'servicios-comunes' group by 1 order by 1`,
    )
    .split("\n")
    .map((f) => f.trim())
    .filter(Boolean);

it("preguntar por el menú no anota nada; abrir de verdad servicios comunes, sí", async () => {
  await menu(tramita);
  await menu(ninguna);
  await menu(sinAcceso);
  for (const correo of [correoTramita, correoNinguna, correoSinAcceso])
    expect(anotado(correo)).toEqual([]);

  await con(tramita, "/desarrollo/");
  await con(ninguna, "/desarrollo/");
  await con(sinAcceso, "/desarrollo/");
  await menu(tramita);
  expect(anotado(correoTramita)).toEqual(["entrada|1"]);
  // Puede entrar, aunque no tenga nada que abrir: tiene permiso en una aplicación.
  expect(anotado(correoNinguna)).toEqual(["entrada|1"]);
  expect(anotado(correoSinAcceso)).toEqual(["sin_acceso|1"]);
});

it("con «Ver como», lo de la persona vista, y al salir lo propio", async () => {
  await administrar("/api/suplantacion", {
    sujetoId: idSoloCatalogo,
    motivo: "Comprobar qué ve en el menú",
    minutos: 15,
  });
  expect(await menu(admin)).toEqual({ tablero: false, catalogo: true });
  await administrar("/api/suplantacion/salir");
  expect(await menu(admin)).toEqual({ tablero: true, catalogo: true });
});

it("con el servicio caído no llega nada bueno a tiempo, y la sesión de la Lanzadera sigue", async () => {
  e.pararAplicacion();
  // La puerta puede tardar en darlo por perdido más de los 3 segundos que espera el menú.
  const respuesta = con(admin, "/desarrollo/api/me").then(
    (r) => r.estado,
    () => 0,
  );
  const plazo = new Promise<number>((bien) => setTimeout(bien, 3_000, 0));
  expect(await Promise.race([respuesta, plazo])).not.toBe(200);
  expect((await con(admin, "/api/me")).estado).toBe(200);
});
