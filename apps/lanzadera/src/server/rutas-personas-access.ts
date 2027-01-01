import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { fichaPersonaSchema, type PersonasSinCuenta } from "../shared/personas.js";
import type { AuthDeps } from "./auth.js";
import { codigoPostgres } from "./codigo-postgres.js";
import { Rechazo } from "./permisos-personas.js";
import {
  fichaSinCuenta,
  permisosGuardadosDe,
  personasSinCuenta,
  reactivarSinCuenta,
} from "./personas-access.js";
import { requerirAdmin } from "./suplantacion.js";

const SUPLANTANDO =
  "No se puede reactivar a una persona mientras se ve o se actúa como otra persona.";
const OCUPADA =
  "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.";

/** `anterior` es la ficha que la pantalla mostró. */
const reactivarSchema = z.strictObject({ anterior: fichaPersonaSchema });

/** El `id` de la fila de Access, no el de una cuenta de la web. Un autonumérico de Access puede ser negativo. */
const idSchema = z.object({
  id: z.coerce.number().int().min(-2_147_483_648).max(2_147_483_647),
});

/**
 * Las personas que están en Access y no tienen cuenta en la web, y los permisos guardados de cualquier persona (también
 * desactivada, de baja o administradora global): de solo lectura, salvo reactivar, y para quien ve la lista de personas.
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
  /** Solo con la identidad propia, nunca viendo ni actuando como otra persona; ver `reactivarSinCuenta`. */
  app.post("/api/admin/personas-sin-cuenta/:id/reactivar", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    if (identidad.suplantacion) return reply.code(403).send({ error: SUPLANTANDO });
    const ids = idSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    const cuerpo = reactivarSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: "Los datos no son válidos." });
    const momento = deps.ahora();
    try {
      await deps.db.transaction().execute((trx) =>
        reactivarSinCuenta(trx, {
          momento,
          actorId: identidad.actorId,
          actorCorreo: identidad.actorCorreo,
          id: ids.data.id,
          vista: cuerpo.data.anterior,
        }),
      );
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof Rechazo) {
        return reply.code(error.estado).send({ ...error.extra, error: error.message });
      }
      // La base ha agotado la espera de un bloqueo (`lock_timeout`): la transacción se ha deshecho entera.
      if (codigoPostgres(error) === "55P03") return reply.code(503).send({ error: OCUPADA });
      throw error;
    }
  });
  app.get("/api/admin/personas/:id/permisos-guardados", (request, reply) =>
    responder(request, reply, (id) => permisosGuardadosDe(deps.db, id, true)),
  );
}
