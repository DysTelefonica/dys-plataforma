import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BLOQUEO_MS, MAX_FALLOS } from "../src/server/auth.js";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { AMBITOS } from "../src/shared/ambitos.js";
import {
  conBd,
  ELENA,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  quitarPermisos,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";
import {
  type Cabeceras,
  CONTRASENA,
  crearAppConTokens,
  sha256,
  todoElEsquema,
} from "./tokens-ayudas.js";

let app: FastifyInstance;
let ahora: Date;
let lucia: Cabeceras;
let marta: Cabeceras;
let jorge: Cabeceras;

const TAREAS_LEER = "tablero.tareas:leer";
const MOTIVO = "Comprobar los tokens de otra persona";

/** Lucía, Marta y Jorge están en la lista; Elena no. */
async function abrir(opciones = {}, vaciar = true) {
  app = await crearAppConTokens([LUCIA, MARTA, JORGE], { ahora: () => ahora, ...opciones }, vaciar);
  [lucia, marta, jorge] = [
    await sesionDe(app, LUCIA),
    await sesionDe(app, MARTA),
    await sesionDe(app, JORGE),
  ];
}

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  await abrir();
});
afterEach(() => app.close());

const get = (url: string, headers: Cabeceras) => app.inject({ url, headers });
const post = (url: string, headers: Cabeceras, payload?: object) =>
  app.inject({ method: "POST", url, headers, payload });
const valido = (correo: string, extra: object = {}) => ({
  nombre: "Asistente de prueba",
  dias: 90,
  ambitos: [TAREAS_LEER],
  contrasena: CONTRASENA(correo),
  ...extra,
});
const crear = (headers: Cabeceras, correo: string, extra: object = {}) =>
  post("/api/tokens", headers, valido(correo, extra));
const crearComoLucia = (extra: object = {}) => crear(lucia, LUCIA, extra);

const filas = () =>
  conBd((db) => db.selectFrom("tokens_personales").selectAll().orderBy("id").execute());
const auditoria = () =>
  conBd((db) =>
    db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .where("accion", "in", ["token_creado", "token_retirado"])
      .orderBy("id")
      .execute(),
  );
const cuenta = (correo: string) =>
  conBd((db) =>
    db.selectFrom("usuarios").selectAll().where("email", "=", correo).executeTakeFirstOrThrow(),
  );
const creado = async (headers = lucia, correo = LUCIA, extra: object = {}) => {
  const res = await crear(headers, correo, extra);
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: number; valor: string; ambitos: string[]; caducaEn: string };
};

