import {
  crearAdaptadorPase,
  crearIdentidadSimulada,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  type ResolverIdentidad,
} from "@dys/identidad";
import type { FastifyRequest } from "fastify";
import type { Me } from "../shared/me.js";
import type { Config } from "./config.js";

/** Application audience key in Lanzadera passes (IDAplicacion = 17). */
const AUD = "hps";

/** Reason emitted by `@dys/identidad` when a verified pass carries impersonation while disabled. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** Without access, the user is authenticated but receives 403. */
  tieneAcceso: boolean;
  rol: Me["rol"];
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/**
 * Resolves access and role for HPS: only Administrador and Calidad (read-only) can enter.
 * Técnico and other profiles are rejected with 403.
 */
function resolveAccess({ admin_general, permisos }: PaseVerificado): {
  tieneAcceso: boolean;
  rol: Me["rol"];
} {
  if (admin_general) return { tieneAcceso: true, rol: "administrador" };
  if (!permisos || permisos.EsUsuarioSinAcceso) return { tieneAcceso: false, rol: "calidad" };
  if (permisos.EsUsuarioAdministrador) return { tieneAcceso: true, rol: "administrador" };
  if (permisos.EsUsuarioCalidad) return { tieneAcceso: true, rol: "calidad" };
  return { tieneAcceso: false, rol: "calidad" };
}

/**
 * With Lanzadera JWKS, only verified passes are accepted. Without them, a simulated identity is
 * used (rejected outside `development` and `test`). `hayAuditoria`: without audit storage,
 * impersonation is rejected.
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
      const { tieneAcceso, rol } = resolveAccess(pase);
      return {
        usuarioId: String(pase.sub),
        nombre: pase.nombre,
        tieneAcceso,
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
