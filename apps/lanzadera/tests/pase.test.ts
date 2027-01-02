import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearVerificadorPase, NINGUN_PERMISO } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import {
  conBd,
  crearApp,
  fijarPermisos,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

/** Ids de `config/aplicaciones.json`; 77 no está. */
const EXPEDIENTES = 19;
const CONDOR = 23;

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "pase-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00.900Z");
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora, undefined, undefined, claves);
  await quitarPermisos(LUCIA);
});
afterEach(() => app.close());

const pedir = (aplicacion: string | undefined, cookie?: string) =>
  app.inject({
    url: "/api/interno/pase",
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(aplicacion ? { "x-puerta-aplicacion": aplicacion, "x-puerta-metodo": "GET" } : {}),
    },
  });

/** Lo que entiende una aplicación, con el verificador que usan de verdad. */
async function verificar(pase: unknown, aud: string) {
  const jwks = JSON.parse(readFileSync(join(carpeta, "jwks.json"), "utf8"));
  const r = await crearVerificadorPase({ jwks, aud, ahora: () => ahora }).verificar(String(pase));
  if (!r.ok) throw new Error(r.motivo);
  return r.pase;
}

const fichaDe = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{
          id: number;
          correousuario: string;
          nombre: string;
        }>`SELECT id, correousuario, nombre FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${correo}`.execute(db)
      ).rows[0],
  );

describe("AGEDYS, una sola aplicación con los permisos de dos del Access", () => {
  const AGEDYS_ECO = 2;
  const AGEDYS_TEC = 3;

  it.each([
    ["solo ECO", AGEDYS_ECO, "agedys-eco"],
    ["solo TEC", AGEDYS_TEC, "agedys-tec"],
  ])("con %s entra, con el pase de ese permiso", async (_, id, aud) => {
    await fijarPermisos(LUCIA, id, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await pedir("agedys-tec", cookie);
    expect(res.statusCode).toBe(204);
    const pase = await verificar(res.headers["x-lanzadera-pase"], aud);
    expect(pase.permisos).toEqual({ ...NINGUN_PERMISO, EsUsuarioTecnico: true });
  });

  it("con los dos, vale el de TEC; sin ninguno, no entra", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await pedir("agedys-tec", cookie)).statusCode).toBe(403);
    await fijarPermisos(LUCIA, AGEDYS_ECO, { esusuarioeconomia: "Sí" });
    await fijarPermisos(LUCIA, AGEDYS_TEC, { esusuariotecnico: "Sí" });
    const res = await pedir("agedys-tec", cookie);
    const pase = await verificar(res.headers["x-lanzadera-pase"], "agedys-tec");
    expect(pase.permisos).toEqual({ ...NINGUN_PERMISO, EsUsuarioTecnico: true });
  });

  it("el permiso de ECO no abre ninguna otra aplicación", async () => {
    await fijarPermisos(LUCIA, AGEDYS_ECO, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await pedir("condor", cookie)).statusCode).toBe(403);
  });
});

it("el permiso de Solicitudes HPS no da pase para HPS", async () => {
  await fijarPermisos(LUCIA, 22, { esusuariocalidad: "Sí" });
  const { cookie } = await sesionDe(app, LUCIA);
  expect((await pedir("hps", cookie)).statusCode).toBe(403);
});

