import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createLogger } from "@dys/registro";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { crearLanzadera, type Permiso, permisos } from "../scripts/cert/pases.js";
import { cargarCombos } from "../src/server/catalogo-combos.js";
import { loadConfig } from "../src/server/config.js";
import { USUARIOS_ELEGIBLES } from "../src/server/entidades-ficha.js";
import { enlazarActor, enlazarPersona } from "../src/server/identidad/lanzadera/personas.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { ADMIN1, crearApp, limpiarEstado, login, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* Entrada con el pase de la Lanzadera: permisos, alta de personas y suplantación. */

const lanzadera = crearLanzadera();
const { pase } = lanzadera;
let bd: BdTemporal;
let app: FastifyInstance;
let escrituras = 0;

const rutas: FastifyPluginAsync = async (instancia) => {
  instancia.get("/api/pruebas/identidad", async (request) => request.identidad);
  instancia.post("/api/pruebas/escribir", async () => {
    escrituras++;
    return { ok: true };
  });
  instancia.get("/api/pruebas/fallo", async (request) => {
    const { estado } = request.query as { estado?: string };
    throw Object.assign(new Error("Key (nombre)=(Persona Prueba07)"), {
      code: "23505",
      ...(estado && { statusCode: Number(estado) }),
    });
  });
};

const abrir = (suplantacionPermitida = true) =>
  crearApp(bd, { plugins: [rutas], lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida } });

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await bd.db
    .deleteFrom("expedientes.usuarios")
    .where((eb) => eb.or([eb("id_lanzadera", "<", 900_000), eb("email", "like", "%@pase.invalid")]))
    .execute();
  escrituras = 0;
  app = await abrir();
});
afterEach(async () => {
  await app.close();
});

const identidad = (headers: Record<string, string>) =>
  app.inject({ method: "GET", url: "/api/pruebas/identidad", headers });
const escribir = (headers: Record<string, string>) =>
  app.inject({ method: "POST", url: "/api/pruebas/escribir", headers });

const personas = () =>
  bd.db
    .selectFrom("expedientes.usuarios")
    .select(["id", "email", "nombre", "perfil", "es_admin", "id_lanzadera", "usuario_red"])
    .orderBy("id")
    .execute();
const persona = async (idLanzadera: number) =>
  (await personas()).filter((p) => p.id_lanzadera === idLanzadera);

/** Fila que ya existía antes de entrar con el pase. */
const sembrar = (datos: { email: string; id_lanzadera?: number; usuario_red?: string }) =>
  bd.db
    .insertInto("expedientes.usuarios")
    .values({
      nombre: "Anterior",
      cargo: "Cargo",
      perfil: "Consulta",
      password_hash: "x",
      ...datos,
    })
    .returning("id")
    .executeTakeFirstOrThrow();

describe("quién entra", () => {
  it("sin pase, 401 en toda la API menos healthz", async () => {
    const sinPase = await identidad({});
    expect(sinPase.statusCode).toBe(401);
    expect(sinPase.headers).not.toHaveProperty("x-inicio-de-sesion");
    const entrada = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "sec-fetch-site": "same-origin" },
      payload: { email: TRAMITADORA, password: PASSWORD_PRUEBAS },
    });
    expect(entrada.statusCode).toBe(401);
    expect((await app.inject("/api/healthz")).statusCode).toBe(200);
  });

  it.each([
    ["firmado con otra clave", () => crearLanzadera().pase()],
    ["de otra aplicación", () => pase({ aud: "condor" })],
    ["caducado", () => pase({ iat: 1_000_000, exp: 1_000_060 })],
    ["que no es un pase", () => ({ "x-lanzadera-pase": "nada" })],
    ["que dice no estar firmado", () => pase({}, { alg: "none" })],
    ["que dice estar firmado con otro algoritmo", () => pase({}, { alg: "HS256" })],
    ["de otro emisor", () => pase({ iss: "otra" })],
    [
      "que dura más de 60 s",
      () => {
        const iat = Math.floor(Date.now() / 1000);
        return pase({ iat, exp: iat + 61 });
      },
    ],
  ])("un pase %s da 401 y no crea a nadie", async (_n, cabecera) => {
    const antes = await personas();
    const res = await identidad(cabecera());
    expect([res.statusCode, res.json()]).toEqual([401, { error: "Sesión no iniciada." }]);
    expect(await personas()).toEqual(antes);
  });

  it("no hay inicio de sesión, salida, personas ni suplantación propios", async () => {
    for (const [method, url] of [
      ["POST", "/api/auth/login"],
      ["POST", "/api/auth/logout"],
      ["GET", "/api/personas"],
      ["GET", "/api/suplantaciones"],
      ["POST", "/api/suplantacion"],
      ["POST", "/api/suplantacion/actuar"],
      ["POST", "/api/suplantacion/salir"],
    ] as const) {
      const res = await app.inject({ method, url, headers: pase({ admin_general: true }) });
      expect([url, res.statusCode]).toEqual([url, 404]);
      expect(res.cookies).toEqual([]);
    }
  });
});

