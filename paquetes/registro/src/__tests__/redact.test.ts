import { describe, expect, it } from "vitest";
import { isSensitiveKey } from "../redact.js";

describe("claves que no se escriben en el registro", () => {
  it.each(["x-lanzadera-pase", "X-Lanzadera-Pase", "x_lanzadera_pase", "authorization"])(
    "%s",
    (clave) => {
      expect(isSensitiveKey(clave)).toBe(true);
    },
  );

  it("no oculta una clave corriente", () => {
    expect(isSensitiveKey("content-type")).toBe(false);
  });
});