describe("pase para una aplicación de negocio", () => {
  it("lleva los datos de la persona y sus siete permisos, y vale 60 segundos", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, {
      esusuariotecnico: "Sí",
      esusuariocalidadavisos: "sí",
      esusuarioeconomia: "No",
    });
    await ponerPersona(LUCIA, { usuariored: " T000001 " });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await pedir("expedientes", cookie);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");

    const ficha = await fichaDe(LUCIA);
    const pase = await verificar(res.headers["x-lanzadera-pase"], "expedientes");
    const iat = Date.parse("2030-03-01T10:00:00Z") / 1000;
    expect(pase).toEqual({
      jti: expect.stringMatching(/^[0-9a-f-]{36}$/),
      iat,
      exp: iat + 60,
      aud: "expedientes",
      sub: ficha?.id,
      correo: ficha?.correousuario,
      usuario_red: "T000001",
      nombre: ficha?.nombre,
      admin_general: false,
      permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true, EsUsuarioCalidadAvisos: true },
    });
  });

  it("no vale para otra aplicación ni cuando caduca", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const pase = (await pedir("expedientes", cookie)).headers["x-lanzadera-pase"];
    await expect(verificar(pase, "condor")).rejects.toThrow("claim_invalido:aud");
    ahora = new Date(ahora.getTime() + 66_000);
    await expect(verificar(pase, "expedientes")).rejects.toThrow("caducado");
  });

  it("sin matrícula va null; sin nombre, el correo; y un nombre largo se recorta", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const ver = async () =>
      verificar((await pedir("expedientes", cookie)).headers["x-lanzadera-pase"], "expedientes");
    await ponerPersona(LUCIA, { usuariored: "", nombre: null });
    expect(await ver()).toMatchObject({ usuario_red: null, nombre: LUCIA });
    await ponerPersona(LUCIA, { nombre: `${"n".repeat(199)}😀fin` });
    expect((await ver()).nombre).toBe("n".repeat(199));
  });

  it("la administradora general entra sin fila, con los siete permisos en falso", async () => {
    await quitarPermisos(MARTA);
    const { cookie } = await sesionDe(app, MARTA);
    const res = await pedir("condor", cookie);
    expect(await verificar(res.headers["x-lanzadera-pase"], "condor")).toMatchObject({
      admin_general: true,
      permisos: NINGUN_PERMISO,
    });
  });
});

describe("pase para servicios comunes", () => {
  it("lleva por aplicación solo los permisos activos, y nada de las que no están en el catálogo", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí", esusuariocalidad: "Sí" });
    await fijarPermisos(LUCIA, CONDOR, { esusuariosinacceso: "Sí" });
    await fijarPermisos(LUCIA, 77, { esusuarioadministrador: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await pedir("servicios-comunes", cookie);
    const pase = await verificar(res.headers["x-lanzadera-pase"], "servicios-comunes");
    expect(pase.permisos).toBeUndefined();
    expect(Object.fromEntries(pase.permisos_por_aplicacion ?? [])).toEqual({
      expedientes: { ...NINGUN_PERMISO, EsUsuarioTecnico: true, EsUsuarioCalidad: true },
      condor: { ...NINGUN_PERMISO, EsUsuarioSinAcceso: true },
    });
  });

  it("sin permiso en ninguna aplicación del catálogo responde 403; la administradora general entra", async () => {
    await fijarPermisos(LUCIA, 77, { esusuarioadministrador: "Sí" });
    await fijarPermisos(LUCIA, CONDOR, { esusuariocalidadavisos: "Sí" });
    const lucia = await sesionDe(app, LUCIA);
    expect((await pedir("servicios-comunes", lucia.cookie)).statusCode).toBe(403);
    await quitarPermisos(MARTA);
    const marta = await sesionDe(app, MARTA);
    expect((await pedir("servicios-comunes", marta.cookie)).statusCode).toBe(204);
  });
});

describe("quién no recibe pase", () => {
  const sinPase = async (
    aplicacion: string | undefined,
    cookie: string | undefined,
    estado: number,
  ) => {
    const res = await pedir(aplicacion, cookie);
    expect(res.statusCode).toBe(estado);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(res.body).toBe("");
  };

  it("sin sesión, 401", () => sinPase("expedientes", undefined, 401));

  it.each([
    ["sin fila", null],
    [
      "con «sin acceso», aunque tenga otro permiso",
      { esusuariotecnico: "Sí", esusuariosinacceso: "Sí" },
    ],
    ["solo con avisos de calidad", { esusuariocalidadavisos: "Sí" }],
    ["con todo a «No»", { esusuariotecnico: "No" }],
  ] as [string, Record<string, string> | null][])("%s, 403", async (_caso, permisos) => {
    if (permisos) await fijarPermisos(LUCIA, EXPEDIENTES, permisos);
    const { cookie } = await sesionDe(app, LUCIA);
    await sinPase("expedientes", cookie, 403);
  });

  it("si se le quita el permiso, deja de recibirlo en la siguiente petición", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await pedir("expedientes", cookie)).statusCode).toBe(204);
    await quitarPermisos(LUCIA);
    await sinPase("expedientes", cookie, 403);
  });

  it("si se da de baja con la sesión abierta, 401 en la siguiente petición", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    await ponerPersona(LUCIA, { fechabaja: new Date("2030-01-01T00:00:00Z") });
    await sinPase("expedientes", cookie, 401);
  });

  it.each([undefined, "desconocida", "Expedientes"])(
    "para una aplicación que no existe (%s), 400",
    async (aplicacion) => {
      const { cookie } = await sesionDe(app, MARTA);
      await sinPase(aplicacion, cookie, 400);
    },
  );

  it("sin claves la ruta no existe y lo demás funciona", async () => {
    await app.close();
    app = await crearApp(() => ahora);
    const { cookie } = await sesionDe(app, MARTA);
    const res = await pedir("expedientes", cookie);
    expect(res.statusCode).toBe(404);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect((await app.inject({ url: "/api/me", headers: { cookie } })).statusCode).toBe(200);
  });
});

