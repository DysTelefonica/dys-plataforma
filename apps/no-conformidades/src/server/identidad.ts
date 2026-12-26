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

/** La clave de No Conformidades en la Lanzadera: la `aud` de sus pases. */
const AUD = "nc";

/** El motivo que da `@dys/identidad` al rechazar, con el pase ya verificado, a quien viene como otra persona. */
export const SUPLANTACION_DESACTIVADA = "suplantacion_desactivada";

export type Identidad = IdentidadBase & {
  /** Sin él la persona está identificada, pero no entra (403). */
  tieneAcceso: boolean;
  rol: Me["rol"];
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/** Lo que solo ven Calidad y los administradores: la lista de quién sí. Sin identidad, falla. */
export function esDeCalidad(identidad: Identidad | null | undefined): boolean {
  if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return identidad.rol === "calidad" || identidad.rol === "administrador";
}

/** Quien entra sin ser administrador ni de Calidad es técnico, como en el Access. */
function rolDe({ admin_general, permisos: p }: PaseVerificado): Me["rol"] {
  if (admin_general || p?.EsUsuarioAdministrador) return "administrador";
  return p?.EsUsuarioCalidad ? "calidad" : "tecnico";
}

/**
 * Con las claves de la Lanzadera, solo su pase. Sin ellas, una identidad simulada, que lanza si el
 * entorno no es `development` o `test`. `anotar` recibe motivos, nunca el pase ni datos personales; con
 * la petición, si es ella la que se rechaza. `hayAuditoria`: sin dónde anotarlo, nadie entra como otra persona.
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
  const resolver = crearAdaptadorPase<Identidad>({
    verificador: crearVerificadorPase({
      jwks,
      aud: AUD,
      // Los rechazos ya los anota el adaptador; aquí solo lo que un pase válido trae de más.
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
    // Los permisos del pase son siempre los de la persona vista; quien mira solo consta en `suplantacion`.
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
  return async (request) => {
    const identidad = await resolver(request);
    // De los modos de la Lanzadera, aquí solo se admite «ver».
    if (identidad?.suplantacion && identidad.suplantacion.modo !== "ver") {
      anotar({ motivo: SUPLANTACION_DESACTIVADA }, request);
      return null;
    }
    return identidad;
  };
}
