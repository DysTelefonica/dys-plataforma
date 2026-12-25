import type { FastifyInstance } from "fastify";
import type { Me } from "../shared/auth.js";

/** La identidad tal como la ve la interfaz; solo conoce el puerto, no el proveedor. */
export function registrarMe(app: FastifyInstance, ahora: () => Date, porLanzadera: boolean): void {
  app.get("/api/me", async (request): Promise<Me> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const s = identidad.suplantacion;
    return {
      ahora: ahora().toISOString(),
      usuario: { id: identidad.usuarioId, nombre: identidad.nombre },
      perfil: identidad.perfil,
      esAdmin: identidad.esAdmin,
      porLanzadera,
      suplantacion: s
        ? {
            actor: s.actor,
            sujeto: s.sujeto,
            motivo: s.motivo,
            finPrevisto: s.finPrevisto?.toISOString(),
            modo: s.modo,
          }
        : null,
    };
  });
}
