import type { FastifyInstance } from "fastify";
import type { Me } from "../shared/me.js";
import { aplicacionesVisibles } from "./aplicaciones.js";
import type { Aplicacion } from "./config.js";

/** La identidad tal como la ve la interfaz; nunca expone la dirección de healthz de una aplicación. */
export function registrarMe(
  app: FastifyInstance,
  aplicaciones: readonly Aplicacion[],
  datosReales: boolean,
): void {
  app.get("/api/me", async (request): Promise<Me> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const s = identidad.suplantacion;
    return {
      id: identidad.usuarioId,
      name: identidad.nombre,
      adminGeneral: identidad.adminGeneral,
      permisosPorAplicacion: identidad.permisosPorAplicacion,
      datosReales,
      aplicaciones: aplicacionesVisibles(identidad, aplicaciones),
      ...(s && { impersonation: { actor: s.actor.nombre, mode: s.modo } }),
    };
  });
}