describe("S1: quién", () => {
  const RUTAS = [
    ["GET", "/api/tokens/catalogo"],
    ["GET", "/api/tokens"],
    ["POST", "/api/tokens"],
    ["POST", "/api/tokens/1/retirar"],
    ["GET", "/api/admin/tokens"],
  ] as const;

  it.each([
    ["sin definir", undefined],
    ["vacía", []],
  ])("con la lista %s, ni rutas ni entrada en el menú", async (_caso, lista) => {
    await app.close();
    app = await crearAppConTokens(lista);
    const [cabeceras, antes] = [await sesionDe(app, MARTA), await filas()];
    for (const [method, url] of RUTAS) {
      const res = await app.inject({ method, url, headers: cabeceras, payload: valido(MARTA) });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    expect((await get("/api/me", cabeceras)).json().tokens).toBe(false);
    expect(await filas()).toEqual(antes);
  });

  it("quien no está en la lista no ve la entrada y recibe 403 en todas las rutas", async () => {
    const elena = await sesionDe(app, ELENA);
    expect((await get("/api/me", elena)).json().tokens).toBe(false);
    for (const [method, url] of RUTAS) {
      const res = await app.inject({ method, url, headers: elena, payload: valido(ELENA) });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(await filas()).toEqual([]);
    expect((await cuenta(ELENA)).fallos_login).toBe(0);
  });

  it("quien está en la lista ve la entrada; sin sesión, 401", async () => {
    for (const cabeceras of [lucia, marta, jorge]) {
      expect((await get("/api/me", cabeceras)).json().tokens).toBe(true);
    }
    for (const [method, url] of RUTAS) {
      expect((await app.inject({ method, url })).statusCode, `${method} ${url}`).toBe(401);
    }
  });

  describe("TOKENS_PERSONAS", () => {
    const configurar = (valor?: string) =>
      loadConfig({
        DATABASE_URL: loadDatabaseUrl(),
        SESSION_SECRET: "NO-USAR-e3327-xxxxxxxxxxxxxxxxxxxxxxxxxx",
        ...(valor === undefined ? {} : { TOKENS_PERSONAS: valor }),
      }).tokensPersonas;

    it("son enteros positivos separados por comas; ausente o vacía, ninguno", () => {
      expect(configurar(" 7, 12 ,7")).toEqual([7, 12]);
      expect(configurar("")).toEqual([]);
      expect(configurar("  ")).toEqual([]);
      expect(configurar()).toEqual([]);
    });

    it.each(["abc", "0", "-3", "1.5", "1,,2", "7;8", "99999999999", "1e3", "0x10"])(
      "un valor no válido (%s) impide arrancar y el error no lo repite",
      (valor) => {
        let error: unknown;
        try {
          configurar(valor);
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(Error);
        const texto = `${(error as Error).message}${JSON.stringify(error)}`;
        expect(texto).toContain("TOKENS_PERSONAS");
        expect(texto).not.toContain(valor);
      },
    );
  });
});

describe("S2: nunca suplantando", () => {
  it("con «Ver como» y «Actuar como» no se ven, crean ni retiran, y /api/me no lo ofrece", async () => {
    const propio = await creado();
    const antes = { filas: await filas(), auditoria: await auditoria() };
    const sujetoId = (await cuenta(LUCIA)).id;
    const iniciar = await post("/api/suplantacion", marta, {
      sujetoId,
      motivo: MOTIVO,
      minutos: 15,
    });
    expect(iniciar.statusCode).toBeLessThan(300);
    const confirmada = { ...marta, "x-confirmar-actuar": "1" };

    const comprobar = async (cabeceras: Cabeceras) => {
      expect((await get("/api/me", cabeceras)).json().tokens).toBe(false);
      for (const url of ["/api/tokens", "/api/tokens/catalogo", "/api/admin/tokens"]) {
        expect((await get(url, cabeceras)).statusCode, url).toBe(403);
      }
      const nueva = await post("/api/tokens", cabeceras, valido(LUCIA));
      expect(nueva.statusCode).toBe(403);
      const retirar = await post(`/api/tokens/${propio.id}/retirar`, cabeceras);
      expect(retirar.statusCode).toBe(403);
    };
    await comprobar(marta);
    expect((await post("/api/suplantacion/actuar", marta, { motivo: MOTIVO })).statusCode).toBe(
      200,
    );
    await comprobar(confirmada);
    expect(await filas()).toEqual(antes.filas);
    expect(await auditoria()).toEqual(antes.auditoria);
    expect((await cuenta(LUCIA)).fallos_login).toBe(0);
  });
});

describe("S3: crear", () => {
  it("devuelve el token y guarda solo lo necesario", async () => {
    const res = await crearComoLucia({ nombre: "  Asistente del portátil  ", dias: 30 });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    const token = res.json();
    const [fila] = await filas();
    expect(token).toEqual({
      id: fila?.id,
      nombre: "Asistente del portátil",
      principio: token.valor.slice(4, 8),
      ambitos: [TAREAS_LEER],
      creadoEn: ahora.toISOString(),
      caducaEn: new Date(ahora.getTime() + 30 * 86_400_000).toISOString(),
      diasRestantes: 30,
      ultimoUso: null,
      valor: token.valor,
    });
    expect(fila).toMatchObject({
      usuario_id: (await cuenta(LUCIA)).id,
      nombre: "Asistente del portátil",
      huella: sha256(token.valor),
      principio: token.valor.slice(4, 8),
      ambitos: [TAREAS_LEER],
      creado_en: ahora,
      caduca_en: new Date(token.caducaEn),
      retirado_en: null,
      retirado_por: null,
      ultimo_uso: null,
    });
  });

  it.each([
    ["sin nombre", { nombre: "" }, "nombre"],
    ["con un nombre de espacios", { nombre: "   " }, "nombre"],
    ["con un nombre de 61 caracteres", { nombre: "a".repeat(61) }, "nombre"],
    ["con un salto de línea en el nombre", { nombre: "uno\ndos" }, "nombre"],
    ["con un tabulador en el nombre", { nombre: "uno\tdos" }, "nombre"],
    ["con un nombre que no es texto", { nombre: 7 }, "nombre"],
    ["con otra caducidad", { dias: 60 }, "dias"],
    ["sin caducidad", { dias: undefined }, "dias"],
    ["sin ningún ámbito", { ambitos: [] }, "ambitos"],
    ["con ámbitos que no son una lista", { ambitos: TAREAS_LEER }, "ambitos"],
    ["sin contraseña", { contrasena: "" }, "contrasena"],
  ])("rechaza crear %s, sin contar un fallo de contraseña", async (_caso, extra, campo) => {
    const res = await crearComoLucia(extra);
    expect(res.statusCode).toBe(400);
    expect(res.json().campo).toBe(campo);
    expect(typeof res.json().error).toBe("string");
    expect(await filas()).toEqual([]);
    expect(await auditoria()).toEqual([]);
    expect((await cuenta(LUCIA)).fallos_login).toBe(0);
  });

  it("acepta un nombre de 60 caracteres, con acentos y emojis", async () => {
    const nombre = `${"ñ".repeat(58)}🙂`;
    expect([...nombre]).toHaveLength(59);
    expect((await crearComoLucia({ nombre: `${nombre}á` })).statusCode).toBe(201);
    expect((await filas())[0]?.nombre).toBe(`${nombre}á`);
  });

  it("una contraseña equivocada cuenta como en el cambio de contraseña, y no crea nada", async () => {
    const antes = await cuenta(LUCIA);
    const res = await crearComoLucia({ contrasena: "no-es-esta-1" });
    expect(res.statusCode).toBe(400);
    // Nunca un 401: la web lo entendería como una sesión caducada.
    expect(res.json()).toEqual({ error: "La contraseña no es correcta.", campo: "contrasena" });
    expect(await filas()).toEqual([]);
    expect(await auditoria()).toEqual([]);
    expect((await cuenta(LUCIA)).fallos_login).toBe(antes.fallos_login + 1);
    const rechazo = await conBd((db) =>
      db
        .selectFrom("accesos_sesion")
        .select("motivo")
        .where("usuario_id", "=", antes.id)
        .where("evento", "=", "rechazo")
        .execute(),
    );
    expect(rechazo.map((r) => r.motivo)).toEqual(["contrasena"]);
  });

  it("comparte con el inicio de sesión los límites y el bloqueo", async () => {
    expect((await login(app, LUCIA, "no-es-esta-1")).statusCode).toBe(401);
    for (let i = 1; i < MAX_FALLOS; i += 1) {
      expect((await crearComoLucia({ contrasena: "no-es-esta-1" })).statusCode).toBe(400);
    }
    const bloqueada = await crearComoLucia();
    expect(bloqueada.statusCode).toBe(429);
    expect(bloqueada.json().error).not.toContain(CONTRASENA(LUCIA));
    expect(await filas()).toEqual([]);
    expect((await cuenta(LUCIA)).fallos_login).toBe(MAX_FALLOS);

    ahora = new Date(ahora.getTime() + BLOQUEO_MS);
    lucia = await sesionDe(app, LUCIA);
    expect((await crearComoLucia()).statusCode).toBe(201);
    expect((await cuenta(LUCIA)).fallos_login).toBe(0);
  });

  it("deja como mucho 10 tokens vivos por persona, también con peticiones a la vez", async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 14 }, (_, i) => crearComoLucia({ nombre: `Token ${i}` })),
    );
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados).toEqual([...Array(10).fill(201), ...Array(4).fill(409)]);
    expect(respuestas.find((r) => r.statusCode === 409)?.json().error).toMatch(/10 tokens/);
    expect(await filas()).toHaveLength(10);
    expect(await auditoria()).toHaveLength(10);
    // La de otra persona es aparte, y retirar uno deja sitio.
    expect((await crear(marta, MARTA)).statusCode).toBe(201);
    const [primero] = await filas();
    expect((await post(`/api/tokens/${primero?.id}/retirar`, lucia)).statusCode).toBe(204);
    expect((await crearComoLucia()).statusCode).toBe(201);
    expect((await crearComoLucia()).statusCode).toBe(409);
  });

  it("los caducados no cuentan como vivos", async () => {
    for (let i = 0; i < 10; i += 1) await creado(lucia, LUCIA, { dias: 30 });
    expect((await crearComoLucia()).statusCode).toBe(409);
    ahora = new Date(ahora.getTime() + 31 * 86_400_000);
    lucia = await sesionDe(app, LUCIA);
    expect((await crearComoLucia()).statusCode).toBe(201);
  });

  it("es una sola transacción: si falla la auditoría no queda ningún token", async () => {
    await conBd((db) =>
      sql`ALTER TABLE lanzadera.auditoria_administracion
        ADD CONSTRAINT prueba_sin_token CHECK (accion <> 'token_creado') NOT VALID`.execute(db),
    );
    try {
      expect((await crearComoLucia()).statusCode).toBe(500);
    } finally {
      await conBd((db) =>
        sql`ALTER TABLE lanzadera.auditoria_administracion DROP CONSTRAINT prueba_sin_token`.execute(
          db,
        ),
      );
    }
    expect(await filas()).toEqual([]);
  });
});

