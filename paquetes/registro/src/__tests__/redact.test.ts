import { describe, expect, it } from "vitest";
import { isSensitiveKey, REDACTED, redactValue, sanitizeString } from "../redact.js";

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

  it.each([
    "contrasena",
    "contraseña",
    "Contraseña",
    "CONTRASEÑA",
    "contraseña_actual",
    "contrasenaActual",
    "contraseñaActual",
    "contrasena-actual",
    "nueva_contraseña",
    "nuevaContraseña",
    "nueva-contrasena",
    "nueva_contrasena",
    "clave",
    "Clave",
    "clave_privada",
    "clavePrivada",
    "clave-privada",
    "pase",
    "Pase",
  ])("oculta %s", (clave) => {
    expect(isSensitiveKey(clave)).toBe(true);
    expect(redactValue({ [clave]: "valor" })).toEqual({ [clave]: REDACTED });
  });

  it.each([
    "clave_ajena",
    "claveAjena",
    "clave_aplicacion",
    "claves",
    "pases_dia",
    "pasesDia",
    "pase_id",
    "compase",
    "esclave",
    "ano",
    "cañada",
  ])("no oculta el campo de negocio %s", (clave) => {
    expect(isSensitiveKey(clave)).toBe(false);
  });
});

describe("JWT en un texto", () => {
  const cabecera = "eyJhbGciOiJIUzI1NiJ9";
  const carga = "eyJzdWIiOiJ1c3VhcmlvIn0";
  const jwt = (firma: string) => `${cabecera}.${carga}.${firma}`;

  it.each([
    ["termina en guion", "abcdefgh12345-"],
    ["termina en guion bajo", "abcdefgh12345_"],
    ["termina en letra", "abcdefgh12345x"],
    ["lleva guiones al final", "abcdefgh1234--"],
  ])("lo oculta si la firma %s", (_caso, firma) => {
    const token = jwt(firma);
    for (const texto of [
      token,
      `a ${token}`,
      `"${token}"`,
      `'${token}'`,
      `${token},`,
      `${token}"`,
      `${token}'`,
      `${token}.`,
      `{"t":"${token}","x":1}`,
      `t=${token} fin`,
    ]) {
      expect(sanitizeString(texto)).not.toContain(carga);
      expect(sanitizeString(texto)).toContain(REDACTED);
    }
  });

  it("deja el resto del texto", () => {
    expect(sanitizeString(`antes "${jwt("abcdefgh12345-")}", después`)).toBe(
      `antes "${REDACTED}", después`,
    );
  });
});
