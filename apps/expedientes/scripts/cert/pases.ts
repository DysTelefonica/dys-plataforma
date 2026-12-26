import { generateKeyPairSync, sign } from "node:crypto";
import type { ConfigLanzadera } from "../../src/server/identidad/lanzadera/index.js";

const b64 = (dato: unknown) => Buffer.from(JSON.stringify(dato)).toString("base64url");

const SIN_PERMISOS = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: false,
  EsUsuarioSinAcceso: false,
  EsUsuarioCalidadAvisos: false,
};
export type Permiso = keyof typeof SIN_PERMISOS;
export const permisos = (...activos: Permiso[]) => ({
  ...SIN_PERMISOS,
  ...Object.fromEntries(activos.map((p) => [p, true])),
});

export type Lanzadera = {
  jwks: ConfigLanzadera["jwks"];
  /**
   * Cabeceras de una petición de la propia web con un pase válido de una persona técnica, salvo lo que se cambie.
   * Dura 60 s: uno por petición.
   */
  pase: (
    cambios?: Record<string, unknown>,
    cabecera?: Record<string, unknown>,
  ) => {
    "x-lanzadera-pase": string;
    "sec-fetch-site": string;
  };
};

/** Una Lanzadera de mentira: su clave se crea en cada ejecución y no se guarda. */
export function crearLanzadera(kid = "clave-de-prueba"): Lanzadera {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid }] };
  const pase = (cambios: Record<string, unknown> = {}, cabecera: Record<string, unknown> = {}) => {
    const iat = Math.floor(Date.now() / 1000);
    const claims = {
      v: 1,
      iss: "lanzadera",
      aud: "expedientes",
      iat,
      exp: iat + 60,
      jti: "pase-de-prueba",
      sub: "501",
      correo: "persona501@ejemplo.invalid",
      usuario_red: "red501",
      nombre: "Persona 501",
      admin_general: false,
      permisos: permisos("EsUsuarioTecnico"),
      ...cambios,
    };
    const datos = `${b64({ alg: "ES256", typ: "JWT", kid, ...cabecera })}.${b64(claims)}`;
    const firma = sign("sha256", Buffer.from(datos), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return {
      "x-lanzadera-pase": `${datos}.${firma.toString("base64url")}`,
      "sec-fetch-site": "same-origin",
    };
  };
  return { jwks: jwks as unknown as ConfigLanzadera["jwks"], pase };
}
