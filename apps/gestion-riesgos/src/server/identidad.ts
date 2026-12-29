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

/** Application audience key in Lanzadera passes. */
const AUD = "riesgos";

/** Reason emitted by `@dys/identidad` when a verified impersonation pass is rejected. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** When false, the user is authenticated but denied access (403). */
  tieneAcceso: boolean;
  rol: Me["rol"];
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/** Checks whether the identity belongs to Calidad or Administrator roles. */
export function esDeCalidad(identidad: Identidad | null | undefined): boolean {
  if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return identidad.rol === "calidad" || identidad.rol === "administrador";
}

/** Maps Lanzadera pass claims to the application role. */
function rolDe({ admin_general, permisos: p }: PaseVerificado): Me["rol"] {
  if (admin_general || p?.EsUsuarioAdministrador) return "administrador";
  return p?.EsUsuarioCalidad ? "calidad" : "tecnico";
}

/**
 * Resolves identity from Lanzadera passes when JWKS are configured, or falls back to a
 * simulated development identity (which throws outside `development` and `test`).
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
    aIdentidad: (pase) => ({
      usuarioId: String(pase.sub),
      nombre: pase.nombre,
      tieneAcceso: tieneAcceso(pase.permisos, pase.admin_general),
      rol: rolDe(pase),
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
    }),
    suplantacionPermitida: hayAuditoria,
    alAnotar: anotar,
  });
}
