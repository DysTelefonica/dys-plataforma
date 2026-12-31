import { randomBytes } from "node:crypto";
import { NINGUN_PERMISO, type PermisosAplicacion } from "@dys/identidad";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

export const CABECERA_PASE = "x-lanzadera-pase";

export type Claves = { privateKey: CryptoKey; jwks: { keys: JWK[] } };

/** Ephemeral EC P-256 keypair generated per test; no keys are stored in the repository. */
export async function crearClaves(): Promise<Claves> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publica: JWK = {
    ...(await exportJWK(publicKey)),
    kid: "clave-1",
    alg: "ES256",
    use: "sig",
  };
  return { privateKey, jwks: { keys: [publica] } };
}

/**
 * Valid v1 Lanzadera pass for APGEDYS (`agedys-tec` = IDAplicacion 3, `agedys-eco` = IDAplicacion 2,
 * or unified `apgedys`); `cambios` overrides or adds claims.
 */
export function firmarPase(
  claves: Claves,
  permisos: Partial<PermisosAplicacion> = { EsUsuarioTecnico: true },
  cambios: Record<string, unknown> = {},
): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  return new SignJWT({
    v: 1,
    iss: "lanzadera",
    aud: "apgedys",
    iat: ahora,
    exp: ahora + 60,
    jti: randomBytes(8).toString("hex"),
    sub: "42",
    correo: "prueba01@example.invalid",
    usuario_red: null,
    nombre: "Persona Prueba01",
    admin_general: false,
    permisos: { ...NINGUN_PERMISO, ...permisos },
    ...cambios,
  })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "clave-1" })
    .sign(claves.privateKey);
}
