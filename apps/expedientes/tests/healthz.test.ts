import { randomBytes } from "node:crypto";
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
  const app = await buildApp({ commit: config.commit, db, sessionSecret: config.sessionSecret });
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
});
