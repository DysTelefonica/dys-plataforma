import {
  crearAdaptadorPase,
  crearIdentidadSimulada,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  type PermisosAplicacion,
  type ResolverIdentidad,
} from "@dys/identidad";
import { AUD_SERVICIOS_COMUNES } from "@dys/identidad/pase-esquema";
import type { Config } from "./config.js";

/** La marca de un pase de token: cuál es, cómo se llama (lo escribió una persona: es texto) y los ámbitos que le valen aquí. */
export type TokenIdentidad = { id: number; nombre: string; ambitos: readonly string[] };

/**
 * La identidad de esta aplicación: lo común más el papel general y los permisos por aplicación. `token` solo va si el
 * pase es el de un token personal; nunca junto a una suplantación (el verificador no lo admite).
 */
export type Identidad = IdentidadBase & {
  adminGeneral: boolean;
  permisosPorAplicacion: Record<string, PermisosAplicacion>;
  token?: TokenIdentidad;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

const SIMULADA: Identidad = {
  usuarioId: "desarrollo",
  nombre: "Persona de desarrollo",
  adminGeneral: true,
  permisosPorAplicacion: {},
};

/** El pase no trae motivo ni fin previsto de la suplantación: se omiten. */
function aIdentidad(pase: PaseVerificado): Identidad {
  return {
    usuarioId: String(pase.sub),
    nombre: pase.nombre,
    adminGeneral: pase.admin_general,
    permisosPorAplicacion: Object.fromEntries(pase.permisos_por_aplicacion ?? []),
    ...(pase.token && { token: pase.token }),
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
}

/**
 * Con `LANZADERA_JWKS`, el adaptador del pase (`aud` de esta aplicación). Sin él, identidad
 * simulada, que lanza si el entorno no es `development` o `test`.
 */
export function crearResolverIdentidad(
  config: Pick<Config, "jwks" | "nodeEnv" | "suplantacionPermitida">,
  alAnotar?: (nota: NotaPase) => void,
): ResolverIdentidad {
  if (!config.jwks) return crearIdentidadSimulada({ entorno: config.nodeEnv, identidad: SIMULADA });
  const verificador = crearVerificadorPase({
    jwks: config.jwks,
    aud: AUD_SERVICIOS_COMUNES,
    // Esta aplicación comprueba los ámbitos del token en cada petición (`ambitos.ts`) y rechaza lo que un token no hace.
    admiteTokens: true,
    // También las notas del verificador (motivos de rechazo y claims desconocidos de un pase válido).
    alAnotar,
  });
  return crearAdaptadorPase({
    verificador,
    aIdentidad,
    suplantacionPermitida: config.suplantacionPermitida,
    alAnotar,
  });
}
