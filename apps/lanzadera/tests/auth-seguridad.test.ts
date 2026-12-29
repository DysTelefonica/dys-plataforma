import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  construirApp,
  contrasenaDe,
  crearApp,
  DESCONOCIDA,
  JORGE,
  LUCIA,
  login,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function q<T>(f: (db: ReturnType<typeof createDb>) => Promise<T>) {
  const db = createDb(loadDatabaseUrl());
  try {
    return await f(db);
  } finally {
    await db.destroy();
  }
}

const usuario = (email: string) =>
  q((db) =>
    db
      .selectFrom("usuarios")
      .select(["fallos_login", "bloqueado_hasta", "password_hash"])
      .where("email", "=", email)
      .executeTakeFirstOrThrow(),
  );

const GENERICO = { error: "Correo o contraseña incorrectos." };

describe("seguridad del acceso provisional (S4)", () => {
  it("guarda hashes Argon2id con m=19456,t=2,p=1", async () => {
    app = await crearApp();
    expect((await usuario(LUCIA)).password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it("cuenta exactamente los fallos concurrentes y bloquea en el quinto", async () => {
    app = await crearApp();
    const a = app;
    const rs = await Promise.all(Array.from({ length: 12 }, () => login(a, LUCIA, "incorrecta")));
    for (const r of rs) {
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual(GENERICO);
    }
    expect((await usuario(LUCIA)).fallos_login).toBe(5);
  });

  it("un correo desconocido y una cuenta bloqueada responden exactamente igual", async () => {
    app = await crearApp();
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "incorrecta");
    const bloqueada = await login(app, LUCIA);
    const desconocida = await login(app, DESCONOCIDA);
    expect(bloqueada.statusCode).toBe(401);
    expect(bloqueada.statusCode).toBe(desconocida.statusCode);
    expect(bloqueada.body).toBe(desconocida.body);
    expect(bloqueada.headers["retry-after"]).toBeUndefined();
    expect(bloqueada.cookies).toHaveLength(0);
    expect((await usuario(LUCIA)).fallos_login).toBe(5);
  });

  it("tras vencer el bloqueo, un fallo no vuelve a bloquear", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(() => ahora);
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "incorrecta");
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1000);
    expect((await login(app, LUCIA, "incorrecta")).statusCode).toBe(401);
    expect((await login(app, LUCIA)).statusCode).toBe(204);
  });

  const desde = (ip: string, password: string) =>
    (app as FastifyInstance).inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: ip,
      payload: { email: LUCIA, password },
    });

  it("cinco fallos desde otra dirección no impiden entrar a la persona", async () => {
    app = await crearApp();
    for (let i = 0; i < 5; i++) await desde("10.0.0.1", "incorrecta");
    expect((await desde("10.0.0.1", contrasenaDe(LUCIA))).statusCode).toBe(401);
    expect((await desde("10.0.0.2", contrasenaDe(LUCIA))).statusCode).toBe(204);
    // Entrar desde un sitio no desbloquea al que estaba probando desde otro.
    expect((await desde("10.0.0.1", contrasenaDe(LUCIA))).statusCode).toBe(401);
  });

  it("50 fallos sumando direcciones bloquean la cuenta 15 minutos en todas", {
    timeout: 30_000,
  }, async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(() => ahora);
    for (let i = 0; i < 49; i++) await desde(`10.0.1.${Math.floor(i / 5)}`, "incorrecta");
    expect(await usuario(LUCIA)).toMatchObject({ fallos_login: 49, bloqueado_hasta: null });
    await desde("10.0.1.9", "incorrecta");
    expect(await usuario(LUCIA)).toMatchObject({
      fallos_login: 50,
      bloqueado_hasta: new Date(ahora.getTime() + 15 * 60_000),
    });
    const bloqueada = await desde("10.0.2.1", contrasenaDe(LUCIA));
    expect(bloqueada.statusCode).toBe(401);
    expect(bloqueada.json()).toEqual(GENERICO);
    expect((await usuario(LUCIA)).fallos_login).toBe(50);
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1000);
    expect((await desde("10.0.2.1", contrasenaDe(LUCIA))).statusCode).toBe(204);
    expect(await usuario(LUCIA)).toMatchObject({ fallos_login: 0, bloqueado_hasta: null });
  });

  it("solo guarda el SHA-256 del identificador; ni el token sin firma ni el hash sirven", async () => {
    app = await crearApp();
    const res = await login(app, LUCIA);
    const token = app.unsignCookie(res.cookies[0]?.value ?? "").value ?? "";
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const ids = (await q((db) => db.selectFrom("sesiones").select("id").execute())).map(
      (r) => r.id,
    );
    const h = createHash("sha256").update(token).digest("hex");
    expect(ids).toContain(h);
    expect(ids).not.toContain(token);
    for (const cookie of [`lanzadera_sid=${token}`, `lanzadera_sid=${app.signCookie(h)}`]) {
      expect(
        (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
      ).toBe(401);
    }
  });

  it("logout borra solo esa sesión y la cookie antigua deja de valer", async () => {
    app = await crearApp();
    const { cookie } = await sesionDe(app, LUCIA);
    const { cookie: otra } = await sesionDe(app, LUCIA);
    await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    expect(
      (await app.inject({ method: "GET", url: "/api/resumen", headers: { cookie } })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: otra } })).statusCode,
    ).toBe(200);
  });

  it("ignora parámetros que intenten elegir otro usuario", async () => {
    app = await crearApp();
    const { cookie } = await sesionDe(app, JORGE);
    const r = await app.inject({
      method: "GET",
      url: "/api/resumen?usuarioId=1",
      headers: { cookie, "x-usuario-id": "1" },
    });
    expect(r.json().aplicaciones.map((x: { clave: string }) => x.clave)).toEqual([
      "expedientes",
      "condor",
      "registros",
    ]);
  });

  it("entradas con forma de SQL no abren sesión ni cuentan fallos", async () => {
    app = await crearApp();
    for (const email of ["' OR 1=1 --", `${LUCIA}' --`]) {
      expect((await login(app, email, "x")).statusCode).toBe(401);
    }
    expect((await usuario(LUCIA)).fallos_login).toBe(0);
  });

  it("exige SESSION_SECRET de al menos 32 caracteres", () => {
    const env = (s?: string) =>
      ({ DATABASE_URL: "postgres://x", SESSION_SECRET: s }) as NodeJS.ProcessEnv;
    expect(() => loadConfig(env(undefined))).toThrow();
    expect(() => loadConfig(env("a".repeat(31)))).toThrow();
    expect(() => loadConfig(env("a".repeat(32)))).not.toThrow();
  });
});

