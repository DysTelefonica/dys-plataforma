import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import { entorno } from "./ayudas.js";

const mensaje = (env: Record<string, string | undefined>) => {
  try {
    loadConfig(env);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("loadConfig no ha fallado");
};

describe("configuración de la entrada de máquinas", () => {
  it("sin DESARROLLO_JWT_SECRET la entrada está apagada, y un valor en blanco cuenta como sin valor", () => {
    expect(loadConfig(entorno()).desarrolloJwtSecret).toBeUndefined();
    expect(
      loadConfig(entorno({ DESARROLLO_JWT_SECRET: "   " })).desarrolloJwtSecret,
    ).toBeUndefined();
  });

  it("acepta un secreto de 32 caracteres o más, tal cual", () => {
    const secreto = "s".repeat(32);
    expect(loadConfig(entorno({ DESARROLLO_JWT_SECRET: secreto })).desarrolloJwtSecret).toBe(
      secreto,
    );
  });

  it("rechaza un secreto de menos de 32 caracteres sin repetir su valor", () => {
    const corto = "corto-pero-secreto-123456789012";
    expect(corto).toHaveLength(31);
    const texto = mensaje(entorno({ DESARROLLO_JWT_SECRET: corto }));
    expect(texto).toContain("DESARROLLO_JWT_SECRET");
    expect(texto).toContain("al menos 32 caracteres");
    expect(texto).not.toContain(corto);
  });

  it("TRUST_PROXY no confía en ningún proxy por defecto", () => {
    expect(loadConfig(entorno()).trustProxy).toBe(false);
    expect(loadConfig(entorno({ TRUST_PROXY: "  " })).trustProxy).toBe(false);
  });

  it("TRUST_PROXY admite un número de saltos o una lista de IP y CIDR", () => {
    expect(loadConfig(entorno({ TRUST_PROXY: "1" })).trustProxy).toBe(1);
    expect(loadConfig(entorno({ TRUST_PROXY: "10.0.0.0/8, ::1" })).trustProxy).toEqual([
      "10.0.0.0/8",
      "::1",
    ]);
  });

  it.each(["verdadero", "10.0.0.0/33", "999.1.1.1", "10.0.0.1/8/2", "1,x"])(
    "rechaza TRUST_PROXY=%s nombrando la variable",
    (valor) => {
      const texto = mensaje(entorno({ TRUST_PROXY: valor }));
      expect(texto).toContain("TRUST_PROXY");
    },
  );
});

describe("DATOS_REALES_PERMITIDOS", () => {
  it("por defecto es falso", () => {
    expect(loadConfig(entorno()).datosRealesPermitidos).toBe(false);
    expect(loadConfig(entorno({ DATOS_REALES_PERMITIDOS: "0" })).datosRealesPermitidos).toBe(false);
  });

  it("con «1» es verdadero", () => {
    expect(loadConfig(entorno({ DATOS_REALES_PERMITIDOS: "1" })).datosRealesPermitidos).toBe(true);
  });

  it.each(["si", "true", "2", ""])(
    "rechaza %j nombrando la variable y sin repetir el valor",
    (valor) => {
      const texto = mensaje(entorno({ DATOS_REALES_PERMITIDOS: valor }));
      expect(texto).toContain("DATOS_REALES_PERMITIDOS: debe ser 0 o 1");
    },
  );
});
