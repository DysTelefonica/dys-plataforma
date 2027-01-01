import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { AdjuntosSolicitud } from "../shared/adjuntos.js";
import { numero } from "../shared/solicitudes.js";
import { type AlmacenAdjuntos, descargar, sinCarpetas } from "./almacen-adjuntos.js";
import type { Database } from "./db.js";
import { desdeSolicitud, ID_NO_VALIDO, NO_ENCONTRADA } from "./solicitud.js";
import { SIN_BD } from "./solicitudes.js";

const ID_ADJUNTO_NO_VALIDO = "El número de adjunto no es válido.";
/** The same whether it is missing or from another solicitud. */
const ADJUNTO_NO_ENCONTRADO = "No se ha encontrado el adjunto en esta solicitud.";

/** Newest first. The Access leaves ties undefined; here the last one recorded goes first. */
export const MAS_RECIENTES = sql`ORDER BY a.fechasubida DESC, a.idadjunto DESC`;

/** List of `frmGestionAdjuntos.cls:218`: `AdjuntoRepositorio.bas:94` and `AdjuntosServicio.cls:375` at 26be0a2. */
async function leerAdjuntos(
  db: Kysely<Database>,
  id: number,
): Promise<AdjuntosSolicitud | undefined> {
  const { rows } = await sql<AdjuntosSolicitud>`SELECT
    (SELECT coalesce(json_agg(json_build_object('id', a.idadjunto, 'nombre', a.nombrearchivo,
        'tipo', a.tipoaccion, 'etapa', a.etapawf,
        'etapaNombre', (SELECT et.nombreestado FROM condor_legacy.tbestados et
          WHERE et.idestado::text = a.etapawf),
        'descripcion', a.descripcion) ${MAS_RECIENTES}), '[]')
      FROM condor_legacy.tbadjuntos a WHERE a.idsolicitud = s.idsolicitud) AS adjuntos
    ${desdeSolicitud(id)}`.execute(db);
  return rows[0];
}

/** `GET /api/solicitudes/:id/adjuntos` and the download of each one: same access and errors as the summary. */
export function registrarAdjuntos(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: AlmacenAdjuntos,
): void {
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/adjuntos",
    async ({ params }, reply): Promise<AdjuntosSolicitud> => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const datos = await leerAdjuntos(db, id.data);
      if (!datos) return reply.code(404).send({ error: NO_ENCONTRADA });
      return {
        adjuntos: datos.adjuntos.map((a) => ({ ...a, nombre: sinCarpetas(a.nombre) })),
      };
    },
  );
  app.get<{ Params: { id: string; idAdjunto: string } }>(
    "/api/solicitudes/:id/adjuntos/:idAdjunto",
    async ({ params }, reply) => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const idAdjunto = numero.safeParse(params.idAdjunto);
      if (!idAdjunto.success) return reply.code(400).send({ error: ID_ADJUNTO_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const { rows } = await sql<{ nombre: string }>`SELECT a.nombrearchivo AS nombre
        FROM condor_legacy.tbadjuntos a WHERE a.idadjunto = ${idAdjunto.data}
          AND a.idsolicitud = (SELECT s.idsolicitud ${desdeSolicitud(id.data)})`.execute(db);
      return descargar(app, reply, almacen, {
        recurso: { type: "adjunto", id: idAdjunto.data },
        origen: { solicitud: id.data },
        documento: rows[0] ?? { error: ADJUNTO_NO_ENCONTRADO },
      });
    },
  );
}
