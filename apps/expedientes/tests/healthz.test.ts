import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyPluginAsync } from "fastify";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";

const DATABASE_URL = "postgres://u:p@localhost:5432/db";
const SESSION_SECRET = randomBytes(32).toString("hex");

async function getHealth(env: NodeJS.ProcessEnv) {
  const config = loadConfig(env);
  // /api/healthz es público y no toca la BD: la conexión no llega a abrirse.
  const db = createDb(config.databaseUrl);
  const app = await buildApp({
    commit: config.commit,
    despliegue: config.despliegue,
    db,
    sessionSecret: config.sessionSecret,
  });
  const res = await app.inject({ method: "GET", url: "/api/healthz" });
  await app.close();
  await db.destroy();
  return res;
}

describe("GET /api/healthz", () => {
  it("devuelve el commit de APP_COMMIT sin necesidad de sesión", async () => {
    const res = await getHealth({
      NODE_ENV: "test",
      DATABASE_URL,
      SESSION_SECRET,
      APP_COMMIT: "abc1234",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "abc1234" });
  });

  it("devuelve dev si APP_COMMIT no está definido", async () => {
    const res = await getHealth({ NODE_ENV: "test", DATABASE_URL, SESSION_SECRET });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "dev" });
  });

  it("incluye despliegue cuando APP_DESPLIEGUE está definido", async () => {
    const res = await getHealth({
      NODE_ENV: "test",
      DATABASE_URL,
      SESSION_SECRET,
      APP_COMMIT: "abc1234",
      APP_DESPLIEGUE: "2026-12-29T13:15:00Z",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: "ok",
      commit: "abc1234",
      despliegue: "2026-12-29T13:15:00Z",
    });
  });
});

describe("guardia de rutas fuera de /api (5.11)", () => {
  it.each<[string, FastifyPluginAsync]>([
    ["GET /fuera", async (a) => void a.get("/fuera", async () => "datos")],
    ["GET /*", async (a) => void a.get("/*", async () => "datos")],
  ])("no arranca si se registra %s sin webRoot", async (ruta, plugin) => {
    const db = createDb(DATABASE_URL);
    try {
      await expect(
        buildApp({ commit: "test", db, sessionSecret: SESSION_SECRET, plugins: [plugin] }),
      ).rejects.toThrow(`Ruta fuera de /api, sin control de acceso: ${ruta}`);
    } finally {
      await db.destroy();
    }
  });

  it("no arranca con POST /* incluso con webRoot, pero sí arranca con webRoot válido", async () => {
    const raiz = await mkdtemp(join(tmpdir(), "exp-web-"));
    await writeFile(join(raiz, "index.html"), "<title>expedientes</title>");
    const db = createDb(DATABASE_URL);
    try {
      const app = await buildApp({
        commit: "test",
        db,
        sessionSecret: SESSION_SECRET,
        webRoot: raiz,
      });
      await app.close();

      const mala: FastifyPluginAsync = async (a) => {
        a.post("/*", async () => "datos");
      };
      await expect(
        buildApp({
          commit: "test",
          db,
          sessionSecret: SESSION_SECRET,
          webRoot: raiz,
          plugins: [mala],
        }),
      ).rejects.toThrow("Ruta fuera de /api, sin control de acceso: POST /*");
    } finally {
      await db.destroy();
      await rm(raiz, { recursive: true, force: true });
    }
  });
});
