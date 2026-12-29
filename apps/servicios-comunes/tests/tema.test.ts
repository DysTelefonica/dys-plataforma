import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = resolve(import.meta.dirname, "../src/web");

describe("modo oscuro compartido", () => {
  it("inicia el tema de forma síncrona en main.tsx antes de createRoot, sin script inline y con selector en Cabecera", () => {
    const main = readFileSync(resolve(WEB, "main.tsx"), "utf8");
    const html = readFileSync(resolve(WEB, "../../index.html"), "utf8");
    const marco = readFileSync(resolve(WEB, "marco.tsx"), "utf8");

    expect(main).toMatch(/import\s*\{[^}]*\biniciarTema\b[^}]*\}\s*from\s*"@dys\/ui\/tema"/);
    const posTema = main.indexOf("iniciarTema()");
    const posRoot = main.indexOf("createRoot(");
    expect(posTema).toBeGreaterThan(-1);
    expect(posRoot).toBeGreaterThan(posTema);

    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(marco).toMatch(/<Cabecera[\s\S]*\bmodoOscuro\b/);
  });

  it("styles.css no deja colores fijos incompatibles con el modo oscuro", () => {
    const css = readFileSync(resolve(WEB, "styles.css"), "utf8");
    const colores = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map((m) =>
      m[0].toLowerCase(),
    );
    // Solo #fff sobre botones/pastillas oscuras y el scrim translúcido de dialog::backdrop.
    const permitidos = new Set(["#fff", "rgba(15, 27, 51, 0.45)"]);
    expect(colores.filter((c) => !permitidos.has(c))).toEqual([]);
    expect(css).not.toMatch(/var\(--navy\)/);
  });
});
