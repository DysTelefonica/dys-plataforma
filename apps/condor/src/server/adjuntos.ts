import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { AdjuntosSolicitud } from "../shared/adjuntos.js";
import { numero } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import { desdeSolicitud, ID_NO_VALIDO, NO_ENCONTRADA } from "./solicitud.js";
import { SIN_BD } from "./solicitudes.js";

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

/** The Access only stores file names (`AdjuntosServicio.cls:65`), but an old row could have a path. */
const sinCarpetas = (nombre: string) => nombre.replace(/^.*[\\/]/s, "");

/** `GET /api/solicitudes/:id/adjuntos`: same access and errors as the summary. */
export function registrarAdjuntos(app: FastifyInstance, db?: Kysely<Database>): void {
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
}