describe("errores internos", () => {
  it.each(["", "500", "503", "200"])(
    "no enseña el mensaje original (estado del error: «%s»)",
    async (estado) => {
      const provisional = await crearApp(bd, { plugins: [rutas] });
      try {
        const url = `/api/pruebas/fallo?estado=${estado}`;
        for (const res of [
          await app.inject({ url, headers: pase() }),
          await provisional.inject({ url, headers: await sesionDe(provisional, TRAMITADORA) }),
        ]) {
          expect([res.statusCode, res.json()]).toEqual([
            500,
            {
              error: expect.stringMatching(
                /^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/,
              ),
            },
          ]);
        }
      } finally {
        await provisional.close();
      }
    },
  );

  it("el 500 lleva el identificador de la petición que el registro anota con el error completo", async () => {
    const lineas: string[] = [];
    const salida = { write: (linea: string) => void lineas.push(linea) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: salida,
      stderr: salida,
    });
    const conRegistro = await crearApp(bd, {
      logger,
      plugins: [rutas],
      lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: true },
    });
    try {
      const res = await conRegistro.inject({ url: "/api/pruebas/fallo", headers: pase() });
      const [linea, ...otras] = lineas
        .map((l) => JSON.parse(l))
        .filter((l) => l.event.action === "error");
      expect(otras).toEqual([]);
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({
        error: `Se ha producido un error interno. Identificador: ${linea.request.id}`,
      });
      expect(res.body).not.toContain("Prueba07");
      expect(linea).toMatchObject({ error: { type: "Error", code: "23505" } });
    } finally {
      await conRegistro.close();
    }
  });

  it("un rechazo previsto conserva su estado y su mensaje", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/pruebas/escribir",
      headers: { ...pase(), "content-type": "application/json" },
      payload: "{",
    });
    expect([res.statusCode, res.json().code]).toEqual([400, "FST_ERR_CTP_INVALID_JSON_BODY"]);
  });
});

describe("permisos", () => {
  const ADMIN = { admin_general: true, permisos: permisos() };
  it.each<[string, Record<string, unknown>, string, boolean]>([
    ["administración general", ADMIN, "Tramitación", true],
    [
      "administración general marcada «sin acceso»",
      { admin_general: true, permisos: permisos("EsUsuarioSinAcceso") },
      "Tramitación",
      true,
    ],
    ["Administrador", { permisos: permisos("EsUsuarioAdministrador") }, "Tramitación", false],
    ["Calidad", { permisos: permisos("EsUsuarioCalidad") }, "Consulta", false],
    ["Economía", { permisos: permisos("EsUsuarioEconomia") }, "Consulta", false],
    ["Secretaría", { permisos: permisos("EsUsuarioSecretaria") }, "Consulta", false],
    ["Técnico", { permisos: permisos("EsUsuarioTecnico") }, "Consulta", false],
  ])("%s", async (_n, claims, perfil, esAdmin) => {
    const res = await identidad(pase(claims));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ perfil, esAdmin, idLanzadera: 501, usuarioRed: "red501" });
  });

  it.each<[string, Permiso[]]>([
    ["ninguno", []],
    ["solo avisos de calidad", ["EsUsuarioCalidadAvisos"]],
    ["sin acceso, aunque tenga otros", ["EsUsuarioSinAcceso", "EsUsuarioAdministrador"]],
  ])("%s: 403 y no crea a la persona", async (_n, activos) => {
    const res = await identidad(pase({ permisos: permisos(...activos) }));
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "No tienes acceso a Expedientes. Pídelo a quien administra la Lanzadera." },
    ]);
    expect(await persona(501)).toEqual([]);
  });

  it("los permisos salen del pase en cada petición, no de la fila", async () => {
    await identidad(pase({ admin_general: true }));
    expect((await persona(501))[0]).toMatchObject({ perfil: "Consulta", es_admin: false });
    expect((await identidad(pase())).json()).toMatchObject({ perfil: "Consulta", esAdmin: false });
  });
});

