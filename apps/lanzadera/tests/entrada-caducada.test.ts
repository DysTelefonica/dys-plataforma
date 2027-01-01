import type { FastifyInstance } from "fastify";
import { sql, type Transaction } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOQUEO_MS, MAX_FALLOS, MAX_INTENTOS_IP } from "../src/server/auth.js";
import type { Database } from "../src/server/db.js";
import { crearEnlace, usarEnlace } from "../src/server/enlaces.js";
import {
  completarObligatorios,
  conBd,
  contrasenaDe,
  contrasenaNueva,
  DESCONOCIDA,
  injectSinOrigen,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";
import { crearAppConTokens } from "./tokens-ayudas.js";

const CADUCADA = {
  codigo: "contrasena_caducada",
  error: "Su contraseña de la Lanzadera web ha caducado. Elija una nueva para continuar.",
};
const INCORRECTO = { error: "Correo o contraseña incorrectos." };
const AHORA = new Date("2030-06-01T10:00:00Z");
/** Con 90 días de plazo: el primero caduca el día anterior a AHORA; con el segundo, AHORA es el último día. */
const VENCIDA = new Date("2030-03-02T10:00:00Z");
const ULTIMO_DIA = new Date("2030-03-03T10:00:00Z");

let app: FastifyInstance;
let ahora: Date;
let id: number;
const abrir = async (contrasenaCaducaDias?: number, extra = {}) => {
  await app?.close();
  app = await crearAppConTokens([LUCIA], { ahora: () => ahora, contrasenaCaducaDias, ...extra });
  // Las demás cuentas, en plazo.
  await conBd((db) => db.updateTable("usuarios").set({ contrasena_desde: AHORA }).execute());
  id = (await cuenta()).id;
  await fijadaEn(VENCIDA);
};
const cuenta = () =>
  conBd((db) =>
    db.selectFrom("usuarios").selectAll().where("email", "=", LUCIA).executeTakeFirstOrThrow(),
  );
const fijadaEn = (contrasena_desde: Date) =>
  conBd((db) =>
    db.updateTable("usuarios").set({ contrasena_desde }).where("id", "=", id).execute(),
  );

beforeEach(async () => {
  ahora = AHORA;
  await limpiarSuplantaciones();
  await abrir(90);
  await ponerPersona(LUCIA, { passwordnuncacaduca: 0, activado: -1, fechabloqueo: null });
});
afterEach(() => app.close());

const cambiar = (datos: Record<string, unknown> = {}, headers = {}) =>
  app.inject({
    method: "POST",
    url: "/api/auth/contrasena-caducada",
    headers,
    payload: { email: LUCIA, actual: contrasenaDe(LUCIA), nueva: contrasenaNueva(), ...datos },
  });
/** La cuenta, las sesiones, los enlaces, los tokens y las dos auditorías. */
const foto = () =>
  conBd(async (db) => ({
    cuentas: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    sesiones: await db.selectFrom("sesiones").selectAll().orderBy("id").execute(),
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
    tokens: await db.selectFrom("tokens_personales").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    accesos: await db.selectFrom("accesos_sesion").selectAll().orderBy("id").execute(),
  }));
type Respuesta = Awaited<ReturnType<typeof cambiar>>;
/** Responde eso, sin cookie, y no cambia nada; con `motivo`, solo el fallo anotado como en el inicio de sesión. */
async function rechazado(
  pedir: () => PromiseLike<Respuesta>,
  estado: number,
  cuerpo: unknown,
  motivo?: string,
) {
  const antes = await foto();
  const res = await pedir();
  expect(res.statusCode, res.body).toBe(estado);
  expect(res.json()).toEqual(cuerpo);
  expect(res.cookies).toEqual([]);
  const despues = await foto();
  const nuevos = despues.accesos.slice(antes.accesos.length);
  expect(nuevos.map((a) => a.motivo)).toEqual(motivo ? [motivo] : []);
  const sinFallos = (f: typeof antes) => ({
    ...f,
    accesos: antes.accesos,
    cuentas: f.cuentas.map((c) => ({ ...c, ...(motivo === "contrasena" && { fallos_login: 0 }) })),
  });
  expect(sinFallos(despues)).toEqual(sinFallos(antes));
}
const enlace = () =>
  conBd((db) =>
    db
      .transaction()
      .execute((trx) => crearEnlace(trx, { usuarioId: id, actorId: null, ahora: AHORA })),
  );
/** Un token suyo, creado con la contraseña todavía en plazo. */
const token = async () => {
  await fijadaEn(ULTIMO_DIA);
  const sesion = await sesionDe(app, LUCIA);
  const res = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: sesion,
    payload: {
      nombre: "Asistente",
      dias: 90,
      ambitos: ["tablero.tareas:leer"],
      contrasena: contrasenaDe(LUCIA),
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  await fijadaEn(VENCIDA);
  return { sesion, valor: res.json().valor as string };
};
const valeElToken = async (valor: string) =>
  (
    await injectSinOrigen(app, {
      url: "/api/token/yo",
      headers: { authorization: `Bearer ${valor}` },
    })
  ).statusCode;

describe("iniciar sesión con la contraseña caducada", () => {
  it("con la correcta lo dice, sin sesión y sin escribir nada; no cuenta como fallo", async () => {
    for (let i = 0; i <= MAX_INTENTOS_IP; i += 1) {
      if (i % 10 === 0) await rechazado(() => login(app, LUCIA), 401, CADUCADA);
      else expect((await login(app, LUCIA)).json()).toEqual(CADUCADA);
    }
  }, 60_000);

  it("con cualquier otra cosa responde como siempre, sin decir que ha caducado", async () => {
    await rechazado(() => login(app, LUCIA, "no-es-esta"), 401, INCORRECTO, "contrasena");
    await rechazado(() => login(app, DESCONOCIDA, "x"), 401, INCORRECTO, "desconocida");
    await ponerPersona(LUCIA, { activado: 0 });
    await rechazado(() => login(app, LUCIA), 401, INCORRECTO, "no_activa");
    await ponerPersona(LUCIA, { activado: -1 });
    for (let i = 1; i < MAX_FALLOS; i += 1) await login(app, LUCIA, "no-es-esta");
    await rechazado(() => login(app, LUCIA), 401, INCORRECTO, "bloqueo");
  });

  it("el último día, exenta o sin plazo, entra como siempre", async () => {
    await fijadaEn(ULTIMO_DIA);
    expect((await login(app, LUCIA)).statusCode).toBe(204);
    await fijadaEn(VENCIDA);
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    expect((await login(app, LUCIA)).statusCode).toBe(204);
    await ponerPersona(LUCIA, { passwordnuncacaduca: 0 });
    await abrir();
    expect((await login(app, LUCIA)).statusCode).toBe(204);
  });

  it("caducar no corta la sesión abierta ni el token", async () => {
    const { sesion, valor } = await token();
    expect((await app.inject({ url: "/api/me", headers: sesion })).statusCode).toBe(200);
    expect(await valeElToken(valor)).toBe(200);
  });
});

describe("POST /api/auth/contrasena-caducada", () => {
  it("la cambia y abre la sesión: cierra las demás, cancela los enlaces, conserva los tokens y lo anota", async () => {
    const { sesion, valor } = await token();
    await enlace();
    await login(app, LUCIA, "no-es-esta");
    const antes = await foto();
    const nueva = contrasenaNueva();
    const res = await cambiar({ nueva });
    expect(res.statusCode, res.body).toBe(204);
    const cookie = `${res.cookies[0]?.name}=${res.cookies[0]?.value}`;
    expect(res.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });

    expect((await app.inject({ url: "/api/me", headers: { cookie } })).json().usuario.id).toBe(id);
    expect((await app.inject({ url: "/api/me", headers: sesion })).statusCode).toBe(401);
    expect(await valeElToken(valor)).toBe(200);
    expect(await cuenta()).toMatchObject({ contrasena_desde: AHORA, fallos_login: 0 });
    const despues = await foto();
    expect(despues.sesiones.filter((s) => s.usuario_id === id)).toHaveLength(1);
    expect(despues.enlaces.map((e) => e.cancelado_en)).toEqual([AHORA]);
    expect(despues.tokens.map((t) => t.retirado_en)).toEqual([null]);
    expect(despues.accesos.slice(antes.accesos.length)).toMatchObject([
      { evento: "entrada", usuario_id: id, sesion_id: despues.sesiones[0]?.id, motivo: null },
    ]);
    const anotado = despues.auditoria.slice(antes.auditoria.length);
    expect(anotado).toMatchObject([
      { accion: "contrasena_cambiada", actor_id: id, sujeto_id: id, momento: AHORA },
    ]);
    expect(anotado[0]?.detalle).toEqual({
      motivo: "caducidad",
      sesionesCerradas: 1,
      enlacesCancelados: 1,
    });
    expect((await login(app, LUCIA, nueva)).statusCode).toBe(204);
    expect((await login(app, LUCIA)).json()).toEqual(INCORRECTO);
  });

  it("si no ha caducado, se rechaza sin cambiar nada: el último día, exenta y sin plazo", async () => {
    const no = {
      error:
        "Su contraseña de la Lanzadera web no ha caducado. Inicie sesión y cámbiela desde dentro.",
    };
    await fijadaEn(ULTIMO_DIA);
    await rechazado(() => cambiar(), 409, no);
    await fijadaEn(VENCIDA);
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    await rechazado(() => cambiar(), 409, no);
    await ponerPersona(LUCIA, { passwordnuncacaduca: 0 });
    await abrir();
    await rechazado(() => cambiar(), 409, no);
  });

  it.each<[string, () => unknown, RegExp]>([
    ["corta", () => "Corta-T7#mW", /entre 12 y 200/],
    ["que no es un texto", () => 123456789012, /entre 12 y 200/],
    ["fácil", () => "Contraseña2026!", /fácil/],
    ["con su correo", () => `${LUCIA.split("@")[0]}-T7#mWq9!zRb4`, /fácil/],
    ["igual a la actual", () => contrasenaDe(LUCIA), /distinta de la actual/],
  ])("una nueva %s se rechaza sin cambiar nada ni contar un fallo", async (_caso, nueva, error) => {
    const cuerpo = { error: expect.stringMatching(error) };
    for (let i = 0; i <= MAX_FALLOS; i += 1) {
      await rechazado(() => cambiar({ nueva: nueva() }), 400, cuerpo);
    }
  });

  it("los fallos son los del inicio de sesión, y la respuesta también", async () => {
    await rechazado(() => login(app, LUCIA, "no-es-esta"), 401, INCORRECTO, "contrasena");
    for (let i = 1; i < MAX_FALLOS; i += 1) {
      await rechazado(() => cambiar({ actual: "no-es-esta" }), 401, INCORRECTO, "contrasena");
    }
    await rechazado(() => cambiar(), 401, INCORRECTO, "bloqueo");
    await rechazado(() => login(app, LUCIA), 401, INCORRECTO, "bloqueo");
    expect((await cuenta()).fallos_login).toBe(MAX_FALLOS);
    ahora = new Date(AHORA.getTime() + BLOQUEO_MS);
    await rechazado(() => cambiar({ email: DESCONOCIDA }), 401, INCORRECTO, "desconocida");
    await ponerPersona(LUCIA, { fechabloqueo: "2030-05-01 00:00:00" });
    await rechazado(() => cambiar(), 401, INCORRECTO, "no_activa");
  });

  it("gasta el límite por dirección del inicio de sesión, y una petición incompleta también", async () => {
    await rechazado(() => cambiar({ actual: undefined }), 400, {
      error: "Datos de acceso no válidos.",
    });
    for (let i = 1; i < MAX_INTENTOS_IP; i += 1) await cambiar({ email: `n${i}@x.invalid` });
    const error = "Demasiados intentos. Inténtelo de nuevo más tarde.";
    await rechazado(() => cambiar(), 429, { error });
    await rechazado(() => login(app, LUCIA), 429, { error });
  }, 60_000);

  it("de otro sitio, o viendo y actuando como otra persona, no hace nada", async () => {
    const payload = { email: LUCIA, actual: contrasenaDe(LUCIA), nueva: contrasenaNueva() };
    const url = "/api/auth/contrasena-caducada";
    await rechazado(() => injectSinOrigen(app, { method: "POST", url, payload }), 403, {
      error: "Petición rechazada: viene de otro sitio.",
    });
    const admin = await sesionDe(app, MARTA);
    const motivo = "Comprobar la entrada";
    for (const [ruta, datos] of [
      ["/api/suplantacion", { sujetoId: id, motivo, minutos: 15 }],
      ["/api/suplantacion/actuar", { motivo }],
    ] as const) {
      const res = await app.inject({ method: "POST", url: ruta, headers: admin, payload: datos });
      expect(res.statusCode, res.body).toBeLessThan(300);
      const headers = {
        ...admin,
        ...(ruta.endsWith("actuar") && { "x-confirmar-actuar": "1" }),
      };
      await rechazado(() => cambiar({}, headers), 409, { error: expect.any(String) });
    }
  });

  it.each(["auditoria_administracion", "accesos_sesion"])(
    "si no se puede escribir en %s, no queda nada a medias ni sesión",
    async (tabla) => {
      await enlace();
      const antes = await foto();
      const ref = sql.table(`lanzadera.${tabla}`);
      await conBd((db) =>
        sql`ALTER TABLE ${ref} ADD CONSTRAINT prueba CHECK (false) NOT VALID`.execute(db),
      );
      try {
        const res = await cambiar();
        expect(res.statusCode).toBe(500);
        expect(res.cookies).toEqual([]);
      } finally {
        await conBd((db) => sql`ALTER TABLE ${ref} DROP CONSTRAINT prueba`.execute(db));
      }
      expect(await foto()).toEqual(antes);
    },
  );

  it("ni contraseñas ni correos llegan al registro", async () => {
    const { logger, lineas } = registroEnMemoria();
    await abrir(90, { logger });
    const nueva = contrasenaNueva();
    await login(app, LUCIA);
    await cambiar({ actual: "no-es-esta-1", nueva });
    expect((await cambiar({ nueva })).statusCode).toBe(204);
    const avisos = lineas.map((l) => JSON.parse(l)).filter((l) => l.event.action === "app.log");
    expect(avisos).toMatchObject([
      {
        log: { level: "INFO" },
        message: "sign-in stopped: the web password has expired",
        details: { usuarioId: id },
      },
    ]);
    const texto = lineas.join("");
    expect(texto).toContain("/api/auth/contrasena-caducada");
    for (const dato of ["no-es-esta-1", nueva, contrasenaDe(LUCIA), LUCIA])
      expect(texto).not.toContain(dato);
  });
});

describe("a la vez que otra operación", () => {
  /** Con la fila de la persona retenida, lanza el cambio, espera a que quede detrás y hace lo otro antes de soltarla. */
  async function detrasDe(otra: (trx: Transaction<Database>) => Promise<unknown>) {
    let pedida: Promise<Respuesta> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        await trx.selectFrom("usuarios").select("id").where("id", "=", id).forUpdate().execute();
        pedida = Promise.resolve(cambiar());
        await esperando(1);
        await otra(trx);
      }),
    );
    return (await pedida) as Respuesta;
  }
  const esperando = (cuantas: number) =>
    vi.waitFor(
      () =>
        conBd(async (db) => {
          const { rows } = await sql`SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db);
          expect(rows).toHaveLength(cuantas);
        }),
      { timeout: 4000, interval: 50 },
    );

  it("dos cambios con la misma contraseña: uno entra y el otro recibe el rechazo de siempre", async () => {
    const [a, b] = await Promise.all([cambiar(), cambiar()]);
    const [bien, mal] = a.statusCode === 204 ? [a, b] : [b, a];
    expect([bien.statusCode, mal.statusCode]).toEqual([204, 401]);
    expect(mal.json()).toEqual(INCORRECTO);
    expect(mal.cookies).toEqual([]);
    const { sesiones, auditoria } = await foto();
    expect(sesiones.filter((s) => s.usuario_id === id)).toHaveLength(1);
    expect(auditoria.filter((f) => f.detalle.motivo === "caducidad")).toHaveLength(1);
  });

  it("si se adelanta un bloqueo de la cuenta o de Access, no cambia nada", async () => {
    const antes = await cuenta();
    const bloqueado_hasta = new Date(AHORA.getTime() + BLOQUEO_MS);
    const bloqueada = await detrasDe((trx) =>
      trx.updateTable("usuarios").set({ bloqueado_hasta }).where("id", "=", id).execute(),
    );
    expect([bloqueada.statusCode, bloqueada.json()]).toEqual([401, INCORRECTO]);
    expect(await cuenta()).toEqual({ ...antes, bloqueado_hasta });
    await conBd((db) => db.updateTable("usuarios").set({ bloqueado_hasta: null }).execute());
    const enAccess = await detrasDe(() => ponerPersona(LUCIA, { activado: 0 }));
    expect([enAccess.statusCode, enAccess.json()]).toEqual([401, INCORRECTO]);
    expect(await cuenta()).toEqual(antes);
  });

  it("si coincide con el uso de un enlace, solo vale uno", async () => {
    const { token: valor } = await enlace();
    const nueva = contrasenaNueva();
    const [cambio, uso] = await Promise.all([
      cambiar(),
      conBd((db) => usarEnlace(db, { token: valor, password: nueva, ahora: AHORA })),
    ]);
    const ganaElCambio = cambio.statusCode === 204;
    expect(uso.tipo).toBe(ganaElCambio ? "enlace-no-valido" : "ok");
    if (!ganaElCambio) expect(cambio.json()).toEqual(INCORRECTO);
    expect((await foto()).sesiones.filter((s) => s.usuario_id === id)).toHaveLength(
      ganaElCambio ? 1 : 0,
    );
  });

  it("si coincide con una desactivación desde la web, acaban las dos y no queda ninguna sesión", async () => {
    await completarObligatorios();
    const admin = await sesionDe(app, MARTA);
    const url = `/api/admin/personas/${id}/datos`;
    const { datos } = (await app.inject({ url, headers: admin })).json();
    const payload = { anterior: datos, nuevo: { ...datos, activado: false } };
    const [cambio, baja] = await Promise.all([
      cambiar(),
      app.inject({ method: "PUT", url, headers: admin, payload }),
    ]);
    expect(baja.statusCode, baja.body).toBe(200);
    expect([204, 401]).toContain(cambio.statusCode);
    expect((await foto()).sesiones.filter((s) => s.usuario_id === id)).toEqual([]);
  });
});
