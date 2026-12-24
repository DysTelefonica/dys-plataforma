import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import { crearApp, DESCONOCIDA, IVAN, LUCIA, login, MARTA, sesionDe } from "./helpers.js";

let app: FastifyInstance;
beforeEach(async () => {
  app = await crearApp();
});
afterEach(async () => {
  await app.close();
});

async function fallos(email: string) {
  const db = createDb(loadDatabaseUrl());
  try {
    return await db
      .selectFrom("usuarios")
      .select(["fallos_login", "bloqueado_hasta"])
      .where("email", "=", email)
      .executeTakeFirstOrThrow();
  } finally {
    await db.destroy();
  }
}

describe("POST /api/auth/login", () => {
  it("con la contraseña correcta abre sesión con cookie httpOnly y SameSite=Lax", async () => {
    const res = await login(app, LUCIA.toUpperCase());
    expect(res.statusCode).toBe(204);
    const cookie = res.cookies[0];
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(cookie?.secure).toBeFalsy();
    const me = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: `${cookie?.name}=${cookie?.value}` },
    });
    expect(me.statusCode).toBe(200);
  });

  it("con contraseña incorrecta responde 401, no abre sesión y cuenta el fallo", async () => {
    const res = await login(app, LUCIA, "incorrecta");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(res.cookies).toHaveLength(0);
    expect((await fallos(LUCIA)).fallos_login).toBe(1);
  });

  it("con un correo desconocido responde lo mismo que con contraseña incorrecta", async () => {
    const res = await login(app, DESCONOCIDA);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Correo o contraseña incorrectos." });
  });

  it("tras 5 fallos desde una dirección no se entra desde ella en 15 min, con el contador persistido", async () => {
    for (let i = 1; i <= 4; i++) {
      expect((await login(app, LUCIA, "incorrecta")).statusCode).toBe(401);
    }
    // El quinto fallo ya es indistinguible de cualquier otro: mismo 401 y mismo cuerpo.
    const quinto = await login(app, LUCIA, "incorrecta");
    expect(quinto.statusCode).toBe(401);
    expect(quinto.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(quinto.headers["retry-after"]).toBeUndefined();

    const estado = await fallos(LUCIA);
    expect(estado.fallos_login).toBe(5);
    // La cuenta no se bloquea: cinco fallos desde un sitio no dejan fuera a la persona en los demás.
    expect(estado.bloqueado_hasta).toBeNull();

    // Bloqueada: ni siquiera la contraseña correcta entra, y el contador no cambia.
    const correcta = await login(app, LUCIA);
    expect(correcta.statusCode).toBe(401);
    expect(correcta.json()).toEqual({ error: "Correo o contraseña incorrectos." });
    expect(correcta.headers["retry-after"]).toBeUndefined();
    expect(correcta.cookies).toHaveLength(0);
    expect((await fallos(LUCIA)).fallos_login).toBe(5);
  });

  it("tras vencer el bloqueo permite entrar y pone el contador a cero", async () => {
    let ahora = new Date("2026-12-14T08:00:00Z");
    await app.close();
    app = await crearApp(() => ahora);
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "incorrecta");
    ahora = new Date(ahora.getTime() + 15 * 60 * 1000 + 1000);
    expect((await login(app, LUCIA)).statusCode).toBe(204);
    expect(await fallos(LUCIA)).toMatchObject({ fallos_login: 0, bloqueado_hasta: null });
  });
});

describe("GET /api/me y POST /api/auth/logout", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
  });

  it("rechaza una cookie manipulada", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: "lanzadera_sid=falsa.firma" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("devuelve el usuario con sus 8 aplicaciones y permisos, sin Contratos, Agedys Tec, Seguridad ni BRASS", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const me = res.json();
    expect(me.usuario).toMatchObject({ nombre: "Persona Prueba25" });
    expect(me.esAdmin).toBe(false);
    expect(me.aplicaciones).toHaveLength(8);
    expect(me.aplicaciones[0]).toMatchObject({
      clave: "expedientes",
      permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true },
    });
    expect(me.otrasAplicaciones.map((a: { clave: string }) => a.clave)).toEqual([
      "contratos",
      "agedys-tec",
      "seguridad",
      "brass",
    ]);
  });

  it("marca como administradores a Marta e Iván", async () => {
    for (const email of [MARTA, IVAN]) {
      const { cookie } = await sesionDe(app, email);
      const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
      expect(res.json().esAdmin).toBe(true);
    }
  });

  it("logout cierra la sesión en el servidor", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    expect(out.statusCode).toBe(204);
    const res = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });
});
