import { exportJWK, generateKeyPair, type JWK } from "jose";
import { NINGUN_PERMISO } from "../permisos.js";

/** Instante fijo de las pruebas; los pases se firman respecto a él. */
export const AHORA = new Date("2026-12-24T10:00:00.000Z");
export const SEG = AHORA.getTime() / 1000;

const b64 = (datos: Uint8Array | string) => Buffer.from(datos).toString("base64url");
const codificar = (objeto: unknown) => b64(JSON.stringify(objeto));

export type Claves = {
  kid: string;
  privateKey: CryptoKey;
  publica: JWK;
  jwks: { keys: JWK[] };
};

/** Par EC P-256 generado en cada prueba; no hay ficheros de claves en el repositorio. */
export async function crearClaves(kid = "clave-1"): Promise<Claves> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publica: JWK = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  return { kid, privateKey, publica, jwks: { keys: [publica] } };
}

/** Firma a mano para poder fabricar cabeceras y cuerpos que `jose` no dejaría construir. */
export async function firmar(
  claves: Claves,
  claims: Record<string, unknown>,
  cabecera: Record<string, unknown> = {},
): Promise<string> {
  const datos = `${codificar({ alg: "ES256", typ: "JWT", kid: claves.kid, ...cabecera })}.${codificar(claims)}`;
  const firma = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    claves.privateKey,
    new TextEncoder().encode(datos),
  );
  return `${datos}.${b64(new Uint8Array(firma))}`;
}

/** Ataque de confusión de algoritmo: HS256 con los bytes de la clave pública como secreto. */
export async function firmarHs256ConClavePublica(
  claves: Claves,
  claims: Record<string, unknown>,
): Promise<string> {
  const secreto = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(JSON.stringify(claves.publica)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const datos = `${codificar({ alg: "HS256", typ: "JWT", kid: claves.kid })}.${codificar(claims)}`;
  const firma = await crypto.subtle.sign("HMAC", secreto, new TextEncoder().encode(datos));
  return `${datos}.${b64(new Uint8Array(firma))}`;
}

export const firmarSinAlgoritmo = (claims: Record<string, unknown>, kid = "clave-1") =>
  `${codificar({ alg: "none", typ: "JWT", kid })}.${codificar(claims)}.`;

/** Cambia el cuerpo conservando la firma original (pase manipulado). */
export function manipular(token: string, cambios: Record<string, unknown>): string {
  const [cabecera, cuerpo, firma] = token.split(".") as [string, string, string];
  const claims = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
  return `${cabecera}.${codificar({ ...claims, ...cambios })}.${firma}`;
}

export const PERMISOS_TECNICO = { ...NINGUN_PERMISO, EsUsuarioTecnico: true };

/** Pase de una aplicación de negocio, válido en `AHORA` (vida de 60 s). */
export const claimsNegocio = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 1,
  iss: "lanzadera",
  aud: "expedientes",
  iat: SEG,
  exp: SEG + 60,
  jti: "jti-1",
  sub: "42",
  correo: "persona@example.invalid",
  usuario_red: null,
  nombre: "Persona de prueba",
  admin_general: false,
  permisos: PERMISOS_TECNICO,
  ...extra,
});

/** Pase de servicios-comunes, válido en `AHORA`. */
export const claimsComunes = (extra: Record<string, unknown> = {}): Record<string, unknown> => {
  const { permisos: _permisos, ...resto } = claimsNegocio({ aud: "servicios-comunes" });
  return {
    ...resto,
    permisos_por_aplicacion: [
      { idAplicacion: 1, clave: "expedientes", permisos: ["EsUsuarioTecnico"] },
      { idAplicacion: 2, clave: "gestion-calidad", permisos: [] },
    ],
    ...extra,
  };
};

export const SUPLANTACION_VER = {
  actor_id_lanzadera: "7",
  actor_nombre: "Admin de prueba",
  modo: "ver",
};

/** Lo que lleva el pase de un token: su identificador, su nombre y los ámbitos de esa aplicación. */
export const TOKEN_DE_PRUEBA = {
  id: 12,
  nombre: "Asistente de prueba",
  ambitos: ["tablero.tareas:leer", "tablero.vinculos:cambiar"],
};

/** Pase de un token (`v: 2`) para una aplicación de negocio, válido en `AHORA`. */
export const claimsToken = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
  claimsNegocio({ v: 2, token: TOKEN_DE_PRUEBA, ...extra });
