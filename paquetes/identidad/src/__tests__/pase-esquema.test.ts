import { describe, expect, it } from "vitest";
import {
  AUD_SERVICIOS_COMUNES,
  CABECERA_PASE,
  nombresClaimsDesconocidos,
  paseV1Schema,
} from "../pase-esquema.js";
import { claimsComunes, claimsNegocio, SUPLANTACION_VER } from "./pase-ayudas.js";

const valido = (claims: unknown) => paseV1Schema.safeParse(claims).success;
const sin = (claims: Record<string, unknown>, clave: string) => {
  const { [clave]: _, ...resto } = claims;
  return resto;
};

describe("constantes", () => {
  it("cabecera y aud de servicios-comunes", () => {
    expect(CABECERA_PASE).toBe("x-lanzadera-pase");
    expect(AUD_SERVICIOS_COMUNES).toBe("servicios-comunes");
  });
});

describe("paseV1Schema", () => {
  it("acepta un pase de negocio y uno de servicios-comunes", () => {
    expect(valido(claimsNegocio())).toBe(true);
    expect(valido(claimsComunes())).toBe(true);
  });

  it.each([
    "v",
    "iss",
    "aud",
    "iat",
    "exp",
    "jti",
    "sub",
    "correo",
    "usuario_red",
    "nombre",
    "admin_general",
  ])("falta el claim obligatorio %s", (clave) => {
    expect(valido(sin(claimsNegocio(), clave))).toBe(false);
  });

  it("falta permisos en negocio, o permisos_por_aplicacion en servicios-comunes", () => {
    expect(valido(sin(claimsNegocio(), "permisos"))).toBe(false);
    expect(valido(sin(claimsComunes(), "permisos_por_aplicacion"))).toBe(false);
  });

  it("cada aud lleva solo su forma de permisos", () => {
    expect(valido(claimsNegocio({ permisos_por_aplicacion: [] }))).toBe(false);
    expect(valido(claimsComunes({ permisos: claimsNegocio().permisos }))).toBe(false);
  });

  it("v distinta de 1 e iss distinto de lanzadera", () => {
    expect(valido(claimsNegocio({ v: 2 }))).toBe(false);
    expect(valido(claimsNegocio({ v: "1" }))).toBe(false);
    expect(valido(claimsNegocio({ iss: "otra" }))).toBe(false);
  });

  it("aud es texto: una lista se rechaza", () => {
    expect(valido(claimsNegocio({ aud: ["expedientes"] }))).toBe(false);
  });

  it("jti de hasta 128 caracteres", () => {
    expect(valido(claimsNegocio({ jti: "a".repeat(128) }))).toBe(true);
    expect(valido(claimsNegocio({ jti: "a".repeat(129) }))).toBe(false);
    expect(valido(claimsNegocio({ jti: "" }))).toBe(false);
    expect(valido(claimsNegocio({ jti: 5 }))).toBe(false);
  });

  it("exp - iat de 60 s vale; de 61 s no", () => {
    expect(valido(claimsNegocio({ iat: 1000, exp: 1060 }))).toBe(true);
    expect(valido(claimsNegocio({ iat: 1000, exp: 1061 }))).toBe(false);
  });

  it.each(["abc", "0", "01", "-1", "1.5", "12345678901", "", 42, null])(
    "sub %j no es un identificador válido",
    (sub) => {
      expect(valido(claimsNegocio({ sub }))).toBe(false);
    },
  );

  it.each(["1", "42", "9999999999"])("sub %s es válido", (sub) => {
    expect(valido(claimsNegocio({ sub }))).toBe(true);
  });

  it("correo y nombre: de 1 a 254 y de 1 a 200", () => {
    expect(valido(claimsNegocio({ correo: "" }))).toBe(false);
    expect(valido(claimsNegocio({ correo: "a".repeat(254) }))).toBe(true);
    expect(valido(claimsNegocio({ correo: "a".repeat(255) }))).toBe(false);
    expect(valido(claimsNegocio({ nombre: "" }))).toBe(false);
    expect(valido(claimsNegocio({ nombre: "a".repeat(200) }))).toBe(true);
    expect(valido(claimsNegocio({ nombre: "a".repeat(201) }))).toBe(false);
  });

  it("usuario_red es texto o null; admin_general es booleano", () => {
    expect(valido(claimsNegocio({ usuario_red: "u123" }))).toBe(true);
    expect(valido(claimsNegocio({ usuario_red: 5 }))).toBe(false);
    expect(valido(claimsNegocio({ admin_general: "true" }))).toBe(false);
  });

  it("permisos de negocio: los siete, todos presentes y booleanos", () => {
    const { EsUsuarioCalidad: _, ...seis } = claimsNegocio().permisos as Record<string, boolean>;
    expect(valido(claimsNegocio({ permisos: seis }))).toBe(false);
    expect(valido(claimsNegocio({ permisos: { ...seis, EsUsuarioCalidad: "no" } }))).toBe(false);
    expect(
      valido(claimsNegocio({ permisos: { ...seis, EsUsuarioCalidad: false, Otro: true } })),
    ).toBe(false);
  });

  describe("permisos_por_aplicacion", () => {
    const entrada = (extra: Record<string, unknown> = {}) => ({
      idAplicacion: 1,
      clave: "expedientes",
      permisos: ["EsUsuarioTecnico"],
      ...extra,
    });
    const con = (...entradas: unknown[]) => claimsComunes({ permisos_por_aplicacion: entradas });

    it("acepta una lista vacía y permisos vacíos", () => {
      expect(valido(con())).toBe(true);
      expect(valido(con(entrada({ permisos: [] })))).toBe(true);
    });

    it("nombre de permiso fuera del enum", () => {
      expect(valido(con(entrada({ permisos: ["EsUsuarioRoot"] })))).toBe(false);
    });

    it("nombre de permiso repetido", () => {
      expect(valido(con(entrada({ permisos: ["EsUsuarioTecnico", "EsUsuarioTecnico"] })))).toBe(
        false,
      );
    });

    it("idAplicacion repetido", () => {
      expect(valido(con(entrada(), entrada({ clave: "otra-app" })))).toBe(false);
    });

    it("clave repetida", () => {
      expect(valido(con(entrada(), entrada({ idAplicacion: 2 })))).toBe(false);
    });

    it.each([0, -1, 1.5, "1"])("idAplicacion %j no es un entero positivo", (idAplicacion) => {
      expect(valido(con(entrada({ idAplicacion })))).toBe(false);
    });

    it.each(["", "a", "A1", "1abc", "con_guion", "x".repeat(41)])(
      "clave %j no cumple el patrón",
      (clave) => {
        expect(valido(con(entrada({ clave })))).toBe(false);
      },
    );

    it("clave de 2 y de 40 caracteres válidas", () => {
      expect(valido(con(entrada({ clave: "ab" })))).toBe(true);
      expect(valido(con(entrada({ clave: `a${"b".repeat(39)}` })))).toBe(true);
    });

    it("no admite campos extra en la entrada", () => {
      expect(valido(con(entrada({ nombre: "Expedientes" })))).toBe(false);
    });
  });

  describe("suplantacion", () => {
    it("opcional y válida", () => {
      expect(valido(claimsNegocio({ suplantacion: SUPLANTACION_VER }))).toBe(true);
      expect(valido(claimsNegocio({ suplantacion: { ...SUPLANTACION_VER, modo: "actuar" } }))).toBe(
        true,
      );
    });

    it("modo desconocido, actor con formato incorrecto o campo que falta", () => {
      expect(valido(claimsNegocio({ suplantacion: { ...SUPLANTACION_VER, modo: "editar" } }))).toBe(
        false,
      );
      expect(
        valido(claimsNegocio({ suplantacion: { ...SUPLANTACION_VER, actor_id_lanzadera: "x" } })),
      ).toBe(false);
      const { actor_nombre: _, ...incompleta } = SUPLANTACION_VER;
      expect(valido(claimsNegocio({ suplantacion: incompleta }))).toBe(false);
    });
  });

  it("un claim desconocido no invalida el pase y se lista solo por nombre", () => {
    const claims = claimsNegocio({ extra_nuevo: "valor-secreto", otro: 1 });
    expect(valido(claims)).toBe(true);
    expect(nombresClaimsDesconocidos(claims)).toEqual(["extra_nuevo", "otro"]);
    expect(nombresClaimsDesconocidos(claimsNegocio())).toEqual([]);
    expect(nombresClaimsDesconocidos(claimsComunes({ suplantacion: SUPLANTACION_VER }))).toEqual(
      [],
    );
  });
});
