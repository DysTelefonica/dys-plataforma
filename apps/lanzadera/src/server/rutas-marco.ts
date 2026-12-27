import type { FastifyInstance } from "fastify";
import type { Marco } from "../shared/marco.js";
import { type AuthDeps, type Entorno, requerirSesion } from "./auth.js";
import { menuDe } from "./menu.js";

/**
 * Lo que las demás aplicaciones del dominio necesitan saber para dibujar su menú. Solo lee: no anota auditoría ni
 * escribe nada, y con la cabecera de petición de fondo tampoco alarga la sesión (lo decide `sesionDe`).
 */
export function registrarMarco(app: FastifyInstance, deps: AuthDeps, entorno: Entorno): void {
  const { db } = deps;

  app.get("/api/marco", async (request, reply): Promise<Marco | undefined> => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return undefined;
    // La persona efectiva: en una suplantación, la vista.
    const usuario = await db
      .selectFrom("usuarios")
      .select(["email", "nombre", "cargo"])
      .where("id", "=", sesion.efectivoId)
      .executeTakeFirstOrThrow();
    const { aplicaciones } = await menuDe(db, usuario.email);
    const lista = aplicaciones.map(({ clave, nombre }) => {
      const url = entorno.aplicacionesWeb.get(clave) ?? null;
      return { clave, nombre, url, estado: url ? ("web" as const) : ("access" as const) };
    });
    const s = sesion.suplantacion;
    reply.header("Cache-Control", "no-store");
    return {
      persona: { nombre: usuario.nombre, cargo: usuario.cargo },
      aplicaciones: [
        ...lista.filter((a) => a.estado === "web"),
        ...lista.filter((a) => a.estado === "access"),
      ],
      suplantacion: s
        ? { modo: s.modo, nombre: s.sujeto.nombre, finPrevisto: s.finPrevisto.toISOString() }
        : null,
    };
  });
}