describe("origen de las escrituras", () => {
  const soloPase = () => ({
    "x-lanzadera-pase": pase({ admin_general: true })["x-lanzadera-pase"],
  });
  const con = (cabeceras: Record<string, string>) =>
    escribir({ ...soloPase(), host: "web.invalid", ...cabeceras });

  it.each<[string, Record<string, string>]>([
    ["desde otra web", { "sec-fetch-site": "cross-site" }],
    ["desde otro subdominio", { "sec-fetch-site": "same-site" }],
    ["con el Origin de otra web", { origin: "https://otra.invalid" }],
    ["sin decir de dónde viene", {}],
  ])("%s: 403 y no escribe", async (_n, cabeceras) => {
    const res = await con(cabeceras);
    expect([res.statusCode, res.json(), escrituras]).toEqual([
      403,
      { error: "Petición rechazada: viene de otro sitio." },
      0,
    ]);
  });

  it.each<[string, Record<string, string>]>([
    ["Sec-Fetch-Site", { "sec-fetch-site": "same-origin" }],
    ["Origin", { origin: "https://web.invalid" }],
  ])("desde la propia web, según %s: escribe", async (_n, cabeceras) => {
    const res = await con(cabeceras);
    expect([res.statusCode, escrituras]).toEqual([200, 1]);
  });

  it.each<[string, Record<string, string>]>([
    ["sin decir de dónde viene", {}],
    ["con el origen de otra web", { "sec-fetch-site": "cross-site" }],
  ])("la entrada con contraseña también exige mismo origen: rechaza %s", async (_n, cabeceras) => {
    const conContrasena = await crearApp(bd, { plugins: [rutas] });
    try {
      const { cookie } = await sesionDe(conContrasena, TRAMITADORA);
      const res = await conContrasena.inject({
        method: "POST",
        url: "/api/pruebas/escribir",
        headers: { cookie, ...cabeceras },
      });
      expect([res.statusCode, escrituras]).toEqual([403, 0]);
    } finally {
      await conContrasena.close();
    }
  });

  it("el rechazo no deja ninguna fila, tampoco de quien no había entrado nunca ni suplantando", async () => {
    const filas = async () => ({
      personas: await personas(),
      auditoria: await bd.db.selectFrom("expedientes.auditoria").selectAll().execute(),
      avisos: await bd.db.selectFrom("expedientes.avisos_usuario").selectAll().execute(),
    });
    const antes = await filas();
    const suplantacion = { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo: "actuar" };
    for (const cabeceras of [pase(), pase({ suplantacion }), {}]) {
      const res = await escribir({
        ...cabeceras,
        "x-confirmar-actuar": "1",
        "sec-fetch-site": "cross-site",
      });
      expect(res.statusCode).toBe(403);
    }
    expect(await filas()).toEqual(antes);
  });

  it("una lectura no lo necesita: se puede llegar desde un enlace", async () => {
    const res = await identidad({ ...soloPase(), "sec-fetch-site": "cross-site" });
    expect(res.statusCode).toBe(200);
  });
});

