import type { IdentidadBase, ResolverIdentidad } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Perfil } from "../../shared/perfil.js";

/** La marca de un pase de token: cuál es, cómo se llama y los ámbitos que le valen aquí. */
export type TokenIdentidad = { id: number; nombre: string; ambitos: readonly string[] };

/** Lo que Expedientes añade a la identidad común de `@dys/identidad`. */
export type Identidad = IdentidadBase & {
  perfil: Perfil;
  esAdmin: boolean;
  /** `TbUsuariosAplicaciones.ID` del sujeto en el legacy; `null` si no consta. */
  idLanzadera: number | null;
  /** `TbUsuariosAplicaciones.UsuarioRed` del sujeto: la clave del legacy en sus tablas de configuración; `null` si no consta. */
  usuarioRed: string | null;
  /**
   * Solo en la lectura de los totales para la portada (`RUTA_RESUMEN`): la identidad sale del pase, sin dar de alta a
   * nadie, y los ids no son los de `expedientes.usuarios`. No se audita ni durante una suplantación.
   */
  sinRegistrar?: true;
  /** Solo en el pase de un token personal (`v: 2`); nunca junto a una suplantación. */
  readonly token?: TokenIdentidad;
};

/** Lo que da cada adaptador: el provisional o el del pase de la Lanzadera. */
export type ProveedorIdentidad = {
  resolverIdentidad: ResolverIdentidad;
  /** Rutas de `/api` accesibles sin sesión (el login provisional). */
  rutasPublicas: readonly string[];
  /** Registra rutas y control del adaptador; debe ir después del hook de acceso. */
  registrar: (app: FastifyInstance) => void;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}
