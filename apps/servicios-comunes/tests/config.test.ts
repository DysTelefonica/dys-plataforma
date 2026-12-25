import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import { APLICACIONES, crearClaves, entorno } from "./ayudas.js";

const mensaje = (env: Record<string, string | undefined>) => {
  try {
    loadConfig(env);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("loadConfig no ha fallado");
};

describe("configuración", () => {
  it("lee los valores y aplica los de por defecto", () => {
    const config = loadConfig(entorno({ ALMACEN_DIR: undefined }));
    expect(config.port).toBe(8000);
    expect(config.nodeEnv).toBe("test");
    expect(config.commit).toBe("test");
    expect(config.suplantacionPermitida).toBe(false);
    expect(config.jwks).toBeUndefined();
    expect(config.almacenDir).toBeUndefined();
    expect(config.aplicaciones).toEqual(APLICACIONES);
  });

  it("lee el JWKS como JSON y SUPLANTACION_PERMITIDA=1", async () => {
    const { jwks } = await crearClaves();
    const config = loadConfig(
      entorno({
        LANZADERA_JWKS: JSON.stringify(jwks),
        SUPLANTACION_PERMITIDA: "1",
        NODE_ENV: "production",
        PORT: "9000",
        ALMACEN_DIR: "/datos",
      }),
    );
    expect(config.jwks).toEqual(jwks);
    expect(config.suplantacionPermitida).toBe(true);
    expect(config.port).toBe(9000);
    expect(config.almacenDir).toBe("/datos");
  });

  it("fuera de development y test exige LANZADERA_JWKS", () => {
    expect(mensaje(entorno({ NODE_ENV: "production" }))).toContain("LANZADERA_JWKS");
    expect(mensaje(entorno({ NODE_ENV: undefined }))).toContain("LANZADERA_JWKS");
    expect(() => loadConfig(entorno({ NODE_ENV: "development" }))).not.toThrow();
  });

  it("ALMACEN_DIR es obligatoria fuera de test y opcional en test", () => {
    expect(mensaje(entorno({ NODE_ENV: "development", ALMACEN_DIR: undefined }))).toContain(
      "ALMACEN_DIR",
    );
    expect(() => loadConfig(entorno({ NODE_ENV: "test", ALMACEN_DIR: undefined }))).not.toThrow();
  });

  it.each([
    ["falta", undefined],
    ["está vacía", "[]"],
    ["no es JSON", "esto no es json"],
    ["no es una lista", '{"clave":"alfa"}'],
  ])("APLICACIONES %s: el arranque falla", (_caso, valor) => {
    expect(mensaje(entorno({ APLICACIONES: valor }))).toContain("APLICACIONES");
  });

  const entrada = (extra: Record<string, unknown>) =>
    JSON.stringify([
      {
        clave: "alfa",
        nombre: "Alfa",
        permisoTramitador: "EsUsuarioTecnico",
        repositorio: "org-ejemplo/repo-alfa",
        ...extra,
      },
    ]);

  it.each([
    ["clave con mayúsculas", entrada({ clave: "Alfa" })],
    ["clave de una letra", entrada({ clave: "a" })],
    ["clave que empieza por cifra", entrada({ clave: "1alfa" })],
    ["clave repetida", JSON.stringify([...JSON.parse(entrada({})), ...JSON.parse(entrada({}))])],
    ["sin permisoTramitador", entrada({ permisoTramitador: undefined })],
    ["permisoTramitador desconocido", entrada({ permisoTramitador: "EsInventado" })],
    ["permisoTramitador con la lista vacía", entrada({ permisoTramitador: [] })],
    [
      "un permiso desconocido en la lista",
      entrada({ permisoTramitador: ["EsUsuarioTecnico", "EsInventado"] }),
    ],
    ["sin nombre", entrada({ nombre: "" })],
    ["sin repositorio", entrada({ repositorio: undefined })],
    ["repositorio sin propietario", entrada({ repositorio: "repo-alfa" })],
    ["repositorio con espacios", entrada({ repositorio: "org ejemplo/repo-alfa" })],
    ["repositorio con más tramos", entrada({ repositorio: "org/repo/otro" })],
    ["healthz que no es http(s)", entrada({ healthz: "ftp://alfa.invalid/healthz" })],
    ["healthz que no es una URL", entrada({ healthz: "no-es-url" })],
    ["campo desconocido", entrada({ otro: 1 })],
  ])("APLICACIONES con %s: el arranque falla", (_caso, valor) => {
    expect(mensaje(entorno({ APLICACIONES: valor }))).toContain("APLICACIONES");
  });

  it.each([
    ["uno solo", "EsUsuarioTecnico"],
    ["una lista", ["EsUsuarioCalidad", "EsUsuarioAdministrador"]],
  ])("permisoTramitador admite %s", (_caso, permisoTramitador) => {
    const config = loadConfig(entorno({ APLICACIONES: entrada({ permisoTramitador }) }));
    expect(config.aplicaciones[0]?.permisoTramitador).toEqual(permisoTramitador);
  });

  it("acepta healthz http y https", () => {
    const valor = JSON.stringify([
      {
        clave: "alfa",
        nombre: "Alfa",
        permisoTramitador: "EsUsuarioTecnico",
        repositorio: "org-ejemplo/repo-alfa",
        healthz: "https://alfa.invalid/api/healthz",
      },
      {
        clave: "beta",
        nombre: "Beta",
        permisoTramitador: "EsUsuarioCalidad",
        repositorio: "org-ejemplo/repo-beta",
        healthz: "http://beta.invalid/api/healthz",
      },
    ]);
    expect(loadConfig(entorno({ APLICACIONES: valor })).aplicaciones).toHaveLength(2);
  });

  it("los errores de configuración no imprimen los valores", () => {
    const secreto = randomBytes(12).toString("hex");
    const marcas = [
      secreto,
      `jwks-${secreto}`,
      `apps-${secreto}`,
      `dir-${secreto}`,
      `puerto-${secreto}`,
    ];
    const texto = mensaje({
      DATABASE_URL: `postgres://usuario:${secreto}@localhost/x`,
      NODE_ENV: "production",
      PORT: `puerto-${secreto}`,
      LANZADERA_JWKS: `{ jwks-${secreto}`,
      SUPLANTACION_PERMITIDA: `si-${secreto}`,
      APLICACIONES: `[{"clave":"apps-${secreto}","permisoTramitador":"apps-${secreto}","otro":"dir-${secreto}"}`,
    });
    expect(texto).toContain("APLICACIONES");
    expect(texto).toContain("LANZADERA_JWKS");
    expect(texto).toContain("PORT");
    for (const marca of marcas) expect(texto).not.toContain(marca);
    const objetos = mensaje(
      entorno({
        APLICACIONES: JSON.stringify([
          {
            clave: `Apps-${secreto}`,
            nombre: "x",
            permisoTramitador: `dir-${secreto}`,
            otro: secreto,
          },
        ]),
      }),
    );
    expect(objetos).not.toContain(secreto);
  });
});