describe("TRUST_PROXY", () => {
  const conProxy = (valor?: string) =>
    loadConfig({
      DATABASE_URL: "postgres://x",
      SESSION_SECRET: "a".repeat(32),
      ...(valor === undefined ? {} : { TRUST_PROXY: valor }),
    } as NodeJS.ProcessEnv).trustProxy;

  const loginHttps = (a: FastifyInstance) =>
    a.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-forwarded-proto": "https" },
      payload: { email: LUCIA, password: contrasenaDe(LUCIA) },
    });

  it("sin definir es false, un número es un número de saltos y el resto una lista", () => {
    expect(conProxy()).toBe(false);
    expect(conProxy("1")).toBe(1);
    expect(conProxy("10.0.0.0/8, 192.168.1.5")).toEqual(["10.0.0.0/8", "192.168.1.5"]);
    expect(() => conProxy("true")).toThrow();
    expect(() => conProxy("10.0.0.0/99")).toThrow();
  });

  it("sin TRUST_PROXY, X-Forwarded-Proto: https no marca la cookie Secure", async () => {
    app = await crearApp();
    const res = await loginHttps(app);
    expect(res.statusCode).toBe(204);
    expect(res.cookies[0]?.secure).toBeFalsy();
  });

  it("con TRUST_PROXY=1, X-Forwarded-Proto: https marca la cookie Secure", async () => {
    app = await crearApp(undefined, conProxy("1"));
    const res = await loginHttps(app);
    expect(res.statusCode).toBe(204);
    expect(res.cookies[0]?.secure).toBe(true);
  });

  it("con cookieSegura, marca la cookie Secure incluso sin TRUST_PROXY ni X-Forwarded-Proto", async () => {
    const db = createDb(loadDatabaseUrl());
    await sembrar(db, CREDENCIALES);
    app = await construirApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      cookieSegura: true,
    });
    const res = await login(app, LUCIA);
    expect(res.statusCode).toBe(204);
    expect(res.cookies[0]?.secure).toBe(true);
  });
});
