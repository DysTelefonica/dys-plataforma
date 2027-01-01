import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import { insertarPersonaLegacy } from "../src/server/seed-datos.js";
import {
  conBd,
  correoNuevo,
  injectSinOrigen,
  limpiarSuplantaciones,
  MARTA,
  nombreNuevo,
  obligatorios,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, crearAppConTokens } from "./tokens-ayudas.js";

/* Las dos comprobaciones del alta de Access: el nombre repetido y el correo corporativo. */
const DOMINIO = "ejemplo.test";
const REPETIDO = "Ya hay otra persona con ese nombre.";
const NO_CORPORATIVO = `El correo debe ser corporativo, con el formato nombre.apellido@${DOMINIO}.`;
const unico = () => correoNuevo().split("@")[0];

let app: FastifyInstance;
let marta: Cabeceras;
let token: string;

async function abrir(dominioCorreo?: string, vaciar = true) {
  app = await crearAppConTokens([MARTA], { dominioCorreo }, vaciar);
  marta = await sesionDe(app, MARTA);
  const ambitos = ["personas.registro:cambiar"];
  const payload = { nombre: "Asistente", dias: 90, ambitos, contrasena: CONTRASENA(MARTA) };
  const res = await app.inject({ method: "POST", url: "/api/tokens", headers: marta, payload });
  token = res.json().valor;
}
beforeEach(limpiarSuplantaciones);
afterEach(() => app?.close());

const ALTA = { method: "POST", url: "/api/admin/personas" } as const;
const persona = (cambios: object = {}) => ({
  ...{ correo: correoNuevo(), nombre: nombreNuevo() },
  ...obligatorios(),
  ...cambios,
});
const alta = (payload: object) => app.inject({ ...ALTA, headers: marta, payload });
const altaConToken = (payload: object) =>
  injectSinOrigen(app, { ...ALTA, headers: { authorization: `Bearer ${token}` }, payload });
/** Pide un alta con token, que queda pendiente, y devuelve el identificador de su confirmación. */
async function pedida(payload: object): Promise<number> {
  const res = await altaConToken(payload);
  expect(res.statusCode, res.body).toBe(202);
  return res.json().confirmacionId;
}
const confirmar = (id: number) =>
  app.inject({ method: "POST", url: `/api/confirmaciones/${id}/confirmar`, headers: marta });

/** Todo lo que puede cambiar un alta: tras un rechazo, nada. */
const foto = () =>
  conBd(async (db) => {
    const filas = async (tabla: string) =>
      (await sql`SELECT t::text AS fila FROM ${sql.table(tabla)} t ORDER BY 1`.execute(db)).rows;
    return {
      usuarios: await filas("lanzadera.usuarios"),
      personas: await filas("lanzadera_legacy.tbusuariosaplicaciones"),
      permisos: await filas("lanzadera_legacy.tbusuariosaplicacionespermisos"),
      auditoria: await filas("lanzadera.auditoria_administracion"),
    };
  });

const SIN_ADMINISTRAR = { esAdministrador: false, permisosAsignados: 0, fechaAlta: null } as const;
/** Una persona que está en la tabla de Access y aún no tiene cuenta en la web. */
const soloEnAccess = (correo: string, nombre: string) =>
  conBd((db) => insertarPersonaLegacy(db, { ...SIN_ADMINISTRAR, correo, nombre }));

/** Por la API y con token: mismo rechazo, junto al campo, sin escribir ni dejar nada pendiente. */
async function rechazada(payload: object, estado: number, campos: Record<string, string>) {
  const antes = await foto();
  for (const res of [await alta(payload), await altaConToken(payload)]) {
    expect(res.statusCode, res.body).toBe(estado);
    expect(res.json()).toEqual({ error: Object.values(campos).join(" "), campos });
  }
  expect(await foto()).toEqual(antes);
}
/** Al confirmar se comprueba otra vez: la confirmación queda obsoleta y no se escribe nada. */
async function obsoleta(id: number, error: string) {
  const antes = await foto();
  const res = await confirmar(id);
  expect(res.statusCode, res.body).toBe(409);
  expect(res.json()).toMatchObject({ codigo: "confirmacion_obsoleta", error });
  expect(await foto()).toEqual(antes);
}

