import {
  crearAdaptadorPase,
  crearIdentidadSimulada,
  crearVerificadorPase,
  type IdentidadBase,
  type NotaPase,
  type PaseVerificado,
  type ResolverIdentidad,
} from "@dys/identidad";
import type { Config } from "./config.js";

/** La clave de No Conformidades en la Lanzadera: la `aud` de sus pases. */
const AUD = "nc";

export type Identidad = IdentidadBase & {
  /** Sin él la persona está identificada, pero no entra (403). */
  tieneAcceso: boolean;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}

/**
 * Entra quien es administrador general o tiene algún permiso, salvo que lleve «sin acceso».
 * `EsUsuarioCalidadAvisos` no da acceso por sí solo.
 */
function tieneAcceso({ admin_general, permisos: p }: PaseVerificado): boolean {
  if (admin_general) return true;
  if (!p || p.EsUsuarioSinAcceso) return false;
  return (
    p.EsUsuarioAdministrador ||
    p.EsUsuarioCalidad ||
    p.EsUsuarioEconomia ||
    p.EsUsuarioSecretaria ||
    p.EsUsuarioTecnico
  );
}

/**
 * Con las claves de la Lanzadera, solo su pase. Sin ellas, una identidad simulada, que lanza si el
 * entorno no es `development` o `test`. `anotar` recibe motivos, nunca el pase ni datos personales.
 */
export function crearResolverIdentidad(
  { jwks, nodeEnv }: Config,
  anotar: (nota: NotaPase) => void,
): ResolverIdentidad {
  if (!jwks) {
    return crearIdentidadSimulada({
      entorno: nodeEnv,
      identidad: {
        usuarioId: "desarrollo",
        nombre: "Persona de desarrollo",
        tieneAcceso: true,
      },
    });
  }
  return crearAdaptadorPase({
    verificador: crearVerificadorPase({
      jwks,
      aud: AUD,
      // Los rechazos ya los anota el adaptador; aquí solo lo que un pase válido trae de más.
      alAnotar: (nota) => {
        if (nota.claimsDesconocidos) anotar(nota);
      },
    }),
    aIdentidad: (pase) => ({
      usuarioId: String(pase.sub),
      nombre: pase.nombre,
      tieneAcceso: tieneAcceso(pase),
    }),
    // Suplantar exige auditar a las dos personas, y todavía no hay dónde.
    suplantacionPermitida: false,
    alAnotar: anotar,
  });
}
