import {
  crearAdaptadorPase,
  crearIdentidadSimulada,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  type ResolverIdentidad,
  tieneAcceso,
  type VerificadorPase,
} from "@dys/identidad";
import type { FastifyRequest } from "fastify";
import type { Me } from "../shared/me.js";
import type { Config } from "./config.js";

/**
 * Accepted Lanzadera pass audiences for unified APGEDYS:
 * - `agedys-eco` (`IDAplicacion = 2`)
 * - `agedys-tec` (`IDAplicacion = 3`)
 * - `apgedys` (unified application key)
 */
export const AUDS_APGEDYS = ["apgedys", "agedys-tec", "agedys-eco"] as const;

/** Reason emitted by `@dys/identidad` when a verified pass carries impersonation while disabled. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** Without access, the user is authenticated but receives 403. */
  tieneAcceso: boolean;
  /** Null when the user has no APGEDYS role granted (fail-closed). */
  rol: Me["rol"] | null;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/**
 * Maps Lanzadera pass claims for APGEDYS (`IDAplicacion = 2` or `3`) to an authorized role, or
 * `null` when `tieneAcceso(permisos, admin_general)` denies access (`403`). Explicitly rejects
 * `EsUsuarioSinAcceso`, missing permissions, and `EsUsuarioCalidadAvisos` alone.
 */
export function resolveApgedysRole({ admin_general, permisos }: PaseVerificado): Me["rol"] | null {
  if (!tieneAcceso(permisos, admin_general)) return null;
  if (admin_general || permisos?.EsUsuarioAdministrador) return "administrador";
  if (permisos?.EsUsuarioEconomia) return "economia";
  if (permisos?.EsUsuarioCalidad) return "calidad";
  if (permisos?.EsUsuarioSecretaria) return "secretaria";
  if (permisos?.EsUsuarioTecnico) return "tecnico";
  return null;
}

/**
 * Verifies a Lanzadera pass against any of the accepted APGEDYS audiences (`apgedys`, `agedys-tec`,
 * `agedys-eco`), failing immediately on non-audience errors so invalid tokens are never retried.
 */
function crearVerificadorMultiAud(
  jwks: NonNullable<Config["jwks"]>,
  anotar: (nota: NotaPase, request?: FastifyRequest) => void,
): VerificadorPase {
  const verificadores = AUDS_APGEDYS.map((aud) =>
    crearVerificadorPase({
      jwks,
      aud,
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
  );

  return {
    async verificar(token) {
      let ultimoFallo: { ok: false; motivo: string } = { ok: false, motivo: "claim_invalido:aud" };
      for (const verificador of verificadores) {
        const resultado = await verificador.verificar(token);
        if (resultado.ok) return resultado;
        if (resultado.motivo !== "claim_invalido:aud") return resultado;
        ultimoFallo = resultado;
      }
      return ultimoFallo;
    },
  };
}

/**
 * With Lanzadera JWKS, only verified passes are accepted. Without them, a simulated identity is
 * used (rejected outside `development` and `test`). Impersonation is disabled until audit storage
 * is added in T5.2.
 */
export function crearResolverIdentidad(
  { jwks, nodeEnv }: Config,
  anotar: (nota: NotaPase, request?: FastifyRequest) => void,
): ResolverIdentidad {
  if (!jwks) {
    return crearIdentidadSimulada({
      entorno: nodeEnv,
      identidad: {
        usuarioId: "desarrollo",
        nombre: "Persona de desarrollo",
        tieneAcceso: true,
        rol: "administrador",
      },
    });
  }
  return crearAdaptadorPase<Identidad>({
    verificador: crearVerificadorMultiAud(jwks, anotar),
    aIdentidad: (pase) => {
      const rol = resolveApgedysRole(pase);
      return {
        usuarioId: String(pase.sub),
        nombre: pase.nombre,
        tieneAcceso: rol !== null,
        rol,
      };
    },
    suplantacionPermitida: false,
    alAnotar: anotar,
  });
}