describe("personas", () => {
  it("la primera petición la da de alta y las siguientes no escriben", async () => {
    const { usuarioId } = (await identidad(pase())).json();
    const alta = await persona(501);
    expect(alta).toEqual([
      {
        id: Number(usuarioId),
        email: "persona501@ejemplo.invalid",
        nombre: "Persona 501",
        perfil: "Consulta",
        es_admin: false,
        id_lanzadera: 501,
        usuario_red: "red501",
      },
    ]);
    const version = () =>
      sql<{ v: string }>`select xmin::text as v from expedientes.usuarios where id_lanzadera = 501`
        .execute(bd.db)
        .then((r) => r.rows);
    const antes = await version();
    await identidad(pase());
    expect(await version()).toEqual(antes);
  });

  it("muchas primeras peticiones a la vez crean una sola fila", async () => {
    const res = await Promise.all(Array.from({ length: 12 }, () => identidad(pase())));
    expect(res.map((r) => r.statusCode)).toEqual(Array(12).fill(200));
    expect(await persona(501)).toHaveLength(1);
  });

  it("actualiza el correo, el nombre y el usuario de red si cambian", async () => {
    await identidad(pase());
    const [antes] = await persona(501);
    await identidad(pase({ correo: "Nuevo@Ejemplo.invalid", nombre: "Otro", usuario_red: " " }));
    expect(await persona(501)).toEqual([
      { ...antes, email: "nuevo@ejemplo.invalid", nombre: "Otro", usuario_red: null },
    ]);
  });

  it("por correo enlaza una fila sin id de la Lanzadera, sin mirar mayúsculas ni espacios", async () => {
    const { id } = await sembrar({ email: "persona501@ejemplo.invalid" });
    const res = await identidad(pase({ correo: " Persona501@Ejemplo.INVALID " }));
    expect(res.json().usuarioId).toBe(String(id));
    expect((await persona(501)).map((p) => p.id)).toEqual([id]);
  });

  it.each([
    [
      "el correo es de una fila con otro id",
      [{ email: "persona501@ejemplo.invalid", id_lanzadera: 77 }],
    ],
    [
      "el id está en una fila y el correo en otra",
      [
        { email: "vieja@ejemplo.invalid", id_lanzadera: 501 },
        { email: "persona501@ejemplo.invalid" },
      ],
    ],
    [
      "el usuario de red es de otra persona, al darla de alta",
      [{ email: "otra@ejemplo.invalid", id_lanzadera: 77, usuario_red: "RED501" }],
    ],
    [
      "el usuario de red es de otra persona, al actualizarla",
      [
        { email: "persona501@ejemplo.invalid", id_lanzadera: 501 },
        { email: "otra@ejemplo.invalid", id_lanzadera: 77, usuario_red: "red501" },
      ],
    ],
  ])("409 y no cambia nada si %s", async (_n, filas) => {
    for (const fila of filas) await sembrar(fila);
    const antes = await personas();
    try {
      const res = await identidad(pase());
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({
        error:
          "Tus datos de la Lanzadera chocan con los de otra cuenta de Expedientes. Avisa a quien administra la aplicación.",
      });
      expect(await personas()).toEqual(antes);
    } finally {
      await bd.db.deleteFrom("expedientes.usuarios").where("nombre", "=", "Anterior").execute();
    }
  });

  it("a quien entra con el pase no le vale ninguna contraseña en el inicio provisional", async () => {
    await identidad(pase());
    const provisional = await crearApp(bd);
    try {
      for (const clave of ["!", PASSWORD_PRUEBAS]) {
        const res = await login(provisional, "persona501@ejemplo.invalid", clave);
        expect(res.statusCode).toBe(401);
      }
    } finally {
      await provisional.close();
    }
  });

  it("el rol de la web puede hacerlo con sus permisos, y no crear una cuenta de administración", async () => {
    const rol = `web_pase_${randomBytes(4).toString("hex")}`;
    const permisosWeb = readFileSync(
      new URL("../scripts/cert/grants-web.sql", import.meta.url),
      "utf8",
    )
      .split("\n")
      .filter((l) => l.startsWith("GRANT") && l.includes(" ON expedientes.usuarios "));
    await sql.raw(`create role ${rol}`).execute(bd.db);
    const comoRol = <T>(hacer: (trx: typeof bd.db) => Promise<T>) =>
      bd.db.transaction().execute(async (trx) => {
        await sql.raw(`set local role ${rol}`).execute(trx);
        return hacer(trx);
      });
    try {
      await sql.raw(`grant usage on schema expedientes to ${rol}`).execute(bd.db);
      for (const g of permisosWeb) await sql.raw(g.replace("<rol_web>", rol)).execute(bd.db);
      const datos = {
        idLanzadera: 501,
        correo: "a@ejemplo.invalid",
        nombre: "A",
        usuarioRed: null,
      };
      const id = await comoRol((trx) => enlazarPersona(trx, datos));
      expect(await comoRol((trx) => enlazarPersona(trx, { ...datos, nombre: "B" }))).toBe(id);
      await comoRol((trx) => enlazarActor(trx, { idLanzadera: 502, nombre: "C" }));
      // Quien suplantó antes de entrar: abre su propia transacción y bloquea las dos filas.
      const suya = await sembrar({ email: "c@ejemplo.invalid" });
      await bd.db.connection().execute(async (con) => {
        await sql.raw(`set role ${rol}`).execute(con);
        try {
          const datosC = { ...datos, idLanzadera: 502, correo: "c@ejemplo.invalid", nombre: "C" };
          expect(await enlazarPersona(con, datosC)).toBe(suya.id);
        } finally {
          await sql`reset role`.execute(con);
        }
      });
      await expect(
        comoRol((trx) =>
          sql`update expedientes.usuarios set es_admin = true where id = ${id}`.execute(trx),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await sql.raw(`drop owned by ${rol}`).execute(bd.db);
      await sql.raw(`drop role ${rol}`).execute(bd.db);
    }
  });
});

describe("suplantación", () => {
  const como = (modo: "ver" | "actuar") =>
    pase({
      permisos: permisos("EsUsuarioAdministrador"),
      suplantacion: { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo },
    });
  const auditoria = () =>
    bd.db
      .selectFrom("expedientes.auditoria")
      .select([
        "actor_id",
        "sujeto_id",
        "suplantacion_id",
        "metodo",
        "ruta",
        "resultado",
        "detalle",
      ])
      .orderBy("id")
      .execute();
  const ids = async () => ({
    actor_id: (await persona(502))[0]?.id,
    sujeto_id: (await persona(501))[0]?.id,
    suplantacion_id: null,
  });

  it("si este entorno no la permite, 401", async () => {
    const cerrada = await abrir(false);
    try {
      const res = await cerrada.inject({ url: "/api/me", headers: como("ver") });
      expect(res.statusCode).toBe(401);
    } finally {
      await cerrada.close();
    }
  });

  it("/api/me responde como la persona vista, sin motivo ni fin previsto", async () => {
    const res = await app.inject({ url: "/api/me", headers: como("ver") });
    const { actor_id, sujeto_id } = await ids();
    expect(res.json()).toMatchObject({
      usuario: { nombre: "Persona 501" },
      esAdmin: false,
      porLanzadera: true,
    });
    expect(res.json().suplantacion).toEqual({
      actor: { id: String(actor_id), nombre: "Admin 502" },
      sujeto: { id: String(sujeto_id), nombre: "Persona 501" },
      modo: "ver",
    });
  });

  it("«ver» no escribe, ni con la confirmación, y queda auditado", async () => {
    const res = await escribir({ ...como("ver"), "x-confirmar-actuar": "1" });
    expect([res.statusCode, escrituras]).toEqual([403, 0]);
    expect(await auditoria()).toEqual([
      {
        ...(await ids()),
        metodo: "POST",
        ruta: "/api/pruebas/escribir",
        resultado: 403,
        detalle: { modo: "ver" },
      },
    ]);
  });

  it("«actuar» exige la confirmación; con ella escribe, audita a las dos personas y avisa", async () => {
    const sin = await escribir(como("actuar"));
    expect([sin.statusCode, escrituras]).toEqual([428, 0]);
    const con = await escribir({ ...como("actuar"), "x-confirmar-actuar": "1" });
    expect([con.statusCode, escrituras]).toEqual([200, 1]);
    const comun = { ...(await ids()), metodo: "POST", ruta: "/api/pruebas/escribir" };
    expect(await auditoria()).toEqual([
      { ...comun, resultado: 428, detalle: { modo: "actuar" } },
      { ...comun, resultado: 200, detalle: { modo: "actuar", escritura: true } },
    ]);
    const propios = (await app.inject({ url: "/api/avisos", headers: pase() })).json();
    expect(propios.noLeidos).toBe(1);
    expect(propios.avisos.map((a: { texto: string }) => a.texto)).toEqual([
      "Admin 502 realizó POST /api/pruebas/escribir actuando como tú.",
    ]);
    // Quien suplanta no los ve.
    const suplantando = await app.inject({ url: "/api/avisos", headers: como("ver") });
    expect(suplantando.json()).toEqual({ avisos: [], noLeidos: 0 });
  });

  it("si la auditoría falla, 500 y no se escribe nada", async () => {
    await identidad(como("ver"));
    await limpiarEstado(bd.db);
    await sql`create function expedientes.falla_auditoria() returns trigger language plpgsql
      as $$ begin raise exception 'auditoria caida'; end $$`.execute(bd.db);
    await sql`create trigger falla_auditoria before insert on expedientes.auditoria
      for each row execute function expedientes.falla_auditoria()`.execute(bd.db);
    try {
      const res = await escribir({ ...como("actuar"), "x-confirmar-actuar": "1" });
      expect([res.statusCode, res.json(), escrituras]).toEqual([
        500,
        {
          error: expect.stringMatching(
            /^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/,
          ),
        },
        0,
      ]);
      expect(await auditoria()).toEqual([]);
      expect(await bd.db.selectFrom("expedientes.avisos_usuario").selectAll().execute()).toEqual(
        [],
      );
    } finally {
      await sql`drop function expedientes.falla_auditoria() cascade`.execute(bd.db);
    }
  });

  it.each(["ver", "actuar"] as const)(
    "en «%s» no se marcan como leídos los avisos de la persona vista",
    async (modo) => {
      await escribir({ ...como("actuar"), "x-confirmar-actuar": "1" });
      const [aviso] = (await app.inject({ url: "/api/avisos", headers: pase() })).json().avisos;
      const leer = (headers: Record<string, string>) =>
        app.inject({ method: "POST", url: `/api/avisos/${aviso.id}/leido`, headers });
      const res = await leer({ ...como(modo), "x-confirmar-actuar": "1" });
      expect([res.statusCode, res.json()]).toEqual([
        409,
        { error: "No puedes gestionar los avisos de otra persona mientras la ves." },
      ]);
      const quedan = async () =>
        (await app.inject({ url: "/api/avisos", headers: pase() })).json().noLeidos;
      expect(await quedan()).toBe(1);
      expect((await leer(pase())).statusCode).toBeLessThan(300);
      expect(await quedan()).toBe(0);
    },
  );

  it("la confirmación sin suplantación da 409", async () => {
    const res = await escribir({ ...pase(), "x-confirmar-actuar": "1" });
    expect([res.statusCode, escrituras]).toEqual([409, 0]);
  });

  it("quien suplanta sin haber entrado nunca conserva su fila cuando entra", async () => {
    await identidad(como("ver"));
    const [antes] = await persona(502);
    expect(antes?.email).toBe("lanzadera-502@pase.invalid");
    await identidad(
      pase({ sub: "502", correo: "admin502@ejemplo.invalid", usuario_red: "red502" }),
    );
    expect((await persona(502)).map((p) => [p.id, p.email])).toEqual([
      [antes?.id, "admin502@ejemplo.invalid"],
    ]);
  });
});

describe("quien suplantó antes de entrar y ya tenía cuenta", () => {
  const CORREO = "admin502@ejemplo.invalid";
  const viendo = () =>
    pase({ suplantacion: { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo: "ver" } });
  const suPase = () =>
    pase({ sub: "502", correo: CORREO, nombre: "Admin 502", usuario_red: "red502" });
  const deCorreo = async (email: string) => (await personas()).find((p) => p.email === email);
  const PROVISIONAL = "lanzadera-502@pase.invalid";

  afterEach(async () => {
    await limpiarEstado(bd.db);
    await bd.db
      .deleteFrom("expedientes.usuarios")
      .where((eb) =>
        eb.or([eb("nombre", "=", "Anterior"), eb("email", "in", [CORREO, PROVISIONAL])]),
      )
      .execute();
  });

  it("entra con su cuenta de siempre, y la fila provisional se queda con su auditoría", async () => {
    const { id } = await sembrar({ email: CORREO });
    await identidad(viendo());
    const provisional = await deCorreo(PROVISIONAL);
    const auditoria = () => bd.db.selectFrom("expedientes.auditoria").selectAll().execute();
    const antes = await auditoria();
    expect(antes.map((a) => a.actor_id)).toEqual([provisional?.id]);

    const res = await identidad(suPase());
    expect([res.statusCode, res.json().usuarioId]).toEqual([200, String(id)]);
    expect(await deCorreo(CORREO)).toMatchObject({ id, id_lanzadera: 502, usuario_red: "red502" });
    expect(await deCorreo(PROVISIONAL)).toEqual({ ...provisional, id_lanzadera: null });
    expect(await auditoria()).toEqual(antes);

    // Desde entonces, quien suplanta es su cuenta de siempre.
    await identidad(viendo());
    expect((await auditoria()).at(-1)?.actor_id).toBe(id);
  });

  it("queda en el registro, una vez y solo con identificadores", async () => {
    const lineas: string[] = [];
    const salida = { write: (linea: string) => void lineas.push(linea) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: salida,
      stderr: salida,
    });
    const { id } = await sembrar({ email: CORREO });
    const conRegistro = await crearApp(bd, {
      logger,
      plugins: [rutas],
      lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: true },
    });
    try {
      const url = "/api/pruebas/identidad";
      await conRegistro.inject({ url, headers: viendo() });
      const filaProvisional = (await deCorreo(PROVISIONAL))?.id;
      await conRegistro.inject({ url, headers: suPase() });
      await conRegistro.inject({ url, headers: suPase() });
      const notas = lineas.map((l) => JSON.parse(l)).filter((l) => l.event.action === "auth.pase");
      expect(notas.map((n) => n.details)).toEqual([
        { motivo: "fila_provisional_separada", idLanzadera: 502, filaProvisional, fila: id },
      ]);
      for (const dato of ["Admin 502", "Persona 501", "red502", ".invalid"]) {
        expect(JSON.stringify(notas)).not.toContain(dato);
      }
    } finally {
      await conRegistro.close();
    }
  });

  it("la fila provisional separada no sale en ninguna lista de personas", async () => {
    const { id } = await sembrar({ email: CORREO });
    await identidad(viendo());
    const listas = async () => {
      const resultados = await app.inject({
        url: "/api/catalogo/resultados",
        headers: pase({ admin_general: true }),
      });
      const provisional = await crearApp(bd);
      try {
        const personas = await provisional.inject({
          url: "/api/personas",
          headers: await sesionDe(provisional, ADMIN1),
        });
        const elegibles = await sql<{ id: number | null; nombre: string }>`
          select id, nombre from ${USUARIOS_ELEGIBLES} e`.execute(bd.db);
        const { calidad, seguridad } = await cargarCombos(bd.db, { calidad: 502, seguridad: 502 });
        const suyas = (lista: { id: number | null; nombre: string }[]) =>
          lista.filter((p) => p.nombre === "Admin 502").map((p) => p.id);
        return {
          catalogo: suyas(resultados.json().personas),
          personas: suyas(personas.json().personas),
          elegibles: suyas(elegibles.rows),
          calidad: suyas(calidad),
          seguridad: suyas(seguridad),
        };
      } finally {
        await provisional.close();
      }
    };
    const provisional = (await deCorreo(PROVISIONAL))?.id;
    // Mientras es la única fila de esa persona, sí sale.
    expect(await listas()).toMatchObject({ catalogo: [provisional], personas: [provisional] });

    await identidad(suPase());
    expect(await listas()).toEqual({
      catalogo: [id],
      personas: [id],
      elegibles: [502],
      calidad: [502],
      seguridad: [502],
    });
  });

  it("si otra entrada las está separando, la espera y no lo repite", async () => {
    const { id } = await sembrar({ email: CORREO });
    await identidad(viendo());
    const provisional = (await deCorreo(PROVISIONAL))?.id as number;
    const separadas: unknown[] = [];
    let segunda: Promise<number> | undefined;
    await bd.db.transaction().execute(async (trx) => {
      const poner = (fila: number, id_lanzadera: number | null) =>
        trx
          .updateTable("expedientes.usuarios")
          .set({ id_lanzadera })
          .where("id", "=", fila)
          .execute();
      await poner(provisional, null);
      await poner(id, 502);
      segunda = enlazarPersona(
        bd.db,
        { idLanzadera: 502, correo: CORREO, nombre: "Admin 502", usuarioRed: null },
        (filas) => separadas.push(filas),
      );
      // Hasta que la segunda espera por las filas que tiene esta transacción.
      await vi.waitFor(async () => {
        const { rows } = await sql`select 1 from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`.execute(bd.db);
        expect(rows).toHaveLength(1);
      });
    });
    expect(await segunda).toBe(id);
    expect(separadas).toEqual([]);
  });

  it("muchas entradas a la vez: entran todas y queda igual", async () => {
    const { id } = await sembrar({ email: CORREO });
    await identidad(viendo());
    const res = await Promise.all(
      Array.from({ length: 12 }, (_, i) => identidad(i % 3 === 2 ? viendo() : suPase())),
    );
    expect(res.map((r) => r.statusCode)).toEqual(Array(12).fill(200));
    expect(await persona(502)).toMatchObject([{ id, email: CORREO }]);
    expect(await deCorreo(PROVISIONAL)).toMatchObject({ id_lanzadera: null });
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "la fila con su id no tiene el correo provisional",
      async () => {
        await sembrar({ email: "vieja@ejemplo.invalid", id_lanzadera: 502 });
        await sembrar({ email: CORREO });
      },
    ],
    [
      "el correo provisional es el de otro id",
      async () => {
        await sembrar({ email: "lanzadera-503@pase.invalid", id_lanzadera: 502 });
        await sembrar({ email: CORREO });
      },
    ],
    [
      "la cuenta de su correo ya es de otra persona de la Lanzadera",
      async () => {
        await sembrar({ email: CORREO, id_lanzadera: 77 });
        await identidad(viendo());
      },
    ],
    [
      "su usuario de red es de otra persona",
      async () => {
        await sembrar({ email: CORREO });
        await sembrar({ email: "otra@ejemplo.invalid", id_lanzadera: 77, usuario_red: "RED502" });
        await identidad(viendo());
      },
    ],
  ])("sigue siendo 409 y no cambia nada si %s", async (_n, preparar) => {
    await preparar();
    const antes = await personas();
    expect((await identidad(suPase())).statusCode).toBe(409);
    expect(await personas()).toEqual(antes);
  });

  it("la fila provisional solo puede tener auditoría: ninguna otra tabla la señala", async () => {
    await sembrar({ email: CORREO });
    const actuando = () => ({
      ...pase({
        permisos: permisos("EsUsuarioAdministrador"),
        suplantacion: { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo: "actuar" },
      }),
      "x-confirmar-actuar": "1",
    });
    const funcion = (await app.inject({ url: "/api/catalogo", headers: pase() })).json()
      .funciones[0].id;
    // Lo que antes se guardaba a nombre de alguien está cerrado: quien suplanta ya no deja nada en esas tablas.
    const hechas = await Promise.all([
      app.inject({
        method: "PUT",
        url: `/api/catalogo/respuestas/${funcion}`,
        headers: actuando(),
        payload: { decision: "queda", comentario: "" },
      }),
      app.inject({
        method: "PUT",
        url: "/api/catalogo/terminado",
        headers: actuando(),
        payload: { terminado: true },
      }),
    ]);
    expect(hechas.map((r) => r.statusCode)).toEqual([410, 410]);
    const { rows: claves } = await sql<{ tabla: string; columna: string }>`
      SELECT c.conrelid::regclass::text AS tabla, a.attname AS columna FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = 'expedientes.usuarios'::regclass`.execute(bd.db);
    const id = (await deCorreo(PROVISIONAL))?.id;
    const con: string[] = [];
    for (const { tabla, columna } of claves) {
      const { rows } = await sql`SELECT 1 FROM ${sql.table(tabla)} WHERE ${sql.ref(columna)} = ${id}
        LIMIT 1`.execute(bd.db);
      if (rows.length > 0) con.push(`${tabla}.${columna}`);
    }
    expect(claves.map((c) => `${c.tabla}.${c.columna}`).sort()).toEqual([
      "expedientes.auditoria.actor_id",
      "expedientes.auditoria.sujeto_id",
      "expedientes.avisos_usuario.usuario_id",
      "expedientes.catalogo_cierres.usuario_id",
      "expedientes.catalogo_respuestas.usuario_id",
      "expedientes.catalogo_respuestas_anteriores.usuario_id",
      "expedientes.sesiones.usuario_id",
      "expedientes.suplantaciones.actor_id",
      "expedientes.suplantaciones.sujeto_id",
    ]);
    expect(con).toEqual(["expedientes.auditoria.actor_id"]);
  });
});

