import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { PersonasSinCuenta } from "../shared/personas.js";
import type { AuthDeps } from "./auth.js";
import { Rechazo } from "./permisos-personas.js";
import { fichaSinCuenta, permisosGuardadosDe, personasSinCuenta } from "./personas-access.js";
import { requerirAdmin } from "./suplantacion.js";

/** El `id` de la fila de Access, no el de una cuenta de la web. Un autonumérico de Access puede ser negativo. */
const idSchema = z.object({
  id: z.coerce.number().int().min(-2_147_483_648).max(2_147_483_647),
});

/**
 * Las personas que están en Access y no tienen cuenta en la web, y los permisos guardados de cualquier persona (también
 * desactivada, de baja o administradora global): de solo lectura y para quien ve la lista de personas.
 * Van aparte de `/api/personas` y de `/permisos` a propósito: esas también se dan por token personal, y estas no están en
 * `RUTAS_TOKEN_LANZADERA`, así que con un token se rechazan.
 */
export function registrarPersonasAccess(app: FastifyInstance, deps: AuthDeps): void {
  app.get("/api/admin/personas-sin-cuenta", async (request, reply) => {
    if (!(await requerirAdmin(deps, request, reply))) return;
    const respuesta: PersonasSinCuenta = { personas: await personasSinCuenta(deps.db) };
    return reply.header("Cache-Control", "no-store").send(respuesta);
  });

  /** Responde con lo que `leer` encuentra de la persona de la dirección. */
  async function responder(
    request: FastifyRequest,
    reply: FastifyReply,
    leer: (id: number) => Promise<object | null>,
  ) {
    if (!(await requerirAdmin(deps, request, reply))) return;
    const ids = idSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    try {
      const datos = await leer(ids.data.id);
      if (!datos) return reply.code(404).send({ error: "La persona no existe." });
      return reply.header("Cache-Control", "no-store").send(datos);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
  }
  app.get("/api/admin/personas-sin-cuenta/:id/ficha", (request, reply) =>
    responder(request, reply, (id) => fichaSinCuenta(deps.db, id)),
  );
  app.get("/api/admin/personas-sin-cuenta/:id/permisos", (request, reply) =>
    responder(request, reply, (id) => permisosGuardadosDe(deps.db, id, false)),
  );
  app.get("/api/admin/personas/:id/permisos-guardados", (request, reply) =>
    responder(request, reply, (id) => permisosGuardadosDe(deps.db, id, true)),
  );
}
