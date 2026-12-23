import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { PASSWORD_DEV } from "../src/server/seed-datos.js";
import { crearApp, LUCIA, login, sesionDe } from "./helpers.js";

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
    const desconocida = await login(app, "nadie@ejemplo.invalid");
    expect(bloqueada.statusCode).toBe(401);
    expect(bloqueada.statusCode).toBe(desconocida.statusCode);
    expect(bloqueada.body).toBe(desconocida.body);
    expect(bloqueada.headers["retry-after"]).toBeUndefined();
    expect(bloqueada.cookies).toHaveLength(0);
    expect((await usuario(LUCIA)).fallos_login).toBe(5);
  });

  it("tras vencer el bloqueo, un fallo vuelve a contar desde 1 sin rebloquear", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(() => ahora);
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "incorrecta");
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1000);
    expect((await login(app, LUCIA, "incorrecta")).statusCode).toBe(401);
    expect(await usuario(LUCIA)).toMatchObject({ fallos_login: 1, bloqueado_hasta: null });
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

  it("la sesión caduca en el servidor a las 8 h exactas", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(() => ahora);
    const { cookie } = await sesionDe(app, LUCIA);
    ahora = new Date("2026-12-14T15:59:59Z");
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
    ).toBe(200);
    ahora = new Date("2026-12-14T16:00:00Z");
    expect(
      (await app.inject({ method: "GET", url: "/api/resumen", headers: { cookie } })).statusCode,
    ).toBe(401);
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
    const { cookie } = await sesionDe(app, "persona.prueba26@ejemplo.invalid");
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
      payload: { email: LUCIA, password: PASSWORD_DEV },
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
});

// Cada prueba arranca un proceso `tsx`: hasta 12,6 s medidos en local, más que los 5 s por defecto.
const LIMITE_SEMILLA_MS = 30_000;

describe("seed", () => {
  const sembrarConEnv = (extra: Record<string, string>) => {
    const env = { ...process.env, ...extra };
    if (!("ALLOW_DEV_SEED" in extra)) delete env.ALLOW_DEV_SEED;
    return spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
    });
  };

  it("se niega a ejecutar sin ALLOW_DEV_SEED=1 y no toca la BD", {
    timeout: LIMITE_SEMILLA_MS,
  }, async () => {
    app = await crearApp();
    await q((db) =>
      db.updateTable("usuarios").set({ fallos_login: 3 }).where("email", "=", LUCIA).execute(),
    );
    const r = sembrarConEnv({});
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("ALLOW_DEV_SEED=1");
    expect(r.stdout).not.toContain("seed:");
    expect((await usuario(LUCIA)).fallos_login).toBe(3);
  });

  it("con ALLOW_DEV_SEED=1 siembra", { timeout: LIMITE_SEMILLA_MS }, async () => {
    app = await crearApp();
    await q((db) =>
      db.updateTable("usuarios").set({ fallos_login: 3 }).where("email", "=", LUCIA).execute(),
    );
    const r = sembrarConEnv({ ALLOW_DEV_SEED: "1" });
    expect(r.status).toBe(0);
    expect((await usuario(LUCIA)).fallos_login).toBe(0);
  });
});
