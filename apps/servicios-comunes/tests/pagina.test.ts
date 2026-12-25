import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("página de la aplicación", () => {
  it("el título es «Tareas de desarrollo»", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(html).toContain("<title>Tareas de desarrollo</title>");
  });
});
