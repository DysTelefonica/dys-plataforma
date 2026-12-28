import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { AppOptions } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  construirApp,
  correoNuevo,
  IVAN,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  registroEnMemoria,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

let app: FastifyInstance;
afterEach(() => app.close());

/** Rutas que solo existen en las pruebas: una que falla con datos sensibles y otra que los anota. */
const CLAVE = "clave-de-prueba-no-real";
const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  instancia.get("/api/pruebas/fallo", async () => {
    throw new Error(`fallo con ${correoNuevo()} y Bearer abcdef0123456789`);
  });
  instancia.get("/api/pruebas/detalle", async (request) => {
    request.log.warn({ password: CLAVE, intento: 3 }, "intento rechazado");
    return { ok: true };
  });
};

async function crear(opciones: Partial<AppOptions> = {}) {
  const registro = registroEnMemoria("DEBUG");
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  app = await construirApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    plugins: [rutasDePrueba],
    logger: registro.logger,
    ...opciones,
  });
  return registro;
}

// biome-ignore lint/suspicious/noExplicitAny: líneas JSON leídas del registro
type Linea = Record<string, any>;
const deAccion = (eventos: Linea[], accion: string) =>
  eventos.filter((e) => e.event.action === accion);

describe("registro estructurado: correlación", () => {
  it("cada petición lleva su correlation.id, distinto entre peticiones y igual a la cabecera de respuesta", async () => {
    const { eventos } = await crear();
    const a = await app.inject({ method: "GET", url: "/api/healthz" });
    const b = await app.inject({ method: "GET", url: "/api/healthz" });

    const idA = a.headers["x-correlation-id"];
    const idB = b.headers["x-correlation-id"];
    expect(idA).toBeTruthy();
    expect(idB).toBeTruthy();
    expect(idA).not.toBe(idB);

    const todos = eventos();
    for (const [id, respuesta] of [
      [idA, a],
      [idB, b],
    ] as const) {
      const suyos = todos.filter((e) => e.correlation.id === id);
      expect(suyos.map((e) => e.event.action)).toEqual(["request.start", "request.end"]);
      expect(suyos[1]).toMatchObject({
        http: { request: { method: "GET", route: "/api/healthz" }, response: { status_code: 200 } },
      });
      expect(respuesta.json()).toEqual({ status: "ok", commit: "test" });
    }
  });
});

describe("registro estructurado: identidad", () => {
  it("anota solo el id numérico de la cuenta, y durante una suplantación también el del actor", async () => {
    await limpiarSuplantaciones();
    const { eventos, lineas } = await crear();
    const headers = await sesionDe(app, MARTA);
    const db = createDb(loadDatabaseUrl());
    const ids = Object.fromEntries(
      await Promise.all(
        [MARTA, LUCIA, IVAN].map(
          async (email) =>
            [
              email,
              (
                await db
                  .selectFrom("usuarios")
                  .select("id")
                  .where("email", "=", email)
                  .executeTakeFirstOrThrow()
              ).id,
            ] as const,
        ),
      ),
    );
    await db.destroy();

    await app.inject({ method: "GET", url: "/api/me", headers });
    const ver = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: ids[LUCIA], motivo: "Incidencia de prueba", minutos: 15 },
    });
    expect(ver.statusCode).toBe(201);
    await app.inject({ method: "GET", url: "/api/me", headers });

    const fines = deAccion(eventos(), "request.end").filter(
      (e) => e.http.request.route === "/api/me",
    );
    expect(fines).toHaveLength(2);
    expect(fines[0]?.user).toEqual({ id: String(ids[MARTA]) });
    expect(fines[1]?.user).toEqual({
      id: String(ids[LUCIA]),
      actor_id: String(ids[MARTA]),
      impersonation_mode: "ver",
    });
    const completo = lineas.join("");
    for (const dato of [
      MARTA,
      LUCIA,
      IVAN,
      "Persona Prueba01",
      headers.cookie.split("=")[1] ?? "?",
    ]) {
      expect(completo, dato).not.toContain(dato);
    }
  });
});

describe("registro estructurado: redacción", () => {
  it("una petición que falla no deja correos ni tokens, y un campo password se oculta", async () => {
    const { eventos, lineas } = await crear();
    const fallo = await app.inject({ method: "GET", url: "/api/pruebas/fallo" });
    expect(fallo.statusCode).toBe(500);
    await app.inject({ method: "GET", url: "/api/pruebas/detalle" });

    const errores = deAccion(eventos(), "error");
    expect(errores).toHaveLength(1);
    expect(errores[0]?.error).not.toHaveProperty("message");
    const aviso = deAccion(eventos(), "app.log").find((e) => e.message === "intento rechazado");
    expect(aviso?.details).toEqual({ password: "[REDACTED]", intento: 3 });
    const completo = lineas.join("");
    expect(completo).not.toContain(CLAVE);
    expect(completo).not.toContain("abcdef0123456789");
    expect(completo).not.toMatch(/@ejemplo\.invalid/);
  });
});

describe("registro estructurado: dirección del cliente", () => {
  const peticion = () =>
    app.inject({
      method: "GET",
      url: "/api/healthz",
      remoteAddress: "10.0.3.7",
      headers: { "x-forwarded-for": "203.0.113.9" },
    });

  it("sin TRUST_PROXY anota la dirección de la conexión y no la de X-Forwarded-For", async () => {
    const { eventos } = await crear();
    await peticion();
    const fin = deAccion(eventos(), "request.end")[0];
    expect(fin?.client).toEqual({ ip: "10.0.3.7" });
    expect(deAccion(eventos(), "request.start")[0]?.client).toEqual({ ip: "10.0.3.7" });
  });

  it("con TRUST_PROXY anota la dirección que declara el proxy", async () => {
    const { eventos } = await crear({ trustProxy: true });
    await peticion();
    expect(deAccion(eventos(), "request.end")[0]?.client).toEqual({ ip: "203.0.113.9" });
  });

  it("un login fallido deja su dirección en la línea de la petición", async () => {
    const { eventos } = await crear();
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "10.0.3.8",
      payload: { email: MARTA, password: "incorrecta" },
    });
    expect(res.statusCode).toBe(401);
    const fin = deAccion(eventos(), "request.end")[0];
    expect(fin).toMatchObject({
      log: { level: "WARN" },
      client: { ip: "10.0.3.8" },
      http: { request: { route: "/api/auth/login" }, response: { status_code: 401 } },
    });
  });
});
