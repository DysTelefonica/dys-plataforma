import { describe, expect, it } from "vitest";
import { mensajeVersion } from "./version";

describe("mensajeVersion", () => {
  it("si cambió, dice las dos versiones", () => {
    const m = mensajeVersion({
      versionCambiada: true,
      versionProbada: "a1",
      versionAlEnviar: "b2",
    });
    expect(m.aviso).toBe(true);
    expect(m.texto).toContain("la a1");
    expect(m.texto).toContain("la b2");
  });

  it("solo afirma que no cambió cuando el servidor lo dice", () => {
    const m = mensajeVersion({
      versionCambiada: false,
      versionProbada: "a1",
      versionAlEnviar: "a1",
    });
    expect(m).toEqual({
      aviso: false,
      texto: "La versión desplegada no ha cambiado desde que la tarea pasó a prueba.",
    });
  });

  it("si no se sabe (null), no dice que sea la misma", () => {
    for (const versionAlEnviar of ["a1", null]) {
      const m = mensajeVersion({ versionCambiada: null, versionProbada: "a1", versionAlEnviar });
      expect(m.aviso).toBe(true);
      expect(m.texto).not.toContain("no ha cambiado");
      expect(m.texto).toMatch(/No se ha podido/);
    }
  });
});
