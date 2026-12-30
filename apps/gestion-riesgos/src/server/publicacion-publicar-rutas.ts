import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import { publicarEdicionBodySchema } from "../shared/anexos-publicacion.js";
import { SUPLANTACION } from "../shared/me.js";
import { type CarpetaAnexos, SIN_ALMACEN_ANEXOS } from "./almacen-anexos.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  ERROR_SOLO_CALIDAD_PUBLICACION,
  ERROR_SUPLANTACION_PUBLICACION,
} from "./publicacion-escritura.js";
import { publicarEdicionDb } from "./publicacion-publicar.js";
import { primerErrorZod } from "./riesgos-escritura.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Rejects impersonation and non-Calidad profiles BEFORE touching the database. */
function obtenerIdentidadPublicacion(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_PUBLICACION, codigo: SUPLANTACION });
    return null;
  }
  if (!esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: ERROR_SOLO_CALIDAD_PUBLICACION });
    return null;
  }
  return request.identidad;
}

/** Registers `POST /api/gestiones/:id/publicacion/publicar` (Phase 5B, GR-115). */
export function registrarRutasPublicacionPublicar(
  app: FastifyInstance,
  db?: Kysely<Database>,
  carpeta?: CarpetaAnexos,
): void {
  app.post("/api/gestiones/:id/publicacion/publicar", async (request, reply) => {
    const identidad = obtenerIdentidadPublicacion(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const body = publicarEdicionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!carpeta) return reply.code(503).send({ error: SIN_ALMACEN_ANEXOS });

    const res = await publicarEdicionDb(
      db,
      carpeta,
      request.log,
      identidad,
      params.data.id,
      body.data.propuestaEsUltimaEdicion,
    );
    if (res.estado !== 200) {
      return reply.code(res.estado).send({
        error: res.error,
        ...(res.errores ? { errores: res.errores } : {}),
        ...(res.informePublicabilidad ? { informePublicabilidad: res.informePublicabilidad } : {}),
      });
    }
    return res.datos;
  });
}
