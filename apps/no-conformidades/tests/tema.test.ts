import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = resolve(import.meta.dirname, "../src/web");

describe("modo oscuro compartido", () => {
  it("inicia el tema de forma síncrona en main.tsx antes de createRoot y sin script inline", () => {
    const main = readFileSync(resolve(WEB, "main.tsx"), "utf8");
    const html = readFileSync(resolve(WEB, "../../index.html"), "utf8");

    expect(main).toMatch(/import\s*\{[^}]*\biniciarTema\b[^}]*\}\s*from\s*"@dys\/ui\/tema"/);
    const posTema = main.indexOf("iniciarTema()");
    const posRoot = main.indexOf("createRoot(");
    expect(posTema).toBeGreaterThan(-1);
    expect(posRoot).toBeGreaterThan(posTema);

    // CSP script-src 'self': ningún <script> sin atributo src en index.html.
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);

    // La cabecera activa el selector de tema compartido.
    const cabecera = readFileSync(resolve(WEB, "Cabecera.tsx"), "utf8");
    expect(cabecera).toMatch(/<CabeceraComun[\s\S]*\bmodoOscuro\b/);
  });

  it("styles.css no deja colores fijos incompatibles con el modo oscuro", () => {
    const css = readFileSync(resolve(WEB, "styles.css"), "utf8");
    const colores = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map((m) =>
      m[0].toLowerCase(),
    );
    // Solo se permite #fff como tinta sobre fondos sólidos oscuros (--pri-btn, --pri-hover, --dng).
    expect(colores.filter((c) => c !== "#fff")).toEqual([]);
    // En modo oscuro --pri y --red son tonos claros; el fondo de texto blanco debe usar --pri-btn y --dng.
    expect(css).not.toMatch(/\.btn\.pri\s*\{[^}]*background:\s*var\(--pri\)/);
    expect(css).not.toMatch(/background:\s*var\(--red\);\s*\n\s*color:\s*#fff/i);
  });
});
