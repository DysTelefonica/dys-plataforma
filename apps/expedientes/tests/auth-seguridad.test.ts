import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { CONSULTA, crearApp, limpiarEstado, login, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance | undefined;
beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const usuario = (email: string) =>
  bd.db
    .selectFrom("expedientes.usuarios")
    .select(["fallos_login", "bloqueado_hasta", "password_hash"])
    .where("email", "=", email)
    .executeTakeFirstOrThrow();

const GENERICO = { error: "Correo o contraseña incorrectos." };

describe("seguridad del acceso provisional (S7)", () => {
  it("guarda hashes Argon2id con m=19456,t=2,p=1", async () => {
    app = await crearApp(bd);
    expect((await usuario(TRAMITADORA)).password_hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
    );
  });

  it("cuenta exactamente los fallos concurrentes y bloquea en el quinto", async () => {
    app = await crearApp(bd);
    const a = app;
    const rs = await Promise.all(
      Array.from({ length: 12 }, () => login(a, TRAMITADORA, "incorrecta")),
    );
    for (const r of rs) {
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual(GENERICO);
    }
    expect((await usuario(TRAMITADORA)).fallos_login).toBe(5);
  });

  it("un correo desconocido y una cuenta bloqueada responden exactamente igual", async () => {
    app = await crearApp(bd);
    for (let i = 0; i < 5; i++) await login(app, TRAMITADORA, "incorrecta");
    const bloqueada = await login(app, TRAMITADORA);
    const desconocida = await login(app, "nadie@ejemplo.invalid");
    expect(bloqueada.statusCode).toBe(401);
    expect(bloqueada.statusCode).toBe(desconocida.statusCode);
    expect(bloqueada.body).toBe(desconocida.body);
    expect(bloqueada.headers["retry-after"]).toBeUndefined();
    expect(bloqueada.cookies).toHaveLength(0);
    expect((await usuario(TRAMITADORA)).fallos_login).toBe(5);
  });

  it("tras vencer el bloqueo, un fallo vuelve a contar desde 1 sin rebloquear", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(bd, { ahora: () => ahora });
    for (let i = 0; i < 5; i++) await login(app, TRAMITADORA, "incorrecta");
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1000);
    expect((await login(app, TRAMITADORA, "incorrecta")).statusCode).toBe(401);
    expect(await usuario(TRAMITADORA)).toMatchObject({ fallos_login: 1, bloqueado_hasta: null });
  });

  it("solo guarda el SHA-256 del identificador; ni el token sin firma ni el hash sirven", async () => {
    app = await crearApp(bd);
    const res = await login(app, TRAMITADORA);
    const token = app.unsignCookie(res.cookies[0]?.value ?? "").value ?? "";
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const ids = (await bd.db.selectFrom("expedientes.sesiones").select("id").execute()).map(
      (r) => r.id,
    );
    const h = createHash("sha256").update(token).digest("hex");
    expect(ids).toContain(h);
    expect(ids).not.toContain(token);
    for (const cookie of [`expedientes_sid=${token}`, `expedientes_sid=${app.signCookie(h)}`]) {
      expect(
        (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
      ).toBe(401);
    }
  });

  it("la sesión caduca en el servidor a las 8 h exactas", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    app = await crearApp(bd, { ahora: () => ahora });
    const { cookie } = await sesionDe(app, TRAMITADORA);
    ahora = new Date("2026-12-14T15:59:59Z");
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
    ).toBe(200);
    ahora = new Date("2026-12-14T16:00:00Z");
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
    ).toBe(401);
  });

  it("logout borra solo esa sesión y la cookie antigua deja de valer", async () => {
    app = await crearApp(bd);
    const sesion = await sesionDe(app, TRAMITADORA);
    const { cookie: otra } = await sesionDe(app, TRAMITADORA);
    await app.inject({ method: "POST", url: "/api/auth/logout", headers: sesion });
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: sesion.cookie } }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: otra } })).statusCode,
    ).toBe(200);
  });

  it("ignora parámetros que intenten elegir otro usuario", async () => {
    app = await crearApp(bd);
    const { cookie } = await sesionDe(app, CONSULTA);
    const r = await app.inject({
      method: "GET",
      url: "/api/me?usuarioId=1",
      headers: { cookie, "x-usuario-id": "1" },
    });
    expect(r.json()).toMatchObject({
      usuario: { nombre: "Consulta 03" },
      perfil: "Consulta",
    });
  });

  it("entradas con forma de SQL no abren sesión ni cuentan fallos", async () => {
    app = await crearApp(bd);
    for (const email of ["' OR 1=1 --", `${TRAMITADORA}' --`]) {
      expect((await login(app, email, "x")).statusCode).toBe(401);
    }
    expect((await usuario(TRAMITADORA)).fallos_login).toBe(0);
  });

  it("exige SESSION_SECRET de al menos 32 caracteres", () => {
    const env = (s?: string) =>
      ({ NODE_ENV: "test", DATABASE_URL: "postgres://x", SESSION_SECRET: s }) as NodeJS.ProcessEnv;
    expect(() => loadConfig(env(undefined))).toThrow();
    expect(() => loadConfig(env("a".repeat(31)))).toThrow();
    expect(() => loadConfig(env("a".repeat(32)))).not.toThrow();
  });
});