describe("S4: el valor", () => {
  it("es dys_ y 32 bytes al azar en base64url, distinto cada vez", async () => {
    const [a, b] = [await creado(), await creado()];
    for (const { valor } of [a, b]) expect(valor).toMatch(/^dys_[A-Za-z0-9_-]{43}$/);
    expect(a.valor).not.toBe(b.valor);
  });

  it("no está en la base, ni en la auditoría, ni en el registro, ni en ninguna otra respuesta", async () => {
    await app.close();
    const { lineas, logger } = registroEnMemoria();
    await abrir({ logger });
    const { valor, id } = await creado();
    const respuestas = [
      await get("/api/tokens", lucia),
      await get("/api/tokens/catalogo", lucia),
      await get("/api/admin/tokens", marta),
      await get("/api/me", lucia),
      await crearComoLucia({ contrasena: "no-es-esta-1" }),
      await crearComoLucia({ nombre: "" }),
      await post(`/api/tokens/${id}/retirar`, lucia),
      await post(`/api/tokens/${id}/retirar`, jorge),
      await get("/api/tokens", lucia),
    ];
    // De lo que sigue al principio (4 caracteres) no queda nada que se pueda aprovechar.
    const resto = valor.slice(8);
    for (const res of respuestas) {
      expect(res.body).not.toContain(valor);
      expect(res.body).not.toContain(resto);
      expect(JSON.stringify(res.headers)).not.toContain(resto);
    }
    const guardado = await todoElEsquema();
    expect(guardado).not.toContain(valor);
    expect(guardado).not.toContain(resto);
    const registro = lineas.join("\n");
    expect(registro).toContain("/api/tokens");
    for (const dato of [valor, resto, sha256(valor), CONTRASENA(LUCIA), "no-es-esta-1"]) {
      expect(registro).not.toContain(dato);
    }
  });
});

