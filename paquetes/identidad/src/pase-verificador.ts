import { createPublicKey } from "node:crypto";
import {
  createLocalJWKSet,
  decodeProtectedHeader,
  errors,
  type JSONWebKeySet,
  type JWK,
  jwtVerify,
} from "jose";
import {
  nombresClaimsDesconocidos,
  type PaseV2,
  paseV1Schema,
  paseV2Schema,
} from "./pase-esquema.js";
import { NINGUN_PERMISO, type PermisosAplicacion } from "./permisos.js";

/** Lo único que se anota de un pase: un código de motivo y nombres de claims, nunca valores. */
export type NotaPase = { motivo: string; claimsDesconocidos?: readonly string[] };

/** La marca de un pase de token: cuál es, cómo se llama y los ámbitos que valen para esta aplicación. Nunca vacía. */
export type TokenDePase = { id: number; nombre: string; ambitos: readonly string[] };

export type PaseVerificado = {
  jti: string;
  iat: number;
  exp: number;
  aud: string;
  /** Entero positivo. */
  sub: number;
  correo: string;
  usuario_red: string | null;
  nombre: string;
  admin_general: boolean;
  /** Aplicaciones de negocio: los siete booleanos. */
  permisos?: PermisosAplicacion;
  /** servicios-comunes: por clave de aplicación, ya convertidos en los siete booleanos. */
  permisos_por_aplicacion?: ReadonlyMap<string, PermisosAplicacion>;
  suplantacion?: { actor_id_lanzadera: number; actor_nombre: string; modo: "ver" | "actuar" };
  /** Solo en el pase de un token (`v: 2`), y solo si la aplicación lo ha pedido con `admiteTokens`. */
  token?: TokenDePase;
};

export type ResultadoPase = { ok: true; pase: PaseVerificado } | { ok: false; motivo: string };

export type VerificadorPase = { verificar(token: string): Promise<ResultadoPase> };

const TOLERANCIA = 5;
const FORMA_COMPACTA = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;
const CABECERAS_PROHIBIDAS = ["jku", "x5u", "x5c", "jwk", "crit"];
const MAX_NOMBRES_ANOTADOS = 20;
const MAX_LARGO_NOMBRE = 64;

/** El nombre de un claim desconocido lo elige quien firma: se acota y se limpia antes de ir al log. */
const nombresParaLog = (nombres: readonly string[]): string[] =>
  nombres
    .slice(0, MAX_NOMBRES_ANOTADOS)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: justo se eliminan los caracteres de control
    .map((n) => n.slice(0, MAX_LARGO_NOMBRE).replace(/[\u0000-\u001f\u007f]/g, "?"));

/** Solo claves EC P-256 públicas con `kid` único. Los mensajes no incluyen material de clave. */
function validarJwks(jwks: unknown): JSONWebKeySet {
  const claves = (jwks as { keys?: unknown } | null | undefined)?.keys;
  if (!Array.isArray(claves) || claves.length === 0) {
    throw new Error("El JWKS del pase está vacío o no es válido.");
  }
  const kids = new Set<string>();
  claves.forEach((clave: unknown, i) => {
    const k = clave as Record<string, unknown> | null;
    if (typeof k !== "object" || k === null) {
      throw new Error(`Clave ${i} del JWKS del pase: no es un objeto.`);
    }
    if (k.kty !== "EC" || k.crv !== "P-256") {
      throw new Error(`Clave ${i} del JWKS del pase: solo se admite EC P-256.`);
    }
    if ("d" in k) throw new Error(`Clave ${i} del JWKS del pase: es privada.`);
    if (typeof k.kid !== "string" || k.kid === "") {
      throw new Error(`Clave ${i} del JWKS del pase: falta el kid.`);
    }
    if (kids.has(k.kid)) throw new Error(`Clave ${i} del JWKS del pase: kid repetido.`);
    kids.add(k.kid);
    if (k.alg !== undefined && k.alg !== "ES256") {
      throw new Error(`Clave ${i} del JWKS del pase: alg no permitido.`);
    }
    if (k.use !== undefined && k.use !== "sig") {
      throw new Error(`Clave ${i} del JWKS del pase: use no permitido.`);
    }
    if (k.key_ops !== undefined && !(Array.isArray(k.key_ops) && k.key_ops.includes("verify"))) {
      throw new Error(`Clave ${i} del JWKS del pase: key_ops no permite verify.`);
    }
    try {
      createPublicKey({ key: k as JsonWebKey, format: "jwk" });
    } catch {
      throw new Error(`Clave ${i} del JWKS del pase: no es una clave pública EC P-256 válida.`);
    }
  });
  return { keys: structuredClone(claves) as JWK[] };
}

function motivoDeJose(error: unknown): string {
  if (error instanceof errors.JWTExpired) return "caducado";
  if (error instanceof errors.JWTClaimValidationFailed) return `claim_invalido:${error.claim}`;
  if (error instanceof errors.JWSSignatureVerificationFailed) return "firma_invalida";
  if (error instanceof errors.JWKSNoMatchingKey) return "kid_desconocido";
  if (error instanceof errors.JOSEAlgNotAllowed) return "alg_no_permitido";
  return "pase_invalido";
}

