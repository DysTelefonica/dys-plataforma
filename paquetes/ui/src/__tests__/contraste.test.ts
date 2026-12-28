// @ts-expect-error Vitest runs in Node; tsconfig keeps types: []
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const variablesCss: string = readFileSync(new URL("../variables.css", import.meta.url), "utf8");

function parseTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1];
    const value = match[2];
    if (name && value) tokens[name] = value.trim();
  }
  return tokens;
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

  it("removes legacy #0a1f44 and #0a58ca values from variables.css", () => {
    expect(variablesCss.toLowerCase()).not.toContain("#0a1f44");
    expect(variablesCss.toLowerCase()).not.toContain("#0a58ca");
  });

  it("defines Mistica Telefonica brand tokens and preserves semantic tokens", () => {
    expect(tokens["--cabecera"]?.toLowerCase()).toBe("#0066ff");
    expect(tokens["--pri"]?.toLowerCase()).toBe("#0066ff");
    expect(tokens["--pri-hover"]?.toLowerCase()).toBe("#0356c9");
    expect(tokens["--link-bg"]?.toLowerCase()).toBe("#0356c9");
    expect(tokens["--ink"]?.toLowerCase()).toBe("#031a34");
    expect(tokens["--navy"]?.toLowerCase()).toBe("#031a34");
    expect(tokens["--bg"]?.toLowerCase()).toBe("#eef1f6");
    expect(tokens["--surface"]?.toLowerCase()).toBe("#fff");
    expect(tokens["--red"]?.toLowerCase()).toBe("#b42318");
    expect(tokens["--amb"]?.toLowerCase()).toBe("#8a4b00");
    expect(tokens["--grn"]?.toLowerCase()).toBe("#05603a");
  });

  it("keeps >= 4.5:1 contrast for white text on header, primary button, hover, and navy", () => {
    expect(contrastRatio("#ffffff", tokens["--cabecera"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--pri"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--pri-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", tokens["--navy"] ?? "")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for primary text on surface and page background", () => {
    const surface = tokens["--surface"] ?? "";
    const bg = tokens["--bg"] ?? "";
    expect(contrastRatio(tokens["--ink"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--ink"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--navy"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--navy"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps >= 4.5:1 contrast for links on surface (#0066FF) and page background (#0356C9)", () => {
    const surface = tokens["--surface"] ?? "";
    const bg = tokens["--bg"] ?? "";
    expect(contrastRatio(tokens["--pri"] ?? "", surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--link-bg"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens["--pri-hover"] ?? "", bg)).toBeGreaterThanOrEqual(4.5);
  });
});