describe("S5 y S6: ámbitos", () => {
  const catalogo = async (headers: Cabeceras) => {
    const res = await get("/api/tokens/catalogo", headers);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    return res.json().aplicaciones as {
      clave: string;
      disponible: boolean;
      partes: { clave: string; niveles: string[] }[];
    }[];
  };
  const claves = async (headers: Cabeceras) => (await catalogo(headers)).map((a) => a.clave);

  it("ofrece solo las aplicaciones en las que la persona entra; Personas y Permisos, a quien administra", async () => {
    expect(await claves(lucia)).toEqual(["tablero", "expedientes", "nc"]);
    expect(await claves(jorge)).toEqual(["tablero", "expedientes"]);
    expect(await claves(marta)).toEqual(["tablero", "expedientes", "nc", "personas", "permisos"]);
    await quitarPermisos(JORGE);
    expect(await claves(jorge)).toEqual([]);
  });

  it("el tablero, Expedientes, Personas y Permisos están disponibles y el resto sale como «Todavía no»", async () => {
    const disponibles = (await catalogo(marta)).map((a) => [a.clave, a.disponible]);
    expect(disponibles).toEqual([
      ["tablero", true],
      ["expedientes", true],
      ["nc", false],
      ["personas", true],
      ["permisos", true],
    ]);
  });

  it("las partes del tablero tienen los niveles que tienen", async () => {
    const tablero = (await catalogo(lucia)).find((a) => a.clave === "tablero");
    expect(tablero?.partes.map((p) => [p.clave, p.niveles])).toEqual([
      ["tareas", ["leer", "cambiar"]],
      ["vinculos", ["leer", "cambiar"]],
      ["aprobar", ["cambiar"]],
      ["catalogo", ["leer", "cambiar"]],
      ["informes", ["leer"]],
    ]);
  });

  it("guarda la lista exacta, y tareas:cambiar solo no incluye aprobar", async () => {
    const solo = await creado(lucia, LUCIA, { ambitos: ["tablero.tareas:cambiar"] });
    expect(solo.ambitos).toEqual(["tablero.tareas:cambiar"]);
    const todo = [
      "tablero.tareas:cambiar",
      "tablero.vinculos:cambiar",
      "tablero.aprobar:cambiar",
      "tablero.catalogo:cambiar",
      "tablero.informes:leer",
    ];
    // Se guarda en el orden del catálogo, pida como pida.
    const entero = await creado(lucia, LUCIA, { ambitos: [...todo].reverse() });
    expect(entero.ambitos).toEqual(todo);
    expect((await filas()).map((f) => f.ambitos)).toEqual([["tablero.tareas:cambiar"], todo]);
  });

  it.each([
    ["otra aplicación que todavía no está disponible", ["nc.no-conformidades:leer"]],
    [
      "un nivel de Expedientes que todavía no se ofrece (solo lectura)",
      ["expedientes.expedientes:cambiar"],
    ],
    ["una de Personas sin administrar", ["personas.datos:leer"]],
    ["una de Permisos sin administrar", ["permisos.aplicaciones:cambiar"]],
    ["una aplicación que no existe", ["otra.cosa:leer"]],
    ["una parte que no existe", ["tablero.nada:leer"]],
    ["un nivel que no existe", ["tablero.tareas:borrar"]],
    ["un nivel que la parte no tiene (aprobar solo cambia)", ["tablero.aprobar:leer"]],
    ["un nivel que la parte no tiene (informes solo lee)", ["tablero.informes:cambiar"]],
    ["un ámbito repetido", [TAREAS_LEER, TAREAS_LEER]],
    ["leer y cambiar de la misma parte", [TAREAS_LEER, "tablero.tareas:cambiar"]],
    ["un texto cualquiera", ["todo"]],
    ["un ámbito válido y otro no", [TAREAS_LEER, "personas.datos:leer"]],
  ])("rechaza %s, sin crear nada", async (_caso, ambitos) => {
    const res = await crearComoLucia({ ambitos });
    expect(res.statusCode).toBe(400);
    expect(res.json().campo).toBe("ambitos");
    expect(await filas()).toEqual([]);
    expect(await auditoria()).toEqual([]);
    expect((await cuenta(LUCIA)).fallos_login).toBe(0);
  });

  it("una persona con acceso a Expedientes puede crear ámbitos de solo lectura; sin acceso, se rechaza", async () => {
    const exp = await creado(lucia, LUCIA, {
      ambitos: [
        "expedientes.expedientes:leer",
        "expedientes.suministradores:leer",
        "expedientes.documentos:leer",
        "expedientes.tareas:leer",
      ],
    });
    expect(exp.ambitos).toEqual([
      "expedientes.expedientes:leer",
      "expedientes.suministradores:leer",
      "expedientes.documentos:leer",
      "expedientes.tareas:leer",
    ]);

    // Quitamos Expedientes a Jorge (manteniendo acceso a otra app como Condor) y ya no puede pedir expedientes.*.
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
        WHERE lower(btrim(correousuario)) = lower(${JORGE}) AND idaplicacion = 19`.execute(db),
    );
    const sinAcceso = await crear(jorge, JORGE, { ambitos: ["expedientes.expedientes:leer"] });
    expect(sinAcceso.statusCode).toBe(400);
    expect(sinAcceso.json().campo).toBe("ambitos");
  });

  it("quien administra puede crear ámbitos de Personas y Permisos, pero no los que todavía no están disponibles", async () => {
    for (const ambito of ["nc.no-conformidades:leer"]) {
      expect((await crear(marta, MARTA, { ambitos: [ambito] })).statusCode).toBe(400);
    }
    expect(await filas()).toEqual([]);
    const creadoAdmin = await creado(marta, MARTA, {
      ambitos: ["personas.datos:leer", "permisos.administracion-global:cambiar"],
    });
    expect(creadoAdmin.ambitos).toEqual([
      "personas.datos:leer",
      "permisos.administracion-global:cambiar",
    ]);
  });

  it("sin acceso a ninguna aplicación no se puede crear nada", async () => {
    await quitarPermisos(JORGE);
    const res = await crear(jorge, JORGE);
    expect(res.statusCode).toBe(400);
    expect(await filas()).toEqual([]);
  });

  it("nunca más que la persona: si pierde el acceso, ya no puede crear con él", async () => {
    await creado(jorge, JORGE);
    await quitarPermisos(JORGE);
    expect((await crear(jorge, JORGE)).statusCode).toBe(400);
  });

  it("un ámbito nuevo en el catálogo no entra en los tokens ya creados, ni con «Leer todo»", async () => {
    const leerTodo = [
      "tablero.tareas:leer",
      "tablero.vinculos:leer",
      "tablero.catalogo:leer",
      "tablero.informes:leer",
    ];
    const { id } = await creado(lucia, LUCIA, { ambitos: leerTodo });
    const tablero = AMBITOS.find((a) => a.clave === "tablero");
    const partes = tablero?.partes as { clave: string; nombre: string; niveles: string[] }[];
    partes.push({ clave: "nueva", nombre: "Nueva", niveles: ["leer", "cambiar"] });
    try {
      const nueva = await creado(lucia, LUCIA, { ambitos: ["tablero.nueva:leer"] });
      expect(nueva.ambitos).toEqual(["tablero.nueva:leer"]);
      const listado = (await get("/api/tokens", lucia)).json().tokens as {
        id: number;
        ambitos: string[];
      }[];
      expect(listado.find((t) => t.id === id)?.ambitos).toEqual(leerTodo);
      expect((await filas()).find((f) => f.id === id)?.ambitos).toEqual(leerTodo);
    } finally {
      partes.pop();
    }
  });
});

describe("S5: TOKENS_AMBITOS_APAGADOS", () => {
  const configurar = (valor?: string) =>
    loadConfig({
      DATABASE_URL: loadDatabaseUrl(),
      SESSION_SECRET: "NO-USAR-e3327-xxxxxxxxxxxxxxxxxxxxxxxxxx",
      ...(valor === undefined ? {} : { TOKENS_AMBITOS_APAGADOS: valor }),
    }).tokensAmbitosApagados;

  it("son partes aplicacion.parte separadas por comas; ausente o vacía, ninguna", () => {
    expect(configurar(" tablero.catalogo , nc.informes,tablero.catalogo ")).toEqual([
      "tablero.catalogo",
      "nc.informes",
    ]);
    expect(configurar("")).toEqual([]);
    expect(configurar()).toEqual([]);
  });

  it.each([
    "tablero.nada",
    "tablero",
    "tablero.catalogo:leer",
    "otra.cosa",
    "tablero.catalogo,,nc.informes",
    "tablero.catalogo;nc.informes",
    "tablero.catalogo.mas",
  ])("un valor desconocido (%s) impide arrancar y el error nombra la variable", (valor) => {
    expect(() => configurar(valor)).toThrow(/TOKENS_AMBITOS_APAGADOS/);
  });

  const partesDelTablero = async (headers: Cabeceras) => {
    const res = await get("/api/tokens/catalogo", headers);
    const tablero = res
      .json()
      .aplicaciones.find((a: { clave: string }) => a.clave === "tablero") as {
      disponible: boolean;
      partes: { clave: string; disponible: boolean }[];
    };
    return {
      disponible: tablero.disponible,
      partes: tablero.partes.map((p) => [p.clave, p.disponible]),
    };
  };

  it("lo apagado sale como «Todavía no» y el servidor lo rechaza; lo demás sigue igual", async () => {
    await app.close();
    await abrir({ tokensAmbitosApagados: ["tablero.catalogo"] });
    expect(await partesDelTablero(lucia)).toEqual({
      disponible: true,
      partes: [
        ["tareas", true],
        ["vinculos", true],
        ["aprobar", true],
        ["catalogo", false],
        ["informes", true],
      ],
    });
    for (const ambitos of [["tablero.catalogo:leer"], ["tablero.catalogo:cambiar", TAREAS_LEER]]) {
      const res = await crearComoLucia({ ambitos });
      expect(res.statusCode).toBe(400);
      expect(res.json().campo).toBe("ambitos");
    }
    expect(await filas()).toEqual([]);
    expect((await cuenta(LUCIA)).fallos_login).toBe(0);
    const resto = await creado(lucia, LUCIA, {
      ambitos: ["tablero.tareas:cambiar", "tablero.informes:leer"],
    });
    expect(resto.ambitos).toEqual(["tablero.tareas:cambiar", "tablero.informes:leer"]);
  });

  it("sin ninguna parte disponible, la aplicación tampoco, y no se puede crear con ella", async () => {
    await app.close();
    const todas = ["tareas", "vinculos", "aprobar", "catalogo", "informes"].map(
      (p) => `tablero.${p}`,
    );
    await abrir({ tokensAmbitosApagados: todas });
    const { disponible } = await partesDelTablero(lucia);
    expect(disponible).toBe(false);
    expect((await crearComoLucia()).statusCode).toBe(400);
  });

  it("no toca los tokens que ya existen: guardan la lista de su día", async () => {
    const { id } = await creado(lucia, LUCIA, { ambitos: ["tablero.catalogo:cambiar"] });
    await app.close();
    // Como un reinicio con otra configuración: la base y las sesiones siguen.
    await abrir({ tokensAmbitosApagados: ["tablero.catalogo"] }, false);
    const lista = (await get("/api/tokens", lucia)).json().tokens as {
      id: number;
      ambitos: string[];
    }[];
    expect(lista.find((t) => t.id === id)?.ambitos).toEqual(["tablero.catalogo:cambiar"]);
  });
});

describe("S7: lista", () => {
  it("cada persona ve los suyos, nuevos primero, sin valor", async () => {
    const a = await creado(lucia, LUCIA, { nombre: "Primero" });
    ahora = new Date(ahora.getTime() + 60_000);
    lucia = await sesionDe(app, LUCIA);
    const b = await creado(lucia, LUCIA, { nombre: "Segundo", dias: 365 });
    await creado(marta, MARTA, { nombre: "De Marta" });
    const res = await get("/api/tokens", lucia);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      tokens: [
        expect.objectContaining({ id: b.id, nombre: "Segundo", diasRestantes: 365 }),
        expect.objectContaining({ id: a.id, nombre: "Primero", diasRestantes: 90 }),
      ],
    });
    const [primero] = res.json().tokens;
    expect(Object.keys(primero).sort()).toEqual(
      [
        "ambitos",
        "caducaEn",
        "creadoEn",
        "diasRestantes",
        "id",
        "nombre",
        "principio",
        "ultimoUso",
      ].sort(),
    );
    expect(primero.principio).toBe(b.valor.slice(4, 8));
    expect(primero.ultimoUso).toBeNull();
  });

  it("cuenta los días que quedan, redondeando hacia arriba", async () => {
    await creado(lucia, LUCIA, { dias: 30 });
    ahora = new Date(ahora.getTime() + 29.5 * 86_400_000);
    lucia = await sesionDe(app, LUCIA);
    const [token] = (await get("/api/tokens", lucia)).json().tokens;
    expect(token.diasRestantes).toBe(1);
  });

  it("no salen los retirados ni los caducados", async () => {
    const retirado = await creado(lucia, LUCIA, { nombre: "Retirado" });
    await creado(lucia, LUCIA, { nombre: "Corto", dias: 30 });
    await creado(lucia, LUCIA, { nombre: "Largo", dias: 90 });
    expect((await post(`/api/tokens/${retirado.id}/retirar`, lucia)).statusCode).toBe(204);
    ahora = new Date(ahora.getTime() + 31 * 86_400_000);
    lucia = await sesionDe(app, LUCIA);
    const nombres = (await get("/api/tokens", lucia))
      .json()
      .tokens.map((t: { nombre: string }) => t.nombre);
    expect(nombres).toEqual(["Largo"]);
    expect(await filas()).toHaveLength(3);
  });

  it("quien administra ve además los de todas las personas, sin su valor; nadie más", async () => {
    const suyo = await creado(lucia, LUCIA, { nombre: "De Lucía" });
    await creado(marta, MARTA, { nombre: "De Marta" });
    const retirado = await creado(jorge, JORGE, { nombre: "De Jorge" });
    await post(`/api/tokens/${retirado.id}/retirar`, jorge);

    const propia = await get("/api/tokens", marta);
    expect(propia.json().tokens.map((t: { nombre: string }) => t.nombre)).toEqual(["De Marta"]);

    const res = await get("/api/admin/tokens", marta);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const { tokens } = res.json();
    expect(tokens.map((t: { nombre: string }) => t.nombre).sort()).toEqual([
      "De Lucía",
      "De Marta",
    ]);
    const deLucia = tokens.find((t: { id: number }) => t.id === suyo.id);
    expect(deLucia.persona).toEqual({ id: (await cuenta(LUCIA)).id, nombre: "Persona Prueba25" });
    for (const t of tokens) {
      expect(JSON.stringify(t)).not.toMatch(/valor|huella/);
      expect(Object.keys(t)).not.toContain("valor");
    }
    expect(res.body).not.toContain(suyo.valor.slice(8));
    for (const cabeceras of [lucia, jorge]) {
      expect((await get("/api/admin/tokens", cabeceras)).statusCode).toBe(403);
    }
  });
});

describe("S8: retirar", () => {
  const retirar = (headers: Cabeceras, id: number | string) =>
    post(`/api/tokens/${id}/retirar`, headers);

  it("uno ya caducado se queda como está, sin error y sin anotarlo", async () => {
    const { id } = await creado(lucia, LUCIA, { dias: 30 });
    const antes = { filas: await filas(), auditoria: await auditoria() };
    ahora = new Date(ahora.getTime() + 31 * 86_400_000);
    lucia = await sesionDe(app, LUCIA);
    expect((await retirar(lucia, id)).statusCode).toBe(204);
    expect(await filas()).toEqual(antes.filas);
    expect(await auditoria()).toEqual(antes.auditoria);
  });

  it("lo retira su dueño, y repetirlo no es un error ni cambia nada", async () => {
    const { id } = await creado();
    const otro = await creado();
    const res = await retirar(lucia, id);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    const [fila] = await filas();
    expect(fila).toMatchObject({
      id,
      retirado_en: ahora,
      retirado_por: (await cuenta(LUCIA)).id,
    });
    const antes = { filas: await filas(), auditoria: await auditoria() };

    ahora = new Date(ahora.getTime() + 3_600_000);
    lucia = await sesionDe(app, LUCIA);
    expect((await retirar(lucia, id)).statusCode).toBe(204);
    expect(await filas()).toEqual(antes.filas);
    expect(await auditoria()).toEqual(antes.auditoria);
    const ids = (await get("/api/tokens", lucia)).json().tokens.map((t: { id: number }) => t.id);
    expect(ids).toEqual([otro.id]);
  });

  it("nadie retira ni ve el de otra persona, y no se distingue del que no existe", async () => {
    const { id } = await creado(marta, MARTA);
    const antes = await filas();
    for (const cabeceras of [lucia, jorge]) {
      const res = await retirar(cabeceras, id);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "El token no existe." });
      expect((await get("/api/tokens", cabeceras)).json().tokens).toEqual([]);
    }
    expect((await retirar(lucia, 999_999)).statusCode).toBe(404);
    expect(await filas()).toEqual(antes);
    expect(await auditoria()).toHaveLength(1);
  });

  it("quien administra retira el de cualquier persona", async () => {
    const { id } = await creado();
    expect((await retirar(marta, id)).statusCode).toBe(204);
    expect((await filas())[0]).toMatchObject({
      retirado_en: ahora,
      retirado_por: (await cuenta(MARTA)).id,
    });
    expect((await get("/api/tokens", lucia)).json().tokens).toEqual([]);
  });

  it("un identificador que no es un número, 400", async () => {
    const antes = await filas();
    for (const id of ["abc", "0", "-1", "1.5", "99999999999"]) {
      expect((await retirar(lucia, id)).statusCode, id).toBe(400);
    }
    expect(await filas()).toEqual(antes);
  });

  it("la fila nunca se borra, ni siquiera con acceso a la base", async () => {
    const { id } = await creado();
    await retirar(lucia, id);
    await expect(conBd((db) => db.deleteFrom("tokens_personales").execute())).rejects.toThrow(
      /no admite borrados/,
    );
    await expect(
      conBd((db) => sql`TRUNCATE lanzadera.tokens_personales CASCADE`.execute(db)),
    ).rejects.toThrow(/no admite borrados/);
    // Quitar a la persona tampoco se lleva sus tokens por delante.
    await expect(
      conBd((db) => db.deleteFrom("usuarios").where("email", "=", LUCIA).execute()),
    ).rejects.toThrow();
    expect(await filas()).toHaveLength(1);
  });
});

describe("S10: auditoría", () => {
  it("anota el alta y la retirada con identificador, ámbitos, caducidad y motivo, sin nombre ni valor", async () => {
    const { id, valor, caducaEn } = await creado(lucia, LUCIA, {
      nombre: "Nombre secreto del token",
      ambitos: ["tablero.tareas:cambiar", "tablero.informes:leer"],
    });
    await post(`/api/tokens/${id}/retirar`, lucia);
    const otro = await creado(lucia, LUCIA);
    await post(`/api/tokens/${otro.id}/retirar`, marta);

    const detalleBase = { ambitos: ["tablero.tareas:cambiar", "tablero.informes:leer"] };
    const luciaId = (await cuenta(LUCIA)).id;
    const marta_ = (await cuenta(MARTA)).id;
    const filas_ = await auditoria();
    expect(filas_.map((f) => [f.accion, f.actor_id, f.sujeto_id, f.momento])).toEqual([
      ["token_creado", luciaId, luciaId, ahora],
      ["token_retirado", luciaId, luciaId, ahora],
      ["token_creado", luciaId, luciaId, ahora],
      ["token_retirado", marta_, luciaId, ahora],
    ]);
    expect(filas_[0]?.detalle).toEqual({
      tokenId: id,
      ...detalleBase,
      caducaEn,
      motivo: "creacion",
    });
    expect(filas_[1]?.detalle).toEqual({
      tokenId: id,
      ...detalleBase,
      caducaEn,
      motivo: "propietario",
    });
    expect(filas_[3]?.detalle).toMatchObject({ tokenId: otro.id, motivo: "administrador" });
    const texto = JSON.stringify(filas_);
    for (const dato of [
      "Nombre secreto",
      valor,
      sha256(valor),
      valor.slice(4, 8) + valor.slice(8),
    ]) {
      expect(texto).not.toContain(dato);
    }
  });

  it("un intento rechazado no deja rastro en la auditoría", async () => {
    await crearComoLucia({ contrasena: "no-es-esta-1" });
    await crearComoLucia({ ambitos: ["personas.datos:leer"] });
    const { id } = await creado(marta, MARTA);
    await post(`/api/tokens/${id}/retirar`, lucia);
    expect((await auditoria()).map((f) => f.accion)).toEqual(["token_creado"]);
  });
});
