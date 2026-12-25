import type { ResolverIdentidad } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import { registrarAvisos } from "../../avisos.js";
import type { Identidad } from "../puerto.js";
import { type AuthDeps, registrarAuth } from "./auth.js";
import { registrarSuplantacion } from "./rutas-suplantacion.js";
import { registrarControlProvisional, resolverContexto } from "./suplantacion.js";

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
  const { db } = deps;

  const resolverIdentidad: ResolverIdentidad = async (request): Promise<Identidad | null> => {
    const contexto = await resolverContexto(deps, request);
    request.contexto = contexto;
    if (!contexto) return null;
    const usuario = await db
      .selectFrom("expedientes.usuarios")
      .select(["id", "nombre", "perfil", "es_admin", "id_lanzadera", "usuario_red"])
      .where("id", "=", contexto.efectivoId)
      .executeTakeFirst();
    if (!usuario) return null;
    const s = contexto.suplantacion;
    return {
      usuarioId: String(usuario.id),
      nombre: usuario.nombre,
      perfil: usuario.perfil,
      esAdmin: usuario.es_admin,
      idLanzadera: usuario.id_lanzadera,
      usuarioRed: usuario.usuario_red,
      ...(s && {
        suplantacion: {
          actor: { id: String(s.actor.id), nombre: s.actor.nombre },
          sujeto: { id: String(s.sujeto.id), nombre: s.sujeto.nombre },
          motivo: s.motivo,
          finPrevisto: s.finPrevisto,
          modo: s.modo,
        },
      }),
    };
  };

  return {
    resolverIdentidad,
    rutasPublicas: ["/api/auth/login"],
    registrar: (app) => {
      // El control de suplantación va antes que las rutas: sus hooks solo alcanzan lo registrado después.
      registrarControlProvisional(app, deps);
      registrarAuth(app, deps);
      registrarSuplantacion(app, deps);
      registrarAvisos(app, deps);
    },
  };
}
