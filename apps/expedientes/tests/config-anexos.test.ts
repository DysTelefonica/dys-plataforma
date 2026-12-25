import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";

const BASE = {
  NODE_ENV: "test",
  DATABASE_URL: "postgres://x",
  SESSION_SECRET: randomBytes(32).toString("hex"),
};

describe("configuración de los anexos", () => {
  it("sin variables, los anexos quedan sin configurar", () => {
    expect(loadConfig(BASE).anexos).toBeUndefined();
  });

  it("ANEXOS_ALMACEN=fs con ANEXOS_FS_RAIZ: raíz, y 50 MB de máximo por defecto", () => {
    expect(
      loadConfig({ ...BASE, ANEXOS_ALMACEN: "fs", ANEXOS_FS_RAIZ: " /datos/anexos " }).anexos,
    ).toEqual({ almacen: "fs", raiz: "/datos/anexos", maxBytes: 50 * 1024 * 1024 });
  });

  it("ANEXOS_MAX_MB cambia el máximo", () => {
    expect(
      loadConfig({ ...BASE, ANEXOS_ALMACEN: "fs", ANEXOS_FS_RAIZ: "/d", ANEXOS_MAX_MB: "10" })
        .anexos?.maxBytes,
    ).toBe(10 * 1024 * 1024);
  });

  it("rechaza un almacén desconocido, `fs` sin raíz, una raíz sin almacén y un máximo no válido", () => {
    expect(() => loadConfig({ ...BASE, ANEXOS_ALMACEN: "s3" })).toThrow();
    expect(() => loadConfig({ ...BASE, ANEXOS_ALMACEN: "fs" })).toThrow();
    expect(() => loadConfig({ ...BASE, ANEXOS_ALMACEN: "fs", ANEXOS_FS_RAIZ: "  " })).toThrow();
    expect(() => loadConfig({ ...BASE, ANEXOS_FS_RAIZ: "/d" })).toThrow();
    for (const mb of ["0", "-1", "abc", "1.5"]) {
      expect(() =>
        loadConfig({ ...BASE, ANEXOS_ALMACEN: "fs", ANEXOS_FS_RAIZ: "/d", ANEXOS_MAX_MB: mb }),
      ).toThrow();
    }
  });

  it("PRESERVE: la configuración existente no cambia (E2E_CARPETA_ENTRADA y puerto)", () => {
    const c = loadConfig({ ...BASE, E2E_CARPETA_ENTRADA: "/e2e", PORT: "9000" });
    expect(c.carpetaEntradaE2E).toBe("/e2e");
    expect(c.port).toBe(9000);
  });
});
