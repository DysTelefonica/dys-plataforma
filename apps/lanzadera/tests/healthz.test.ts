import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { SESSION_SECRET } from "./helpers.js";

const DATABASE_URL = "postgres://u:p@localhost:5432/db";

async function getHealth(env: NodeJS.ProcessEnv) {
  const config = loadConfig({ SESSION_SECRET, ...env });
  // La conexión es perezosa: este test no toca la BD.
  const app = await buildApp({
    commit: config.commit,
    despliegue: config.despliegue,
    db: createDb(config.databaseUrl),
    sessionSecret: config.sessionSecret,
  });
  const res = await app.inject({ method: "GET", url: "/api/healthz" });
  await app.close();
  return res;
}

describe("GET /api/healthz", () => {
  it("devuelve el commit de APP_COMMIT", async () => {
    const res = await getHealth({ DATABASE_URL, APP_COMMIT: "abc1234" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "abc1234" });
  });

  it("incluye despliegue cuando APP_DESPLIEGUE está definido", async () => {
    const res = await getHealth({
      DATABASE_URL,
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

  it("devuelve dev si APP_COMMIT no está definido", async () => {
    const res = await getHealth({ DATABASE_URL });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "dev" });
  });
});
