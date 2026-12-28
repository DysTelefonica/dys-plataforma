import type { FastifyInstance } from "fastify";
import type { FichaAplicacion, ResumenAplicacion } from "../shared/aplicaciones.js";
import {
  DatosAplicacionesAntiguos,
  fichaAplicacion,
  listaAplicaciones,
} from "./aplicaciones-admin.js";
import type { AuthDeps } from "./auth.js";
import { requerirAdmin } from "./suplantacion.js";

const SUPLANTANDO =
  "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.";
const SIN_ACTUALIZAR =
  "Los datos de las aplicaciones de esta instalación no están actualizados. Avise a quien la administra.";
const MAXIMO_ID = 2_147_483_647;

/** Solo lectura: ninguna de estas rutas escribe nada, ni siquiera auditoría propia. */
export function registrarAplicacionesAdmin(app: FastifyInstance, deps: AuthDeps): void {
  const { db } = deps;

  /** Solo con la identidad propia de una persona administradora global: nunca viendo ni actuando como otra. */
  const requerirAdminSinSuplantar = async (
    request: Parameters<typeof requerirAdmin>[1],
    reply: Parameters<typeof requerirAdmin>[2],
  ) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return null;
    if (identidad.suplantacion) {
      await reply.code(403).send({ error: SUPLANTANDO });
      return null;
    }
    return identidad;
  };

  app.get("/api/admin/aplicaciones", async (request, reply) => {
    if (!(await requerirAdminSinSuplantar(request, reply))) return;
    const aplicaciones: ResumenAplicacion[] = await listaAplicaciones(db);
    return reply.header("Cache-Control", "no-store").send({ aplicaciones });
  });

  app.get("/api/admin/aplicaciones/:id", async (request, reply) => {
    if (!(await requerirAdminSinSuplantar(request, reply))) return;
    const { id: texto } = request.params as { id: string };
    const id = /^[0-9]{1,10}$/.test(texto) ? Number(texto) : 0;
    if (id < 1 || id > MAXIMO_ID)
      return reply.code(400).send({ error: "Identificador no válido." });
    let ficha: FichaAplicacion | null;
    try {
      ficha = await fichaAplicacion(db, id);
    } catch (error) {
      if (!(error instanceof DatosAplicacionesAntiguos)) throw error;
      request.log.error(
        { evento: "aplicaciones_sin_actualizar" },
        "los datos de aplicaciones de esta instalación no están actualizados",
      );
      return reply.code(503).send({ error: SIN_ACTUALIZAR });
    }
    if (!ficha) return reply.code(404).send({ error: "La aplicación no existe." });
    return reply.header("Cache-Control", "no-store").send(ficha);
  });
}
