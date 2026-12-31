import type { FastifyInstance, FastifyRequest } from "fastify";
import type { FichaAplicacion, ResumenAplicacion, UsoAplicacion } from "../shared/aplicaciones.js";
import {
  DatosAplicacionesAntiguos,
  fichaAplicacion,
  listaAplicaciones,
} from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { personasQueUsan } from "./aplicaciones-uso.js";
import type { AuthDeps, Entorno } from "./auth.js";
import { requerirAdmin } from "./suplantacion.js";

const SUPLANTANDO =
  "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.";
const SIN_ACTUALIZAR =
  "Los datos de las aplicaciones de esta instalación no están actualizados. Avise a quien la administra.";
const MAXIMO_ID = 2_147_483_647;

/** El identificador de la ruta, o `null` si no es válido. */
const idDe = (request: FastifyRequest): number | null => {
  const { id: texto } = request.params as { id: string };
  const id = /^[0-9]{1,10}$/.test(texto) ? Number(texto) : 0;
  return id < 1 || id > MAXIMO_ID ? null : id;
};

/** Solo lectura: ninguna de estas rutas escribe nada, ni siquiera auditoría propia. */
export function registrarAplicacionesAdmin(
  app: FastifyInstance,
  deps: AuthDeps,
  entorno: Entorno,
): void {
  const { db, ahora, plazos } = deps;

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
    const id = idDe(request);
    if (id === null) return reply.code(400).send({ error: "Identificador no válido." });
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

  app.get("/api/admin/aplicaciones/:id/uso", async (request, reply) => {
    if (!(await requerirAdminSinSuplantar(request, reply))) return;
    const id = idDe(request);
    if (id === null) return reply.code(400).send({ error: "Identificador no válido." });
    if (!(await listaAplicaciones(db)).some((a) => a.id === id))
      return reply.code(404).send({ error: "La aplicación no existe." });
    const clave = APLICACIONES_LEGACY.find((a) => a.idaplicacion === id)?.clave;
    // De la que sigue en Access no se sabe quién la usa: no se responde con una lista vacía.
    const uso: UsoAplicacion =
      clave !== undefined && entorno.aplicacionesWeb.has(clave)
        ? { estado: "web", personas: await personasQueUsan(db, clave, ahora(), plazos) }
        : { estado: "access" };
    return reply.header("Cache-Control", "no-store").send(uso);
  });
}