describe("identificadores que no caben en la base", () => {
  const MAXIMO = 2_147_483_647;
  it("el mayor posible entra; uno más, 409 y no crea a nadie", async () => {
    expect((await identidad(pase({ sub: String(MAXIMO) }))).statusCode).toBe(200);
    await bd.db.deleteFrom("expedientes.usuarios").where("id_lanzadera", "=", MAXIMO).execute();
    const antes = await personas();
    for (const cabeceras of [
      pase({ sub: String(MAXIMO + 1) }),
      pase({
        suplantacion: { actor_id_lanzadera: "9999999999", actor_nombre: "Admin", modo: "ver" },
      }),
    ]) {
      const res = await identidad(cabeceras);
      expect([res.statusCode, res.json()]).toEqual([
        409,
        {
          error:
            "Expedientes no puede usar tu cuenta de la Lanzadera. Avisa a quien la administra.",
        },
      ]);
    }
    expect(await personas()).toEqual(antes);
  });
});

describe("siembra", () => {
  const CORREO = "persona501@ejemplo.invalid";
  const sembrarDemo = (conPase: boolean) =>
    sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS, { tramitadora: CORREO }, conPase);

  it("con el pase, la cuenta de demostración de una persona real entra y conserva su enlace al resembrar", async () => {
    await sembrarDemo(false);
    expect((await identidad(pase())).statusCode).toBe(409);

    // Una base recién creada: la cuenta nace sin mapeo y su primer pase la enlaza.
    await bd.db.deleteFrom("expedientes.usuarios").where("email", "=", CORREO).execute();
    await sembrarDemo(true);
    const [demo] = (await personas()).filter((p) => p.email === CORREO);
    expect(demo).toMatchObject({ id_lanzadera: null, usuario_red: null });
    expect((await identidad(pase())).json().usuarioId).toBe(String(demo?.id));

    await sembrarDemo(true);
    expect(await persona(501)).toMatchObject([
      { id: demo?.id, email: CORREO, usuario_red: "red501" },
    ]);
    // Las demás siguen con su mapeo sintético.
    const sinMapeo = (await personas()).filter((p) => p.id_lanzadera === null);
    expect(sinMapeo).toEqual([]);
  });
});