describe("TRUST_PROXY", () => {
  const conProxy = (valor?: string) =>
    loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgres://x",
      SESSION_SECRET: randomBytes(32).toString("hex"),
      ...(valor === undefined ? {} : { TRUST_PROXY: valor }),
    } as NodeJS.ProcessEnv).trustProxy;

  const loginHttps = (a: FastifyInstance) =>
    a.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-forwarded-proto": "https", "sec-fetch-site": "same-origin" },
      payload: { email: TRAMITADORA, password: PASSWORD_PRUEBAS },
    });

  it("sin definir es false, un número es un número de saltos y el resto una lista", () => {
    expect(conProxy()).toBe(false);
    expect(conProxy("1")).toBe(1);
    expect(conProxy("10.0.0.0/8, 192.168.1.5")).toEqual(["10.0.0.0/8", "192.168.1.5"]);
    expect(() => conProxy("true")).toThrow();
    expect(() => conProxy("10.0.0.0/99")).toThrow();
  });

  it("sin TRUST_PROXY, X-Forwarded-Proto: https no marca la cookie Secure", async () => {
    app = await crearApp(bd);
    const res = await loginHttps(app);
    expect(res.statusCode).toBe(204);
    expect(res.cookies[0]?.secure).toBeFalsy();
  });

  it("con TRUST_PROXY=1, X-Forwarded-Proto: https marca la cookie Secure", async () => {
    app = await crearApp(bd, { trustProxy: conProxy("1") });
    const res = await loginHttps(app);
    expect(res.statusCode).toBe(204);
    expect(res.cookies[0]?.secure).toBe(true);
  });
});

describe("origen de las escrituras en modo provisional (5.8)", () => {
  it.each<[string, Record<string, string>]>([
    ["sin cabecera de origen", {}],
    ["desde otra web (Sec-Fetch-Site)", { "sec-fetch-site": "cross-site" }],
    ["desde otro subdominio (Sec-Fetch-Site)", { "sec-fetch-site": "same-site" }],
    ["con Origin de otra web", { origin: "https://otra.invalid" }],
  ])("rechaza POST %s con 403 y mantiene intacta la sesión", async (_nombre, cabeceras) => {
    app = await crearApp(bd);
    const { cookie } = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie, host: "web.invalid", ...cabeceras },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Petición rechazada: viene de otro sitio." });
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).statusCode,
    ).toBe(200);
  });

  it.each<[string, Record<string, string>]>([
    ["Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
    ["Origin del mismo host", { origin: "https://web.invalid" }],
  ])("acepta POST con %s", async (_nombre, cabeceras) => {
    app = await crearApp(bd);
    const { cookie } = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie, host: "web.invalid", ...cabeceras },
    });
    expect(res.statusCode).toBe(204);
  });

  it("permite GET desde otra web", async () => {
    app = await crearApp(bd);
    const { cookie } = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie, "sec-fetch-site": "cross-site" },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("notFound con SPA y esApi (5.11)", () => {
  it("responde 404 JSON en /api y /%61pi/no-existe, no index.html", async () => {
    const raiz = await mkdtemp(join(tmpdir(), "exp-web-"));
    try {
      await writeFile(join(raiz, "index.html"), "<title>expedientes</title>");
      app = await crearApp(bd, { webRoot: raiz });
      const sesion = await sesionDe(app, TRAMITADORA);
      const spa = await app.inject({ method: "GET", url: "/ruta-spa" });
      expect([spa.statusCode, spa.body]).toEqual([200, "<title>expedientes</title>"]);
      for (const url of ["/api", "/api/no-existe", "/%61pi/no-existe"]) {
        const res = await app.inject({ method: "GET", url, headers: sesion });
        expect([url, res.statusCode, res.json()]).toEqual([url, 404, { error: "Not Found" }]);
      }
    } finally {
      await rm(raiz, { recursive: true, force: true });
    }
  });
});
