import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  cambioAplicacionSchema,
  type ResumenAplicacion,
  type UsoAplicacion,
} from "../shared/aplicaciones.js";
import {
  DatosAplicacionesAntiguos,
  fichaAplicacion,
  listaAplicaciones,
} from "./aplicaciones-admin.js";
import { editarAplicacion } from "./aplicaciones-edicion.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { personasQueUsan } from "./aplicaciones-uso.js";
import type { AuthDeps, Entorno } from "./auth.js";
import { codigoPostgres } from "./codigo-postgres.js";
import { Rechazo } from "./permisos-personas.js";
import { requerirAdmin } from "./suplantacion.js";

const SUPLANTANDO =
  "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.";
const EDITAR_SUPLANTANDO =
  "No se pueden modificar las aplicaciones mientras se ve o se actúa como otra persona.";
const OCUPADA =
  "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.";
const SIN_ACTUALIZAR =
  "Los datos de las aplicaciones de esta instalación no están actualizados. Avise a quien la administra.";
const MAXIMO_ID = 2_147_483_647;

/** El identificador de la ruta, o `null` si no es válido. */
const idDe = (request: FastifyRequest): number | null => {
  const { id: texto } = request.params as { id: string };
  const id = /^[0-9]{1,10}$/.test(texto) ? Number(texto) : 0;
  return id < 1 || id > MAXIMO_ID ? null : id;
};

function rechazar(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof Rechazo) {
    return reply.code(error.estado).send({ ...error.extra, error: error.message });
  }
  // La base ha agotado la espera de un bloqueo (`lock_timeout`): la transacción se ha deshecho entera.
  if (codigoPostgres(error) === "55P03") return reply.code(503).send({ error: OCUPADA });
  if (!(error instanceof DatosAplicacionesAntiguos)) throw error;
  request.log.error(
    { evento: "aplicaciones_sin_actualizar" },
    "los datos de aplicaciones de esta instalación no están actualizados",
  );
  return reply.code(503).send({ error: SIN_ACTUALIZAR });
}

/** Las consultas no escriben nada, ni siquiera auditoría propia; la única escritura es el PUT de la ficha. */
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
    motivo = SUPLANTANDO,
  ) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return null;
    if (identidad.suplantacion) {
      await reply.code(403).send({ error: motivo });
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
    try {
      const ficha = await fichaAplicacion(db, id);
      if (!ficha) return reply.code(404).send({ error: "La aplicación no existe." });
      return reply.header("Cache-Control", "no-store").send(ficha);
    } catch (error) {
      return rechazar(request, reply, error);
    }
  });

  app.put("/api/admin/aplicaciones/:id", async (request, reply) => {
    const identidad = await requerirAdminSinSuplantar(request, reply, EDITAR_SUPLANTANDO);
    if (!identidad) return;
    const id = idDe(request);
    if (id === null) return reply.code(400).send({ error: "Identificador no válido." });
    const cuerpo = cambioAplicacionSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: "Los datos no son válidos." });
    const momento = ahora();
    try {
      const datos = await db
        .transaction()
        .execute((trx) =>
          editarAplicacion(trx, { momento, actorId: identidad.actorId, id, ...cuerpo.data }),
        );
      return reply.header("Cache-Control", "no-store").send({ datos });
    } catch (error) {
      return rechazar(request, reply, error);
    }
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
