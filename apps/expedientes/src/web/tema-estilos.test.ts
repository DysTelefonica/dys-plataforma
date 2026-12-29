/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesCss: string = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const variablesCss: string = readFileSync(
  new URL("../../../../paquetes/ui/src/variables.css", import.meta.url),
  "utf8",
);
const indexHtml: string = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const mainTsx: string = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");

/** Official Mistica Telefonica palette hex values (lowercase). */
const MISTICA_PALETTE = new Set([
  "#0066ff",
  "#e5f0ff",
  "#b2d1ff",
  "#80b3ff",
  "#0356c9",
  "#002e73",
  "#eac344",
  "#fdf9ec",
  "#f0d57c",
  "#69581f",
  "#e4c35c",
  "#fcf7db",
  "#f3e996",
  "#a7863e",
  "#473515",
  "#d6786b",
  "#f9eeed",
  "#f2b1a5",
  "#d22a1e",
  "#c82c1e",
  "#843c34",
  "#491818",
  "#b86be8",
  "#f8f0fd",
  "#cd97ef",
  "#7f258e",
  "#471551",
  "#75c0c7",
  "#ebffff",
  "#9ed3d8",
  "#528889",
  "#253d3c",
  "#f7f7ff",
  "#f2f4ff",
  "#d1d5e4",
  "#b0b6ca",
  "#8f97af",
  "#6e7894",
  "#58617a",
  "#414b61",
  "#2b3447",
  "#031a34",
  "#ffffff",
  "#000000",
  "#000522",
  "#00182f",
  "#00264d",
  "#227aff",
]);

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

function stripTokenBlocksAndComments(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@media\s+print\s*\{\s*:root\s*,\s*\[data-tema="oscuro"\]\s*\{[^}]*\}\s*\}/gi, "")
    .replace(/:root\s*\{[^}]*\}/gi, "")
    .replace(/\[data-tema="oscuro"\]\s*\{[^}]*\}/gi, "");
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

describe("Expedientes dark mode CSS tokens and contrast", () => {
  const uiLight = parseBlockTokens(variablesCss, /:root\s*\{([^}]*)\}/i);
  const uiDark = {
    ...uiLight,
    ...parseBlockTokens(variablesCss, /\[data-tema="oscuro"\]\s*\{([^}]*)\}/i),
  };
  const appLight = parseBlockTokens(stylesCss, /:root\s*\{([^}]*)\}/i);
  const appDark = {
    ...appLight,
    ...parseBlockTokens(stylesCss, /\[data-tema="oscuro"\]\s*\{([^}]*)\}/i),
  };

  it("contains no raw hex or rgb/hsl colors outside :root / [data-tema='oscuro'] token blocks", () => {
    const body = stripTokenBlocksAndComments(stylesCss);
    const matches = [...body.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi)].map(
      (m) => m[0],
    );
    expect(matches).toEqual([]);
  });

  it("uses only official Mistica Telefonica hex values in app-local token definitions", () => {
    for (const [mode, tokens] of [
      ["light", appLight],
      ["dark", appDark],
    ] as const) {
      for (const [name, value] of Object.entries(tokens)) {
        if (/^#[0-9a-f]{3,8}$/i.test(value)) {
          expect(MISTICA_PALETTE.has(value.toLowerCase()), `${mode} ${name}: ${value}`).toBe(true);
        }
      }
    }
  });

  it("maintains WCAG 2.1 contrast for app-local light tokens", () => {
    const ink = uiLight["--ink"] ?? "";
    const muted = uiLight["--muted"] ?? "";
    const blu = uiLight["--blu"] ?? "";
    const surface = uiLight["--surface"] ?? "";

    expect(contrastRatio(ink, appLight["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, appLight["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blu, appLight["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(ink, appLight["--exp-zebra"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(ink, appLight["--exp-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, appLight["--exp-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(appLight["--exp-amb-accent"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(appLight["--exp-ok-dot"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(appLight["--exp-marco"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
  });

  it("maintains WCAG 2.1 contrast for app-local dark tokens", () => {
    const ink = uiDark["--ink"] ?? "";
    const muted = uiDark["--muted"] ?? "";
    const blu = uiDark["--blu"] ?? "";
    const linkBg = uiDark["--link-bg"] ?? "";
    const pri = uiDark["--pri"] ?? "";
    const surface = uiDark["--surface"] ?? "";

    expect(contrastRatio(ink, appDark["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, appDark["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blu, appDark["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(linkBg, appDark["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(pri, appDark["--exp-surface-alt"] ?? "")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(ink, appDark["--exp-zebra"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, appDark["--exp-zebra"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(ink, appDark["--exp-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, appDark["--exp-hover"] ?? "")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(appDark["--exp-amb-accent"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(appDark["--exp-ok-dot"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(appDark["--exp-marco"] ?? "", surface)).toBeGreaterThanOrEqual(3.0);
  });

  it("resets app-local tokens to light mode inside @media print", () => {
    expect(stylesCss).toMatch(
      /@media\s+print\s*\{\s*:root\s*,\s*\[data-tema="oscuro"\]\s*\{[\s\S]*--exp-surface-alt:/i,
    );
  });

  it("enables CSP-safe theme bootstrap in main.tsx with the Mistica folder favicon", () => {
    const faviconSvg = readFileSync(new URL("../../public/favicon.svg", import.meta.url), "utf8");
    expect(indexHtml).not.toMatch(/<script(?:\s[^>]*)?>[\s\S]*?\S[\s\S]*?<\/script>/i);
    expect(indexHtml).toContain('rel="icon"');
    expect(indexHtml).toContain('href="/favicon.svg"');
    expect(faviconSvg).toContain("#0066FF");
    expect(mainTsx).toContain("iniciarTema");
  });
});
