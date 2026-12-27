import { randomBytes } from "node:crypto";
import { NINGUN_PERMISO, type PermisosAplicacion } from "@dys/identidad";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

export const CABECERA_PASE = "x-lanzadera-pase";

export type Claves = { privateKey: CryptoKey; jwks: { keys: JWK[] } };

/** Par EC P-256 generado en cada prueba; no hay claves en el repositorio. */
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

/** Pase v1 para No Conformidades, válido en este momento; `cambios` sustituye o añade campos. */
export function firmarPase(
  claves: Claves,
  permisos: Partial<PermisosAplicacion> = { EsUsuarioTecnico: true },
  cambios: Record<string, unknown> = {},
): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  return new SignJWT({
    v: 1,
    iss: "lanzadera",
    aud: "nc",
    iat: ahora,
    exp: ahora + 60,
    jti: randomBytes(8).toString("hex"),
    sub: "42",
    correo: "persona@example.invalid",
    usuario_red: null,
    nombre: "Persona Prueba01",
    admin_general: false,
    permisos: { ...NINGUN_PERMISO, ...permisos },
    ...cambios,
  })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "clave-1" })
    .sign(claves.privateKey);
}

/** Un `multipart/form-data` como el que manda un navegador. */
export async function formulario(campos: Record<string, string | File>) {
  const datos = new FormData();
  for (const [campo, valor] of Object.entries(campos)) datos.append(campo, valor);
  const cuerpo = new Response(datos);
  return {
    headers: { "content-type": cuerpo.headers.get("content-type") ?? "" },
    payload: Buffer.from(await cuerpo.arrayBuffer()),
  };
}
