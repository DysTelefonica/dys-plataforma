import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[];
beforeEach(async () => {
  bd = await crearBd();
  expect(ejecutar(bd, "migrate.ts").status).toBe(0);
  claves = await crearClaves();
  lineas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    level: "DEBUG",
    stdout: sink,
    stderr: sink,
  });
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const suplantando = async (modo: "ver" | "actuar", actor = "7") => ({
  [CABECERA_PASE]: await firmarPase(claves, undefined, {
    suplantacion: { actor_id_lanzadera: actor, actor_nombre: "Persona Prueba09", modo },
  }),
});

const filas = async () =>
  (await sql<Record<string, unknown>>`SELECT * FROM condor.auditoria ORDER BY id`.execute(bd.db))
    .rows;

/** The whole row: any extra column, such as a name or an email, breaks the comparison. */
const fila = (cambios: Record<string, unknown>) => ({
  id: expect.any(String),
  momento: expect.any(Date),
  actor_id: 7,
  sujeto_id: 42,
  modo: "ver",
  metodo: "GET",
  ruta: "/api/me",
  correlacion: expect.any(String),
  ...cambios,
});

it("anota a las dos personas, sin nombres ni consulta, una vez y antes de atender la petición", async () => {
  let durante: unknown;
  app.get("/api/prueba", async () => {
    durante = await filas();
    return {};
  });
  const headers = await suplantando("ver");
  const res = await app.inject({ url: "/api/prueba?texto=algo", headers });
  const primera = fila({ ruta: "/api/prueba", correlacion: res.headers["x-correlation-id"] });
  expect(res.statusCode).toBe(200);
  expect(durante).toEqual([primera]);
  expect((await app.inject({ url: "/api/me", headers })).statusCode).toBe(200);
  expect(await filas()).toEqual([primera, fila({})]);
});

it.each([
  ["ver", 403, "Solo lectura: estás viendo como otra persona"],
  ["actuar", 428, "Confirma la acción: falta la cabecera X-Confirmar-Actuar."],
] as const)(
  "en modo %s, un POST sin confirmar responde %i, no se atiende y queda anotado",
  async (modo, estado, error) => {
    let atendida = false;
    app.post("/api/prueba", async () => {
      atendida = true;
      return {};
    });
    const headers = { ...(await suplantando(modo)), "sec-fetch-site": "same-origin" };
    const res = await app.inject({ method: "POST", url: "/api/prueba", headers });
    expect([res.statusCode, res.json(), atendida]).toEqual([estado, { error }, false]);
    expect(await filas()).toEqual([fila({ modo, metodo: "POST", ruta: "/api/prueba" })]);
  },
);

it.each(["PUT", "PATCH", "DELETE"] as const)(
  "en modo ver, %s se rechaza, no se atiende y queda anotado",
  async (method) => {
    let atendida = false;
    app.route({
      method,
      url: "/api/prueba",
      handler: async () => {
        atendida = true;
        return {};
      },
    });
    const headers = { ...(await suplantando("ver")), "sec-fetch-site": "same-origin" };
    const res = await app.inject({ method, url: "/api/prueba", headers });
    expect([res.statusCode, atendida]).toEqual([403, false]);
    expect(await filas()).toEqual([fila({ metodo: method, ruta: "/api/prueba" })]);
  },
);

it.each([
  ["un HEAD", "HEAD", "/api/me", {}, 200],
  ["una dirección de /api que no existe", "GET", "/api/no-existe", {}, 404],
  [
    "un rechazo por venir de otro sitio",
    "POST",
    "/api/me",
    { "sec-fetch-site": "cross-site" },
    403,
  ],
] as const)("%s queda anotado", async (_caso, method, url, extra, estado) => {
  const headers = {
    ...(await suplantando("actuar")),
    "x-confirmar-actuar": "1",
    ...extra,
  };
  expect((await app.inject({ method, url, headers })).statusCode).toBe(estado);
  expect(await filas()).toEqual([fila({ modo: "actuar", metodo: method, ruta: url })]);
});

it("no se puede suplantar a un administrador general, y sí a quien solo administra Condor", async () => {
  const suplantacion = {
    actor_id_lanzadera: "7",
    actor_nombre: "Persona Prueba09",
    modo: "ver",
  };
  const permisos = { EsUsuarioAdministrador: true };
  const pedir = async (admin_general: boolean) => {
    const pase = await firmarPase(claves, permisos, { suplantacion, admin_general });
    return app.inject({ url: "/api/me", headers: { [CABECERA_PASE]: pase } });
  };
  expect((await pedir(true)).statusCode).toBe(401);
  expect(await filas()).toEqual([]);
  expect((await pedir(false)).json().rol).toBe("administrador");
  expect(await filas()).toEqual([fila({})]);
});

it("actuando y con la confirmación, el POST se atiende y queda anotado", async () => {
  app.post("/api/prueba", async () => ({ hecho: true }));
  const headers = {
    ...(await suplantando("actuar")),
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
  };
  const res = await app.inject({ method: "POST", url: "/api/prueba", headers });
  expect([res.statusCode, res.json()]).toEqual([200, { hecho: true }]);
  expect(await filas()).toEqual([fila({ modo: "actuar", metodo: "POST", ruta: "/api/prueba" })]);
});

it("ver como alguien sin acceso a Condor responde 403 y también queda anotado", async () => {
  const pase = await firmarPase(
    claves,
    {},
    { suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "ver" } },
  );
  const res = await app.inject({ url: "/api/me", headers: { [CABECERA_PASE]: pase } });
  expect(res.statusCode).toBe(403);
  expect(await filas()).toEqual([fila({})]);
});

it.each<[string, string, () => Promise<unknown>]>([
  ["no existe la tabla", "7", () => sql`DROP TABLE condor.auditoria`.execute(bd.db)],
  ["el identificador no cabe en la columna", "9999999999", async () => {}],
])("si %s, responde 500 y no atiende la petición", async (_caso, actor, preparar) => {
  await preparar();
  let atendida = false;
  app.get("/api/prueba", async () => {
    atendida = true;
    return {};
  });
  const res = await app.inject({ url: "/api/prueba", headers: await suplantando("ver", actor) });
  expect([res.statusCode, res.json(), atendida]).toEqual([
    500,
    {
      error: expect.stringMatching(
        /^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/,
      ),
    },
    false,
  ]);
});

it("un pase normal no deja filas ni dice nada de suplantación", async () => {
  const normal = { [CABECERA_PASE]: await firmarPase(claves) };
  const res = await app.inject({ url: "/api/me", headers: normal });
  expect([res.statusCode, res.json()]).toEqual([
    200,
    { nombre: "Persona Prueba01", rol: "tecnico", tablero: true },
  ]);
  expect(await filas()).toEqual([]);
});

it.each(["ver", "actuar"] as const)(
  "en modo %s, /api/me da a la persona vista, quién es de verdad y el modo, y el registro solo identificadores",
  async (modo) => {
    const res = await app.inject({ url: "/api/me", headers: await suplantando(modo) });
    expect([res.statusCode, res.json()]).toEqual([
      200,
      {
        nombre: "Persona Prueba01",
        rol: "tecnico",
        tablero: true,
        suplantacion: { actor: "Persona Prueba09", modo },
      },
    ]);
    expect(lineas.map((l) => JSON.parse(l).user)).toContainEqual({
      id: "42",
      actor_id: "7",
      impersonation_mode: modo,
    });
    expect(lineas.join("")).not.toMatch(/Persona Prueba|example\.invalid/);
  },
);