describe("nombre repetido en el alta", () => {
  beforeEach(() => abrir());

  it("se rechaza sin distinguir mayúsculas ni espacios en los extremos", async () => {
    const nombre = nombreNuevo();
    await soloEnAccess(correoNuevo(), ` ${nombre} `);
    await rechazada(persona({ nombre: `  ${nombre.toUpperCase()} ` }), 409, { nombre: REPETIDO });
  });

  it("al confirmar, también si otra persona lo ha tomado mientras tanto", async () => {
    const nombre = nombreNuevo();
    const id = await pedida(persona({ nombre }));
    await soloEnAccess(correoNuevo(), nombre.toUpperCase());
    await obsoleta(id, REPETIDO);
  });
});

describe("correo corporativo en el alta", () => {
  it.each([
    ["sin punto delante de la arroba", "prueba", DOMINIO],
    ["de otro dominio", "prueba.", "otro.test"],
    ["de un subdominio", "prueba.", `sub.${DOMINIO}`],
    ["de un dominio que termina igual", "prueba.", `malo-${DOMINIO}`],
    ["de un dominio que empieza igual", "prueba.", `${DOMINIO}.invalid`],
  ])("se rechaza uno %s", async (_caso, local, dominio) => {
    await abrir(DOMINIO);
    const correo = `${local}${unico()}@${dominio}`;
    await rechazada(persona({ correo }), 400, { correo: NO_CORPORATIVO });
  });

  it("sin la variable se admite cualquiera; al confirmar con ella, se comprueba", async () => {
    await abrir();
    expect((await alta(persona())).statusCode).toBe(201);
    const id = await pedida(persona());
    await app.close();
    await abrir(DOMINIO, false);
    await obsoleta(id, NO_CORPORATIVO);
  });

  it("uno válido con mayúsculas se admite, por la API y con token y confirmación", async () => {
    await abrir(DOMINIO);
    const correo = () => `Prueba.${unico()}@${DOMINIO}`.toUpperCase();
    expect((await alta(persona({ correo: correo() }))).statusCode).toBe(201);
    const id = await pedida(persona({ correo: correo() }));
    expect((await confirmar(id)).statusCode).toBe(200);
  });
});

it("ninguna de las dos se aplica a quien ya está en la tabla de Access sin cuenta en la web", async () => {
  await abrir(DOMINIO);
  const [correo, nombre] = [correoNuevo(), nombreNuevo()];
  await soloEnAccess(correo, nombre);
  await soloEnAccess(correoNuevo(), nombre);
  const { personas } = await foto();
  expect((await alta({ correo, nombre })).statusCode).toBe(201);
  expect((await foto()).personas).toEqual(personas);
});

describe("DOMINIO_CORREO", () => {
  const leer = (DOMINIO_CORREO?: string) =>
    loadConfig({ DATABASE_URL: "postgres://x@127.0.0.1/x", SESSION_SECRET, DOMINIO_CORREO })
      .dominioCorreo;

  it("es opcional y se guarda en minúsculas y sin espacios", () => {
    for (const vacia of [undefined, "", "  "]) expect(leer(vacia)).toBeUndefined();
    expect(leer(" Ejemplo.TEST ")).toBe(DOMINIO);
  });

  it.each([`@${DOMINIO}`, "ejemplo", `.${DOMINIO}`, "ejemplo..test", `${DOMINIO},otro.test`])(
    "«%s» no vale: no arranca y nombra la variable",
    (valor) => expect(() => leer(valor)).toThrow(/DOMINIO_CORREO/),
  );
});
