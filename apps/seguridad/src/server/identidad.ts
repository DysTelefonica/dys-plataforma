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
const AUD = "seguridad";

/** Reason emitted by `@dys/identidad` when a verified pass carries impersonation while disabled. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** Without access, the user is authenticated but receives 403. */
  tieneAcceso: boolean;
  rol: Me["rol"];
  /** Corporate network username from Lanzadera pass when available (`usuarioregistra` source). */
  usuarioRed: string | null;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

function resolveRole({ admin_general, permisos }: PaseVerificado): Me["rol"] {
  if (admin_general || permisos?.EsUsuarioAdministrador) return "administrador";
  return "miembro";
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
        usuarioRed: "desarrollo",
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
      rol: resolveRole(pase),
      usuarioRed: pase.usuario_red,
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