describe("durante una suplantación", () => {
  let cookie: string;
  const post = (url: string, payload: object) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });
  /** Lo que pregunta la puerta por una petición a la aplicación con ese método. */
  const puerta = (metodo: string | undefined, extra: Record<string, string> = {}) =>
    app.inject({
      url: "/api/interno/pase",
      headers: {
        cookie,
        "x-puerta-aplicacion": "expedientes",
        ...(metodo ? { "x-puerta-metodo": metodo } : {}),
        ...extra,
      },
    });
  const actuar = async () =>
    expect(
      (await post("/api/suplantacion/actuar", { motivo: "Comprobar el pase" })).statusCode,
    ).toBeLessThan(300);

  beforeEach(async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    // Permisos propios de quien suplanta: no deben aparecer en ningún pase.
    await fijarPermisos(MARTA, EXPEDIENTES, { esusuarioeconomia: "Sí" });
    cookie = (await sesionDe(app, MARTA)).cookie;
    const { id: sujetoId } = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    const r = await post("/api/suplantacion", {
      sujetoId,
      motivo: "Comprobar el pase",
      minutos: 15,
    });
    expect(r.statusCode).toBeLessThan(300);
  });
  afterEach(() => ponerPersona(LUCIA, { esadministrador: "No" }));

  it.each(["ver", "actuar"])(
    "en «%s», el pase es de la persona vista y nombra a quien suplanta",
    async (modo) => {
      if (modo === "actuar") await actuar();
      const [vista, actor] = [await fichaDe(LUCIA), await fichaDe(MARTA)];
      const pase = await verificar(
        (await puerta("GET")).headers["x-lanzadera-pase"],
        "expedientes",
      );
      expect(pase).toMatchObject({
        sub: vista?.id,
        correo: vista?.correousuario,
        admin_general: false,
        permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true },
      });
      expect(pase.suplantacion).toEqual({
        actor_id_lanzadera: actor?.id,
        actor_nombre: actor?.nombre,
        modo,
      });
    },
  );

  it("en «ver» solo hay pase para leer", async () => {
    for (const metodo of ["GET", "HEAD"]) expect((await puerta(metodo)).statusCode).toBe(204);
    for (const metodo of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "get", undefined]) {
      const r = await puerta(metodo, { "x-confirmar-actuar": "1" });
      expect(r.statusCode).toBe(403);
      expect(r.headers["x-lanzadera-pase"]).toBeUndefined();
    }
  });

  it("en «actuar» hay pase para escribir; la confirmación la exige la aplicación", async () => {
    await actuar();
    expect((await puerta("POST", { "x-confirmar-actuar": "1" })).statusCode).toBe(204);
    expect((await puerta("POST")).statusCode).toBe(204);
  });

  it("sin permiso de la persona vista no hay pase, aunque quien suplanta sí entre", async () => {
    await quitarPermisos(LUCIA);
    expect((await puerta("GET")).statusCode).toBe(403);
  });

  it("al caducar vuelve la identidad propia, pero no para una escritura confirmada como otra persona", async () => {
    await actuar();
    ahora = new Date(ahora.getTime() + 15 * 60_000);
    const tarde = await puerta("POST", { "x-confirmar-actuar": "1" });
    expect(tarde.statusCode).toBe(403);
    expect(tarde.headers["x-lanzadera-pase"]).toBeUndefined();
    const pase = await verificar((await puerta("GET")).headers["x-lanzadera-pase"], "expedientes");
    expect(pase).toMatchObject({ sub: (await fichaDe(MARTA))?.id, admin_general: true });
    expect(pase.suplantacion).toBeUndefined();
  });

  it("si la persona vista pasa a ser administradora general, la suplantación termina", async () => {
    await ponerPersona(LUCIA, { esadministrador: "Sí" });
    const pase = await verificar((await puerta("GET")).headers["x-lanzadera-pase"], "expedientes");
    expect(pase.sub).toBe((await fichaDe(MARTA))?.id);
    expect(pase.suplantacion).toBeUndefined();
  });

  it("preguntar por el pase no añade filas a la auditoría ni avisos", async () => {
    await actuar();
    const contar = () =>
      conBd(async (db) => [
        (await db.selectFrom("auditoria").select("id").execute()).length,
        (await db.selectFrom("avisos_usuario").select("id").execute()).length,
      ]);
    const antes = await contar();
    await puerta("GET");
    await puerta("POST", { "x-confirmar-actuar": "1" });
    expect(await contar()).toEqual(antes);
  });
});

