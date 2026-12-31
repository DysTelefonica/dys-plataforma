import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { PersonasSinCuenta } from "../shared/personas.js";
import type { AuthDeps } from "./auth.js";
import { Rechazo } from "./permisos-personas.js";
import { fichaSinCuenta, personasSinCuenta } from "./personas-access.js";
import { requerirAdmin } from "./suplantacion.js";

/** El `id` de la fila de Access, no el de una cuenta de la web. Un autonumérico de Access puede ser negativo. */
const idSchema = z.object({
  id: z.coerce.number().int().min(-2_147_483_648).max(2_147_483_647),
});

/**
 * Las personas que están en Access y no tienen cuenta en la web, de solo lectura y para quien ve la lista de personas.
 * Van aparte de `/api/personas` a propósito: esa lista también se da por token personal, y estas rutas no están en
 * `RUTAS_TOKEN_LANZADERA`, así que con un token se rechazan.
 */
export function registrarPersonasAccess(app: FastifyInstance, deps: AuthDeps): void {
  app.get("/api/admin/personas-sin-cuenta", async (request, reply) => {
    if (!(await requerirAdmin(deps, request, reply))) return;
    const respuesta: PersonasSinCuenta = { personas: await personasSinCuenta(deps.db) };
    return reply.header("Cache-Control", "no-store").send(respuesta);
  });

  app.get("/api/admin/personas-sin-cuenta/:id/ficha", async (request, reply) => {
    if (!(await requerirAdmin(deps, request, reply))) return;
    const ids = idSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    try {
      const ficha = await fichaSinCuenta(deps.db, ids.data.id);
      if (!ficha) return reply.code(404).send({ error: "La persona no existe." });
      return reply.header("Cache-Control", "no-store").send(ficha);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
  });
}
