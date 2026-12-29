import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const variablesCss: string = readFileSync(new URL("../variables.css", import.meta.url), "utf8");
const comunCss: string = readFileSync(new URL("../comun.css", import.meta.url), "utf8");

function parseBlockTokens(css: string, selectorRegex: RegExp): Record<string, string> {
  const match = selectorRegex.exec(css);
  if (!match?.[1]) return {};
  const tokens: Record<string, string> = {};
  for (const m of match[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = m[1];
    const value = m[2];
    if (name && value) tokens[name] = value.trim();
  }
  return tokens;
}

function parseTokens(css: string): Record<string, string> {
  return parseBlockTokens(css, /:root\s*\{([^}]*)\}/i);
}

function parseDarkTokens(css: string): Record<string, string> {
  return {
    ...parseTokens(css),
    ...parseBlockTokens(css, /\[data-tema="oscuro"\]\s*\{([^}]*)\}/i),
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("WCAG 2.1 contrast and Mistica Telefonica brand tokens", () => {
  const tokens = parseTokens(variablesCss);

  it("removes legacy non-Mistica hex values from variables.css", () => {
    const cssLower = variablesCss.toLowerCase();
    for (const legacy of [
      "#0a1f44",
      "#0a58ca",
      "#0f1b33",
      "#eef1f6",
      "#4a5873",
      "#d5dbe6",
      "#b42318",
      "#8a4b00",
      "#05603a",
    ]) {
      expect(cssLower).not.toContain(legacy);
    }
  });

  it("defines the full Mistica Telefonica light palette tokens", () => {
    expect(tokens["--bg"]?.toLowerCase()).toBe("#ffffff");
    expect(tokens["--bg-alt"]?.toLowerCase()).toBe("#f2f4ff");
    expect(tokens["--surface"]?.toLowerCase()).toBe("#ffffff");
    expect(tokens["--ink"]?.toLowerCase()).toBe("#031a34");
    expect(tokens["--navy"]?.toLowerCase()).toBe("#031a34");
    expect(tokens["--muted"]?.toLowerCase()).toBe("#58617a");
    expect(tokens["--line"]?.toLowerCase()).toBe("#d1d5e4");
    expect(tokens["--line-alta"]?.toLowerCase()).toBe("#6e7894");
    expect(tokens["--cabecera"]?.toLowerCase()).toBe("#0066ff");
    expect(tokens["--pri"]?.toLowerCase()).toBe("#0066ff");
    expect(tokens["--pri-hover"]?.toLowerCase()).toBe("#0356c9");
    expect(tokens["--link-bg"]?.toLowerCase()).toBe("#0356c9");
    expect(tokens["--red"]?.toLowerCase()).toBe("#c82c1e");
    expect(tokens["--red-t"]?.toLowerCase()).toBe("#f9eeed");
    expect(tokens["--red-b"]?.toLowerCase()).toBe("#f2b1a5");
    expect(tokens["--amb"]?.toLowerCase()).toBe("#473515");
    expect(tokens["--amb-t"]?.toLowerCase()).toBe("#fcf7db");
    expect(tokens["--amb-b"]?.toLowerCase()).toBe("#e4c35c");
    expect(tokens["--grn"]?.toLowerCase()).toBe("#253d3c");
    expect(tokens["--grn-t"]?.toLowerCase()).toBe("#ebffff");
    expect(tokens["--grn-b"]?.toLowerCase()).toBe("#9ed3d8");
    expect(tokens["--blu"]?.toLowerCase()).toBe("#0356c9");
    expect(tokens["--blu-t"]?.toLowerCase()).toBe("#e5f0ff");
    expect(tokens["--blu-b"]?.toLowerCase()).toBe("#b2d1ff");
    expect(tokens["--r"]?.toLowerCase()).toBe("10px");
    expect(tokens["--sh"]).toContain("rgba(3, 26, 52,");
    expect(tokens["--sh"]).not.toContain("15, 27, 51");
  });

  it("keeps >= 4.5:1 contrast for white text on header, primary button, hover, and navy", () => {
    expect(contrastRatio("#ffffff", tokens["--cabecera"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--pri"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--pri-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--navy"] ?? "")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for primary and secondary text on surface, bg, and bg-alt", () => {
    const surface = tokens["--surface"] ?? "";
    const bg = tokens["--bg"] ?? "";
    const bgAlt = tokens["--bg-alt"] ?? "";
    expect(contrastRatio(tokens["--ink"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--ink"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--ink"] ?? "", bgAlt)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--navy"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--navy"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--muted"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--muted"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--muted"] ?? "", bgAlt)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for links on bg, surface, and bg-alt", () => {
    const surface = tokens["--surface"] ?? "";
    const bg = tokens["--bg"] ?? "";
    const bgAlt = tokens["--bg-alt"] ?? "";
    expect(contrastRatio(tokens["--pri"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--pri"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--link-bg"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--link-bg"] ?? "", bgAlt)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--pri-hover"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for semantic text on semantic backgrounds", () => {
    expect(contrastRatio(tokens["--grn"] ?? "", tokens["--grn-t"] ?? "")).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(tokens["--amb"] ?? "", tokens["--amb-t"] ?? "")).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(tokens["--red"] ?? "", tokens["--red-t"] ?? "")).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(tokens["--blu"] ?? "", tokens["--blu-t"] ?? "")).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("keeps >= 3.0:1 WCAG 1.4.11 non-text contrast for --line-alta on --surface", () => {
    expect(
      contrastRatio(tokens["--line-alta"] ?? "", tokens["--surface"] ?? ""),
    ).toBeGreaterThanOrEqual(3.0);
  });

  it("uses Mistica danger button colors with >= 4.5:1 contrast and no #8f1b11 in comun.css", () => {
    const comunLower = comunCss.toLowerCase();
    expect(comunLower).not.toContain("#8f1b11");
    expect(comunLower).toContain("#d22a1e");
    expect(comunLower).toContain("#c82c1e");
    expect(contrastRatio("#ffffff", "#d22a1e")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", "#c82c1e")).toBeGreaterThanOrEqual(4.5);
  });

  it("removes hardcoded light-only surface/text colors from shared comun.css", () => {
    const comunLower = comunCss.toLowerCase();
    for (const hardcoded of ["#23324f", "#e5e9f1", "#fafcff", "#eef3fc"]) {
      expect(comunLower).not.toContain(hardcoded);
    }
  });
});

describe("WCAG 2.1 contrast and Mistica Telefonica dark mode tokens", () => {
  const darkTokens = parseDarkTokens(variablesCss);

  it("defines the [data-tema='oscuro'] block with color-scheme: dark and Mistica dark tokens", () => {
    const darkBlock = /\[data-tema="oscuro"\]\s*\{([^}]*)\}/i.exec(variablesCss)?.[1] ?? "";
    expect(darkBlock).toContain("color-scheme: dark");
    expect(darkTokens["--bg"]?.toLowerCase()).toBe("#000522");
    expect(darkTokens["--bg-alt"]?.toLowerCase()).toBe("#000522");
    expect(darkTokens["--surface"]?.toLowerCase()).toBe("#00182f");
    expect(darkTokens["--ink"]?.toLowerCase()).toBe("#f7f7ff");
    expect(darkTokens["--muted"]?.toLowerCase()).toBe("#b0b6ca");
    expect(darkTokens["--line"]?.toLowerCase()).toBe("#00264d");
    expect(darkTokens["--line-alta"]?.toLowerCase()).toBe("#6e7894");
    expect(darkTokens["--cabecera"]?.toLowerCase()).toBe("#000522");
    expect(darkTokens["--cabecera-borde"]?.toLowerCase()).toBe("#00264d");
  });

  it("keeps >= 4.5:1 contrast for primary, secondary, and link text on dark bg and surface", () => {
    const bg = darkTokens["--bg"] ?? "";
    const surface = darkTokens["--surface"] ?? "";
    expect(contrastRatio(darkTokens["--ink"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--ink"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--muted"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--muted"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--pri"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--pri"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--link-bg"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkTokens["--link-bg"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for white text on dark header, primary button, and danger buttons", () => {
    expect(contrastRatio("#ffffff", darkTokens["--cabecera"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", darkTokens["--pri-btn"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", darkTokens["--pri-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", darkTokens["--dng"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", darkTokens["--dng-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for dark semantic tags", () => {
    expect(
      contrastRatio(darkTokens["--grn"] ?? "", darkTokens["--grn-t"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkTokens["--amb"] ?? "", darkTokens["--amb-t"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkTokens["--red"] ?? "", darkTokens["--red-t"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkTokens["--blu"] ?? "", darkTokens["--blu-t"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(darkTokens["--vio"] ?? "", darkTokens["--vio-t"] ?? ""),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 3.0:1 non-text contrast for borders and focus ring in dark mode", () => {
    expect(
      contrastRatio(darkTokens["--line-alta"] ?? "", darkTokens["--surface"] ?? ""),
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(darkTokens["--line-alta"] ?? "", darkTokens["--bg"] ?? ""),
    ).toBeGreaterThanOrEqual(3.0);
    expect(
      contrastRatio(darkTokens["--pri"] ?? "", darkTokens["--surface"] ?? ""),
    ).toBeGreaterThanOrEqual(3.0);
  });

  it("forces light variables in @media print", () => {
    expect(variablesCss).toMatch(/@media\s+print\s*\{[\s\S]*color-scheme:\s*light/i);
    expect(variablesCss).toMatch(/@media\s+print\s*\{[\s\S]*--bg:\s*#ffffff/i);
    expect(variablesCss).toMatch(/@media\s+print\s*\{[\s\S]*--ink:\s*#031a34/i);
  });
});
