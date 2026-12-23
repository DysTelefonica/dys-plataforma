import type { FastifyRequest } from "fastify";
import type { Perfil } from "../../shared/perfil.js";

/**
 * Puerto de identidad: lo único que el resto de la aplicación sabe de «quién hace la petición».
 * Tiene la forma del futuro contrato de la Lanzadera (sujeto + actor, como el claim `act`).
 * Los ids son opacos: nadie fuera del adaptador los interpreta.
 */
export type PersonaRef = { id: string; nombre: string };

export type Suplantacion = {
  /** La persona administradora real que está viendo o actuando. */
  actor: PersonaRef;
  /** La persona cuya vista se reproduce. */
  sujeto: PersonaRef;
  motivo: string;
  finPrevisto: Date;
  modo: "ver" | "actuar";
};

export type Identidad = {
  /** Con una suplantación en curso, siempre el sujeto: la aplicación muestra lo que él vería. */
  usuarioId: string;
  nombre: string;
  perfil: Perfil;
  esAdmin: boolean;
  /** `TbUsuariosAplicaciones.ID` del sujeto en el legacy; `null` si no consta. */
  idLanzadera: number | null;
  /** `TbUsuariosAplicaciones.UsuarioRed` del sujeto: la clave del legacy en sus tablas de configuración; `null` si no consta. */
  usuarioRed: string | null;
  suplantacion?: Suplantacion;
};

/** `null` si la petición no trae una identidad válida. */
export type ResolverIdentidad = (request: FastifyRequest) => Promise<Identidad | null>;

declare module "fastify" {
  interface FastifyRequest {
    /** La resuelve el hook de acceso con el puerto; `null` sin sesión. */
    identidad: Identidad | null;
  }
}
