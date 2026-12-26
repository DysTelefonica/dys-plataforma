import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, it } from "vitest";

it("una migración que falla sale con 1 y deja un texto fijo y el código, sin el mensaje del error", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    ["--conditions=development", "--import", "tsx", join("src", "server", "migrate.ts")],
    {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
      // El puerto 1 no lo escucha nadie.
      env: { ...process.env, DATABASE_URL: "postgres://persona_prueba@127.0.0.1:1/base" },
    },
  );
  expect(status).toBe(1);
  const linea = stderr.split("\n").find((l) => l.startsWith("{"));
  expect(JSON.parse(linea ?? "{}")).toMatchObject({
    log: { level: "FATAL" },
    message: "Database migration failed",
    error: { code: "ECONNREFUSED" },
  });
  expect(stderr).not.toContain("connect ECONNREFUSED");
});