describe("la pregunta del menú no es entrar", () => {
  const SIN_ANOTAR = "x-puerta-sin-anotar";
  /** Lo que pregunta la puerta; `extra` lleva la cabecera de la puerta y, a veces, la de quien suplanta. */
  const preguntar = (
    cookie: string,
    extra: Record<string, string> = {},
    aplicacion = "servicios-comunes",
    metodo = "GET",
  ) =>
    app.inject({
      url: "/api/interno/pase",
      headers: {
        cookie,
        "x-puerta-aplicacion": aplicacion,
        "x-puerta-metodo": metodo,
        ...extra,
      },
    });
  const resultados = () =>
    conBd(async (db) =>
      (await db.selectFrom("entradas_aplicacion").select("resultado").orderBy("id").execute()).map(
        (f) => f.resultado,
      ),
    );

  it("con «1» no se anota la entrada, y el pase es el mismo", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await preguntar(cookie, { [SIN_ANOTAR]: "1" });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    await verificar(res.headers["x-lanzadera-pase"], "servicios-comunes");
    expect(await resultados()).toEqual([]);
  });

  it("con «1» no se anota el «sin acceso», y sigue siendo 403 sin pase", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await preguntar(cookie, { [SIN_ANOTAR]: "1" });
    expect(res.statusCode).toBe(403);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(res.body).toBe("");
    expect(await resultados()).toEqual([]);
  });

  it("sin sesión sigue siendo 401 y no anota nada", async () => {
    const res = await app.inject({
      url: "/api/interno/pase",
      headers: { "x-puerta-aplicacion": "servicios-comunes", [SIN_ANOTAR]: "1" },
    });
    expect(res.statusCode).toBe(401);
    expect(await resultados()).toEqual([]);
  });

  it.each(["0", "true", "", "11", " 1", "1, 1"])(
    "con el valor «%s» se anota como siempre",
    async (valor) => {
      await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
      const { cookie } = await sesionDe(app, LUCIA);
      expect((await preguntar(cookie, { [SIN_ANOTAR]: valor })).statusCode).toBe(204);
      await quitarPermisos(LUCIA);
      expect((await preguntar(cookie, { [SIN_ANOTAR]: valor })).statusCode).toBe(403);
      expect(await resultados()).toEqual(["entrada", "sin_acceso"]);
    },
  );

  it("preguntar y después entrar de verdad deja una sola fila", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await preguntar(cookie, { [SIN_ANOTAR]: "1" })).statusCode).toBe(204);
    expect(await resultados()).toEqual([]);
    expect((await preguntar(cookie)).statusCode).toBe(204);
    expect((await preguntar(cookie, { [SIN_ANOTAR]: "1" })).statusCode).toBe(204);
    expect(await resultados()).toEqual(["entrada"]);
  });

  describe("durante una suplantación", () => {
    let cookie: string;
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: { cookie }, payload });

    beforeEach(async () => {
      await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
      cookie = (await sesionDe(app, MARTA)).cookie;
      const { id: sujetoId } = await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
      );
      const r = await post("/api/suplantacion", {
        sujetoId,
        motivo: "Comprobar el menú",
        minutos: 15,
      });
      expect(r.statusCode).toBeLessThan(300);
    });

    it("«Ver como»: la pregunta de lectura no se anota, y la escritura sigue siendo «solo_lectura»", async () => {
      const lectura = await preguntar(cookie, { [SIN_ANOTAR]: "1" });
      expect(lectura.statusCode).toBe(204);
      expect(await resultados()).toEqual([]);
      const escritura = await preguntar(cookie, { [SIN_ANOTAR]: "1" }, "servicios-comunes", "POST");
      expect(escritura.statusCode).toBe(403);
      expect(escritura.headers["x-lanzadera-pase"]).toBeUndefined();
      expect(await resultados()).toEqual(["solo_lectura"]);
    });

    it("«Actuar como»: la pregunta no se anota y el pase es el mismo", async () => {
      expect(
        (await post("/api/suplantacion/actuar", { motivo: "Comprobar el menú" })).statusCode,
      ).toBeLessThan(300);
      const res = await preguntar(cookie, { [SIN_ANOTAR]: "1" });
      expect(res.statusCode).toBe(204);
      expect(
        (await verificar(res.headers["x-lanzadera-pase"], "servicios-comunes")).suplantacion,
      ).toMatchObject({ modo: "actuar" });
      expect(await resultados()).toEqual([]);
    });

    it("sin permiso de la persona vista, 403 y sin anotar", async () => {
      await quitarPermisos(LUCIA);
      expect((await preguntar(cookie, { [SIN_ANOTAR]: "1" })).statusCode).toBe(403);
      expect(await resultados()).toEqual([]);
    });
  });

  it("«suplantacion_terminada» se anota aunque lleve «1»", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await preguntar(cookie, { [SIN_ANOTAR]: "1", "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(403);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(await resultados()).toEqual(["suplantacion_terminada"]);
  });
});

