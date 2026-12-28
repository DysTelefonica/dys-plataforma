import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

/** Tres aplicaciones inventadas, con permisos de tramitador distintos. */
export const APLICACIONES = [
  {
    clave: "alfa",
    nombre: "Aplicación Alfa",
    permisoTramitador: "EsUsuarioTecnico",
    repositorio: "org-ejemplo/repo-alfa",
    healthz: "http://alfa.invalid/api/healthz",
  },
  {
    clave: "beta",
    nombre: "Aplicación Beta",
    permisoTramitador: "EsUsuarioCalidad",
    repositorio: "org-ejemplo/repo-beta",
  },
  {
    clave: "gamma",
    nombre: "Aplicación Gamma",
    permisoTramitador: "EsUsuarioEconomia",
    repositorio: "org-ejemplo/repo-gamma",
  },
];

export type Entorno = Record<string, string | undefined>;

/** Entorno válido de desarrollo; cada prueba cambia lo que le interesa. */
export function entorno(extra: Entorno = {}): Entorno {
  return {
    DATABASE_URL: `postgres://usuario:${randomBytes(8).toString("hex")}@localhost:5432/prueba`,
    NODE_ENV: "test",
    APP_COMMIT: "test",
    ALMACEN_DIR: tmpdir(),
    APLICACIONES: JSON.stringify(APLICACIONES),
    ...extra,
  };
}

export type Claves = { privateKey: CryptoKey; jwks: { keys: JWK[] } };

/** Par EC P-256 generado en cada prueba; no hay claves en el repositorio. */
export async function crearClaves(kid = "clave-1"): Promise<Claves> {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publica: JWK = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  return { privateKey, jwks: { keys: [publica] } };
}

export type OpcionesPase = {
  aud?: string;
  adminGeneral?: boolean;
  permisos?: { clave: string; permisos: string[] }[];
  suplantacion?: { actor_id_lanzadera: string; actor_nombre: string; modo: "ver" | "actuar" };
  kid?: string;
  nombre?: string;
  sub?: string;
  /** Con él, el pase es el de un token personal (`v: 2`) con su marca. */
  token?: { id: number; nombre: string; ambitos: string[] };
  /** Campos que esta aplicación no conoce. */
  extra?: Record<string, unknown>;
};

/** Pase de servicios-comunes (v1, o v2 si lleva `token`), firmado con la clave dada y válido en este momento. */
export async function firmarPase(claves: Claves, opciones: OpcionesPase = {}): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  const permisos = opciones.permisos ?? [
    { clave: "alfa", permisos: ["EsUsuarioTecnico"] },
    { clave: "beta", permisos: ["EsUsuarioCalidad", "EsUsuarioSinAcceso"] },
  ];
  return new SignJWT({
    v: opciones.token ? 2 : 1,
    iss: "lanzadera",
    aud: opciones.aud ?? "servicios-comunes",
    iat: ahora,
    exp: ahora + 60,
    jti: randomBytes(8).toString("hex"),
    sub: opciones.sub ?? "42",
    correo: "persona@example.invalid",
    usuario_red: null,
    nombre: opciones.nombre ?? "Persona Prueba01",
    admin_general: opciones.adminGeneral ?? false,
    permisos_por_aplicacion: permisos.map((p, i) => ({ idAplicacion: i + 1, ...p })),
    ...(opciones.suplantacion && { suplantacion: opciones.suplantacion }),
    ...(opciones.token && { token: opciones.token }),
    ...opciones.extra,
  })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: opciones.kid ?? "clave-1" })
    .sign(claves.privateKey);
}

export const CABECERA_PASE = "x-lanzadera-pase";
