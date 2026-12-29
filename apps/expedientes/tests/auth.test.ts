import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN1,
  ADMIN2,
  CONSULTA,
  crearApp,
  limpiarEstado,
  login,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd);
});
afterEach(async () => {
  await app.close();
});

async function fallos(email: string) {
  return bd.db
    .selectFrom("expedientes.usuarios")
    .select(["fallos_login", "bloqueado_hasta"])
    .where("email", "=", email)
    .executeTakeFirstOrThrow();
}

describe("POST /api/auth/login", () => {
  it("con la contraseña correcta abre sesión con cookie httpOnly y SameSite=Lax", async () => {
    const res = await login(app, "Tramitadora01@Ejemplo.invalid");
    expect(res.statusCode).toBe(204);
    const cookie = res.cookies[0];
    expect(cookie).toMatchObject({
      name: "expedientes_sid",
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
    });
    expect(cookie?.secure).toBeFalsy();
    const me = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: `${cookie?.name}=${cookie?.value}` },
    });
    expect(me.statusCode).toBe(200);
  });

  it("con contraseña incorrecta responde 401, no abre sesión y cuenta el fallo", async () => {
    const res = await login(app, TRAMITADORA, "incorrecta");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(res.cookies).toHaveLength(0);
    expect((await fallos(TRAMITADORA)).fallos_login).toBe(1);
  });

  it("con un correo desconocido responde lo mismo que con contraseña incorrecta", async () => {
    const res = await login(app, "nadie@ejemplo.invalid");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Correo o contraseña incorrectos." });
  });

  it("con un cuerpo no válido responde 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "sec-fetch-site": "same-origin" },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Datos de acceso no válidos." });
  });

  it("bloquea la cuenta 15 min tras 5 fallos, con el contador persistido", async () => {
    for (let i = 1; i <= 4; i++) {
      expect((await login(app, TRAMITADORA, "incorrecta")).statusCode).toBe(401);
    }
    // El quinto fallo ya es indistinguible de cualquier otro: mismo 401 y mismo cuerpo.
    const quinto = await login(app, TRAMITADORA, "incorrecta");
    expect(quinto.statusCode).toBe(401);
    expect(quinto.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(quinto.headers["retry-after"]).toBeUndefined();

    const estado = await fallos(TRAMITADORA);
    expect(estado.fallos_login).toBe(5);
    expect(estado.bloqueado_hasta).toBeInstanceOf(Date);

    // Bloqueada: ni siquiera la contraseña correcta entra, y el contador no cambia.
    const correcta = await login(app, TRAMITADORA);
    expect(correcta.statusCode).toBe(401);
    expect(correcta.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(correcta.headers["retry-after"]).toBeUndefined();
    expect(correcta.cookies).toHaveLength(0);
    expect((await fallos(TRAMITADORA)).fallos_login).toBe(5);
  });

  it("tras vencer el bloqueo permite entrar y pone el contador a cero", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    await app.close();
    app = await crearApp(bd, { ahora: () => ahora });
    for (let i = 0; i < 5; i++) await login(app, TRAMITADORA, "incorrecta");
    ahora = new Date(ahora.getTime() + 15 * 60 * 1000 + 1000);
    expect((await login(app, TRAMITADORA)).statusCode).toBe(204);
    expect(await fallos(TRAMITADORA)).toMatchObject({ fallos_login: 0, bloqueado_hasta: null });
  });
});

describe("GET /api/me y POST /api/auth/logout", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
    expect(res.headers["x-inicio-de-sesion"]).toBe("provisional");
  });

  it("rechaza una cookie manipulada", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: "expedientes_sid=falsa.firma" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("devuelve la identidad: id opaco, nombre, perfil y hora del servidor", async () => {
    const ahora = new Date("2026-12-14T10:00:00Z");
    await app.close();
    app = await crearApp(bd, { ahora: () => ahora });
    const { cookie } = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ahora: "2026-12-14T10:00:00.000Z",
      usuario: { id: expect.any(String), nombre: "Tramitadora 01" },
      perfil: "Tramitación",
      esAdmin: false,
      porLanzadera: false,
      suplantacion: null,
    });
  });

  it("distingue perfiles y marca como administradores a las dos personas admin", async () => {
    const consulta = await sesionDe(app, CONSULTA);
    expect(
      (await app.inject({ method: "GET", url: "/api/me", headers: consulta })).json(),
    ).toMatchObject({
      perfil: "Consulta",
      esAdmin: false,
    });
    for (const email of [ADMIN1, ADMIN2]) {
      const { cookie } = await sesionDe(app, email);
      const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
      expect(res.json().esAdmin).toBe(true);
    }
  });

  it("logout cierra la sesión en el servidor", async () => {
    const sesion = await sesionDe(app, TRAMITADORA);
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: sesion });
    expect(out.statusCode).toBe(204);
    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: sesion.cookie },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("toda ruta de /api salvo login y healthz exige sesión", () => {
  it.each([
    ["GET", "/api/me"],
    ["POST", "/api/auth/logout"],
    ["GET", "/api/no-existe"],
    ["GET", "/%61pi/me"],
  ])("%s %s sin sesión responde 401", async (method, url) => {
    const res = await app.inject({
      method: method as "GET" | "POST",
      url,
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("healthz y login siguen siendo públicos", async () => {
    expect((await app.inject({ method: "GET", url: "/api/healthz" })).statusCode).toBe(200);
    expect((await login(app, TRAMITADORA)).statusCode).toBe(204);
  });
});