const aPermisos = (activos: readonly string[]): PermisosAplicacion => {
  const permisos: Record<string, boolean> = { ...NINGUN_PERMISO };
  for (const nombre of activos) permisos[nombre] = true;
  return permisos as PermisosAplicacion;
};

/**
 * Verifica el pase de la cabecera. Lanza al crearse si el JWKS no es válido. `alAnotar` recibe
 * solo códigos de motivo y nombres de claims desconocidos: nunca el pase ni el valor de un claim.
 *
 * `admiteTokens`: solo una aplicación que lo ponga a `true` entiende el pase de un token (`v: 2`, con `token` en
 * el pase verificado); sin él, igual que antes, ese pase es una versión desconocida. Optar es decir que la aplicación
 * comprueba los ámbitos en cada operación y que rechaza lo que un token no puede hacer.
 */
export function crearVerificadorPase({
  jwks,
  aud,
  ahora = () => new Date(),
  alAnotar,
  admiteTokens = false,
}: {
  jwks: JSONWebKeySet;
  aud: string;
  ahora?: () => Date;
  alAnotar?: (nota: NotaPase) => void;
  admiteTokens?: boolean;
}): VerificadorPase {
  if (typeof aud !== "string" || aud === "")
    throw new Error("Falta la aud del verificador del pase.");
  const conjunto = validarJwks(jwks);
  const kids = new Set(conjunto.keys.map((k) => k.kid));
  const claves = createLocalJWKSet(conjunto);

  const fallo = (motivo: string): ResultadoPase => {
    alAnotar?.({ motivo });
    return { ok: false, motivo };
  };

  return {
    async verificar(token) {
      if (typeof token !== "string" || !FORMA_COMPACTA.test(token)) return fallo("pase_malformado");

      let cabecera: ReturnType<typeof decodeProtectedHeader>;
      try {
        cabecera = decodeProtectedHeader(token);
      } catch {
        return fallo("pase_malformado");
      }
      if (CABECERAS_PROHIBIDAS.some((nombre) => nombre in cabecera))
        return fallo("cabecera_prohibida");
      if (cabecera.alg !== "ES256") return fallo("alg_no_permitido");
      if (cabecera.typ !== "JWT") return fallo("typ_invalido");
      if (typeof cabecera.kid !== "string" || !kids.has(cabecera.kid))
        return fallo("kid_desconocido");

      const momento = ahora();
      let claims: object;
      try {
        ({ payload: claims } = await jwtVerify(token, claves, {
          algorithms: ["ES256"],
          typ: "JWT",
          issuer: "lanzadera",
          audience: aud,
          clockTolerance: TOLERANCIA,
          currentDate: momento,
        }));
      } catch (error) {
        return fallo(motivoDeJose(error));
      }

      const version = (claims as { v?: unknown }).v;
      if (version !== 1 && !(version === 2 && admiteTokens)) return fallo("version_desconocida");
      const analisis =
        version === 2 ? paseV2Schema.safeParse(claims) : paseV1Schema.safeParse(claims);
      if (!analisis.success) {
        return fallo(`claim_invalido:${String(analisis.error.issues[0]?.path[0] ?? "")}`);
      }
      const p = analisis.data;
      // jose no comprueba que `iat` no sea futuro: aquí se admite el mismo margen que en `exp`. En el
      // límite exacto difieren: `iat` a +5 s se acepta y `exp` a -5 s se rechaza (regla de jose).
      if (p.iat - momento.getTime() / 1000 > TOLERANCIA) return fallo("iat_futuro");

      const desconocidos = nombresClaimsDesconocidos(claims, version === 2 ? 2 : 1);
      if (desconocidos.length > 0) {
        alAnotar?.({
          motivo: "claims_desconocidos",
          claimsDesconocidos: nombresParaLog(desconocidos),
        });
      }

      const pase: PaseVerificado = {
        jti: p.jti,
        iat: p.iat,
        exp: p.exp,
        aud: p.aud,
        sub: Number(p.sub),
        correo: p.correo,
        usuario_red: p.usuario_red,
        nombre: p.nombre,
        admin_general: p.admin_general,
      };
      if (p.permisos) pase.permisos = p.permisos;
      if (p.permisos_por_aplicacion) {
        pase.permisos_por_aplicacion = new Map(
          p.permisos_por_aplicacion.map((e) => [e.clave, aPermisos(e.permisos)]),
        );
      }
      if (p.suplantacion) {
        pase.suplantacion = {
          actor_id_lanzadera: Number(p.suplantacion.actor_id_lanzadera),
          actor_nombre: p.suplantacion.actor_nombre,
          modo: p.suplantacion.modo,
        };
      }
      // Solo el esquema v2 garantiza la marca: un claim «token» de un pase v1 es un claim desconocido y no cuenta.
      if (version === 2) pase.token = (p as PaseV2).token;
      return { ok: true, pase };
    },
  };
}
