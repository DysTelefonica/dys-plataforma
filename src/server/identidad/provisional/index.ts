import type { FastifyInstance } from "fastify";
import type { Identidad, ResolverIdentidad } from "../puerto.js";
import { type AuthDeps, registrarAuth } from "./auth.js";
import { sesionDe } from "./sesiones.js";

/**
 * Adaptador PROVISIONAL del puerto de identidad: lista cerrada de usuarios sembrados, Argon2id,
 * cookie de sesión y suplantación propias. Cuando la Lanzadera esté integrada, un adaptador
 * `lanzadera` lo sustituirá y esta carpeta desaparece; el resto de la aplicación no cambia.
 */
export type IdentidadProvisional = {
  resolverIdentidad: ResolverIdentidad;
  /** Rutas de `/api` accesibles sin sesión (el login). */
  rutasPublicas: readonly string[];
  /** Registra rutas y control del adaptador; debe ir después del hook de acceso. */
  registrar: (app: FastifyInstance) => void;
};

export function crearIdentidadProvisional(deps: AuthDeps): IdentidadProvisional {
  const { db, ahora } = deps;

  const resolverIdentidad: ResolverIdentidad = async (request): Promise<Identidad | null> => {
    const sesion = await sesionDe(db, request, ahora());
    if (!sesion) return null;
    const usuario = await db
      .selectFrom("expedientes.usuarios")
      .select(["id", "nombre", "perfil", "es_admin"])
      .where("id", "=", sesion.usuarioId)
      .executeTakeFirst();
    if (!usuario) return null;
    return {
      usuarioId: String(usuario.id),
      nombre: usuario.nombre,
      perfil: usuario.perfil,
      esAdmin: usuario.es_admin,
    };
  };

  return {
    resolverIdentidad,
    rutasPublicas: ["/api/auth/login"],
    registrar: (app) => {
      registrarAuth(app, deps);
    },
  };
}