describe("la lectura del resumen no es entrar", () => {
  const MARCA = "x-puerta-sin-anotar";
  const ENTRADA = { [MARCA]: "entrada" };
  const preguntar = (cookie: string, extra: Record<string, string> = {}, metodo = "GET") =>
    app.inject({
      url: "/api/interno/pase",
      headers: {
        cookie,
        "x-puerta-aplicacion": "expedientes",
        "x-puerta-metodo": metodo,
        ...extra,
      },
    });
  const resultados = () =>
    conBd(async (db) =>
      (await db.selectFrom("entradas_aplicacion").select("resultado").orderBy("id").execute()).map(
        (f) => f.resultado,
      ),
    );
  const actividad = () =>
    conBd(
      async (db) =>
        (await db.selectFrom("sesiones").select("ultima_actividad").executeTakeFirstOrThrow())
          .ultima_actividad,
    );
  const filasDeAuditoria = () =>
    conBd(async (db) => ({
      auditoria: (await db.selectFrom("auditoria").select("id").execute()).length,
      avisos: (await db.selectFrom("avisos_usuario").select("id").execute()).length,
    }));

  it("con «entrada» no se anota la entrada, y el pase es el mismo", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await preguntar(cookie, ENTRADA);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(await verificar(res.headers["x-lanzadera-pase"], "expedientes")).toMatchObject({
      aud: "expedientes",
      admin_general: false,
    });
    expect(await resultados()).toEqual([]);
  });

  it("no alarga la sesión, y la misma cabecera en otra ruta no impide que cuente como actividad", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const inicial = await actividad();
    ahora = new Date(ahora.getTime() + 20 * 60_000);
    expect((await preguntar(cookie, ENTRADA)).statusCode).toBe(204);
    expect(await actividad()).toEqual(inicial);
    // La cabecera es de la puerta: en cualquier otra ruta no sirve de nada.
    expect((await app.inject({ url: "/api/me", headers: { cookie, ...ENTRADA } })).statusCode).toBe(
      200,
    );
    expect((await actividad()).getTime()).toBeGreaterThan(inicial.getTime());
  });

  it("sin permiso, 403 y el «sin_acceso» sí se anota", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await preguntar(cookie, ENTRADA);
    expect(res.statusCode).toBe(403);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(res.body).toBe("");
    expect(await resultados()).toEqual(["sin_acceso"]);
  });

  it("sin sesión sigue siendo 401 y no anota nada", async () => {
    const res = await app.inject({
      url: "/api/interno/pase",
      headers: { "x-puerta-aplicacion": "expedientes", ...ENTRADA },
    });
    expect(res.statusCode).toBe(401);
    expect(await resultados()).toEqual([]);
  });

  it.each(["Entrada", "ENTRADA", "entrada ", " entrada", "entrada, entrada", "entradas", "0"])(
    "con el valor «%s» se anota como siempre y la sesión cuenta",
    async (valor) => {
      await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
      const { cookie } = await sesionDe(app, LUCIA);
      const inicial = await actividad();
      ahora = new Date(ahora.getTime() + 20 * 60_000);
      expect((await preguntar(cookie, { [MARCA]: valor })).statusCode).toBe(204);
      expect(await resultados()).toEqual(["entrada"]);
      expect((await actividad()).getTime()).toBeGreaterThan(inicial.getTime());
    },
  );

  it("preguntar con «entrada» y después entrar de verdad deja una sola fila", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await preguntar(cookie, ENTRADA)).statusCode).toBe(204);
    expect((await preguntar(cookie)).statusCode).toBe(204);
    expect((await preguntar(cookie, ENTRADA)).statusCode).toBe(204);
    expect(await resultados()).toEqual(["entrada"]);
  });

  describe("durante una suplantación", () => {
    let cookie: string;
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: { cookie }, payload });

    beforeEach(async () => {
      await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
      cookie = (await sesionDe(app, MARTA)).cookie;
      const { id: sujetoId } = await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
      );
      const r = await post("/api/suplantacion", {
        sujetoId,
        motivo: "Comprobar el resumen",
        minutos: 15,
      });
      expect(r.statusCode).toBeLessThan(300);
    });

    it("«Ver como»: pase de la persona vista, sin entrada, sin auditoría y sin alargar la sesión", async () => {
      const antes = await filasDeAuditoria();
      const inicial = await actividad();
      // Más que lo que tarda en volver a contar la actividad, y menos que lo que dura la suplantación.
      ahora = new Date(ahora.getTime() + 10 * 60_000);
      const res = await preguntar(cookie, ENTRADA);
      expect(res.statusCode).toBe(204);
      const pase = await verificar(res.headers["x-lanzadera-pase"], "expedientes");
      expect(pase).toMatchObject({ correo: LUCIA, suplantacion: { modo: "ver" } });
      expect(await resultados()).toEqual([]);
      expect(await filasDeAuditoria()).toEqual(antes);
      expect(await actividad()).toEqual(inicial);
    });

    it("«Ver como»: la escritura sigue siendo «solo_lectura» y se anota", async () => {
      const res = await preguntar(cookie, ENTRADA, "POST");
      expect(res.statusCode).toBe(403);
      expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
      expect(await resultados()).toEqual(["solo_lectura"]);
    });

    it("«Actuar como»: pase de la persona vista, sin entrada y sin auditoría", async () => {
      expect(
        (await post("/api/suplantacion/actuar", { motivo: "Comprobar el resumen" })).statusCode,
      ).toBeLessThan(300);
      const antes = await filasDeAuditoria();
      const res = await preguntar(cookie, ENTRADA);
      expect(res.statusCode).toBe(204);
      expect(
        (await verificar(res.headers["x-lanzadera-pase"], "expedientes")).suplantacion,
      ).toMatchObject({ modo: "actuar" });
      expect(await resultados()).toEqual([]);
      expect(await filasDeAuditoria()).toEqual(antes);
    });

    it("sin permiso de la persona vista, 403 y el «sin_acceso» se anota", async () => {
      await quitarPermisos(LUCIA);
      expect((await preguntar(cookie, ENTRADA)).statusCode).toBe(403);
      expect(await resultados()).toEqual(["sin_acceso"]);
    });
  });
});
