import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { SESSION_SECRET } from "./helpers.js";

const PAGINA = "<!doctype html><title>Lanzadera</title><div id=root></div>";
let carpeta: string;
let app: FastifyInstance;

beforeAll(() => {
  carpeta = mkdtempSync(join(tmpdir(), "lanzadera-web-acceso-"));
  writeFileSync(join(carpeta, "index.html"), PAGINA);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
afterEach(() => app.close());

describe("S2/S3 · la página /acceso", () => {
  it("no envía el Referer, no se guarda en caché y es la página de la aplicación", async () => {
    app = await buildApp({
      commit: "test",
      db: createDb(loadDatabaseUrl()),
      sessionSecret: SESSION_SECRET,
      webRoot: carpeta,
    });
    for (const url of ["/acceso", "/acceso?x=1"]) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe(PAGINA);
      expect(res.headers["referrer-policy"]).toBe("no-referrer");
      expect(res.headers["cache-control"]).toContain("no-store");
    }
  });
});
