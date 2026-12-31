import {
  crearAdaptadorPase,
  crearIdentidadSimulada,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  type ResolverIdentidad,
  tieneAcceso,
} from "@dys/identidad";
import type { FastifyRequest } from "fastify";
import type { Me } from "../shared/me.js";
import type { Config } from "./config.js";

/** Application audience key in Lanzadera passes (`IDAplicacion = 23`). */
const AUD = "condor";

/** Reason emitted by `@dys/identidad` when a verified pass carries impersonation while disabled. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** Without access, the user is authenticated but receives 403. */
  tieneAcceso: boolean;
  /** Null when the user has no Condor role granted (fail-closed, closes D-CON-01). */
  rol: Me["rol"] | null;
  suplantacion?: {
    actor: { id: string; nombre: string };
    sujeto: { id: string; nombre: string };
    modo: "ver" | "actuar";
  };
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/**
 * Maps Lanzadera pass claims for Condor (`IDAplicacion = 23`) to an authorized role, or `null`
 * when `tieneAcceso(permisos, admin_general)` denies access (`403`). Explicitly rejects
 * `EsUsuarioSinAcceso`, missing permissions, and `EsUsuarioCalidadAvisos` alone, while mapping
 * other active role flags to `tecnico`.
 */
export function resolveCondorRole({ admin_general, permisos }: PaseVerificado): Me["rol"] | null {
  if (!tieneAcceso(permisos, admin_general)) return null;
  if (admin_general || permisos?.EsUsuarioAdministrador) return "administrador";
  if (permisos?.EsUsuarioCalidad) return "calidad";
  return "tecnico";
}

/**
 * With Lanzadera JWKS, only verified passes are accepted. Without them, a simulated identity is
 * used (rejected outside `development` and `test`). Impersonation is only accepted when there is a
 * database to audit it in.
 */
export function crearResolverIdentidad(
  { jwks, nodeEnv }: Config,
  hayAuditoria: boolean,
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
    verificador: crearVerificadorPase({
      jwks,
      aud: AUD,
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
    aIdentidad: (pase) => {
      const rol = resolveCondorRole(pase);
      return {
        usuarioId: String(pase.sub),
        nombre: pase.nombre,
        tieneAcceso: rol !== null,
        rol,
        ...(pase.suplantacion && {
          suplantacion: {
            actor: {
              id: String(pase.suplantacion.actor_id_lanzadera),
              nombre: pase.suplantacion.actor_nombre,
            },
            sujeto: { id: String(pase.sub), nombre: pase.nombre },
            modo: pase.suplantacion.modo,
          },
        }),
      };
    },
    suplantacionPermitida: hayAuditoria,
    alAnotar: anotar,
  });
}