describe("configuración", () => {
  const config = (extra: Record<string, string>) =>
    loadConfig({
      DATABASE_URL: "postgres://x",
      SESSION_SECRET: randomBytes(32).toString("hex"),
      ...extra,
    } as NodeJS.ProcessEnv).lanzadera;

  it.each(["development", "test"])(
    "en %s, sin LANZADERA_JWKS, hay inicio de sesión provisional",
    (NODE_ENV) => {
      expect(config({ NODE_ENV })).toBeUndefined();
      expect(config({ NODE_ENV, LANZADERA_JWKS: " " })).toBeUndefined();
    },
  );

  it("con NODE_ENV vacío no arranca", () => {
    expect(() => config({ NODE_ENV: "" })).toThrow("NODE_ENV");
  });

  it.each([{ NODE_ENV: "production" }, { NODE_ENV: "pruebas" }, { NODE_ENV: "Development" }, {}])(
    "con %j, sin LANZADERA_JWKS no arranca",
    (entorno) => {
      for (const extra of [{}, { LANZADERA_JWKS: " " }]) {
        expect(() => config({ ...entorno, ...extra } as Record<string, string>)).toThrow(
          "LANZADERA_JWKS es obligatoria",
        );
      }
    },
  );

  it("con él, la suplantación está apagada si no se pide", () => {
    const LANZADERA_JWKS = JSON.stringify(lanzadera.jwks);
    expect(config({ LANZADERA_JWKS })).toEqual({
      jwks: lanzadera.jwks,
      suplantacionPermitida: false,
    });
    expect(config({ LANZADERA_JWKS, SUPLANTACION_PERMITIDA: "1" })?.suplantacionPermitida).toBe(
      true,
    );
  });

  it.each(["{", '{"keys":[]}', "[]"])("rechaza LANZADERA_JWKS=%s", (LANZADERA_JWKS) => {
    expect(() => config({ LANZADERA_JWKS })).toThrow();
  });

  it("con una clave que no vale, la aplicación no se crea", async () => {
    const jwks = { keys: [{ kty: "RSA" }] } as unknown as typeof lanzadera.jwks;
    await expect(
      crearApp(bd, { lanzadera: { jwks, suplantacionPermitida: false } }),
    ).rejects.toThrow("solo se admite EC P-256");
  });
});
