import type { FastifyRequest } from "fastify";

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
  /** El pase de la Lanzadera no los trae: si no constan, se omiten. */
  motivo?: string;
  finPrevisto?: Date;
  modo: "ver" | "actuar";
};

/** Lo mínimo común a toda aplicación; cada una lo amplía con sus propios campos. */
export type IdentidadBase = {
  /** Con una suplantación en curso, siempre el sujeto: la aplicación muestra lo que él vería. */
  usuarioId: string;
  nombre: string;
  suplantacion?: Suplantacion;
};

/**
 * Registro de tipos de la aplicación. Se deja vacío a propósito: cada app lo amplía con
 * `declare module "@dys/identidad" { interface Registro { identidad: Identidad } }`
 * para que `request.identidad` conserve su tipo sin conversiones.
 */
// biome-ignore lint/suspicious/noEmptyInterface: punto de aumento de tipos para las aplicaciones.
export interface Registro {}

/** La identidad registrada por la aplicación, o `IdentidadBase` si no registra ninguna. */
export type IdentidadRegistrada = Registro extends { identidad: infer I extends IdentidadBase }
  ? I
  : IdentidadBase;

/** `null` si la petición no trae una identidad válida. */
export type ResolverIdentidad<I extends IdentidadBase = IdentidadRegistrada> = (
  request: FastifyRequest,
) => Promise<I | null>;

declare module "fastify" {
  interface FastifyRequest {
    /** La resuelve el hook de acceso con el puerto; `null` sin sesión. */
    identidad: IdentidadRegistrada | null;
  }
}
