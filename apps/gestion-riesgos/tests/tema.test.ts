import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createLogger } from "@dys/registro";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";

const WEB = resolve(import.meta.dirname, "../src/web");

describe("modo oscuro compartido y despliegue en healthz", () => {
  it("inicia el tema de forma síncrona en main.tsx antes de createRoot y sin script inline", () => {
    const main = readFileSync(resolve(WEB, "main.tsx"), "utf8");
    const html = readFileSync(resolve(WEB, "../../index.html"), "utf8");

    expect(main).toMatch(/import\s*\{[^}]*\biniciarTema\b[^}]*\}\s*from\s*"@dys\/ui\/tema"/);
    const posTema = main.indexOf("iniciarTema()");
    const posRoot = main.indexOf("createRoot(");
    expect(posTema).toBeGreaterThan(-1);
    expect(posRoot).toBeGreaterThan(posTema);

    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);

    const cabecera = readFileSync(resolve(WEB, "Cabecera.tsx"), "utf8");
    expect(cabecera).toMatch(/<CabeceraComun[\s\S]*\bmodoOscuro\b/);
  });

  it("styles.css no deja colores fijos incompatibles con el modo oscuro", () => {
    const css = readFileSync(resolve(WEB, "styles.css"), "utf8");
    const colores = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map((m) =>
      m[0].toLowerCase(),
    );
    expect(colores.filter((c) => c !== "#fff")).toEqual([]);
    expect(css).not.toMatch(/\.btn\.pri\s*\{[^}]*background:\s*var\(--pri\)/);
    expect(css).not.toMatch(/background:\s*var\(--red\);\s*\n\s*color:\s*#fff/i);
  });

  it("/api/healthz expone despliegue cuando APP_DESPLIEGUE está definido", async () => {
    const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
    const app = await buildApp(
      loadConfig({
        NODE_ENV: "test",
        APP_COMMIT: "abc1234",
        APP_DESPLIEGUE: "2026-12-29T15:00:00Z",
      }),
      { logger },
    );
    try {
      const res = await app.inject({ url: "/api/healthz" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: "ok",
        commit: "abc1234",
        despliegue: "2026-12-29T15:00:00Z",
      });
    } finally {
      await app.close();
    }
  });
});
