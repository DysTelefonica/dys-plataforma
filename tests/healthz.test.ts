import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";

const DATABASE_URL = "postgres://u:p@localhost:5432/db";

async function getHealth(env: NodeJS.ProcessEnv) {
  const app = await buildApp({ commit: loadConfig(env).commit });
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

  it("devuelve dev si APP_COMMIT no está definido", async () => {
    const res = await getHealth({ DATABASE_URL });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", commit: "dev" });
  });
});
