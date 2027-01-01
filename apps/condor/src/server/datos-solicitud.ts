import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { DatosSolicitud, Pestana } from "../shared/datos-solicitud.js";
import { numero } from "../shared/solicitudes.js";
import { esTipoPc, leerDatosPc } from "./datos-pc.js";
import type { Database } from "./db.js";
import {
  CON_RECHAZO,
  desdeSolicitud,
  ID_NO_VALIDO,
  MODIFICACION,
  NO_ENCONTRADA,
} from "./solicitud.js";
import { SIN_BD } from "./solicitudes.js";

const SIN_TIPO =
  "Los datos específicos de este tipo de solicitud todavía no se pueden consultar en la web.";

/** By state, from 1; the rest open General (`WorkflowServicio.cls:2092` at 26be0a2, the same for the four types). */
const PESTANAS: Pestana[] = [
  "general",
  "general",
  "detalle",
  "detalle",
  "aprobacion",
  "rac",
  "autoridad",
  "autoridad",
];

/** `GET /api/solicitudes/:id/datos`: same access and errors as the summary, and 501 for a type without reader. */
export function registrarDatosSolicitud(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/datos",
    async ({ params }, reply): Promise<DatosSolicitud> => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      // Banner of `frmDatosPC.cls:479` and `frmDatosPCSUB.cls:383`.
      const { rows } = await sql<{ tipo: string; estado: number; rechazoCalidad: string | null }>`
        SELECT s.tiposolicitud AS tipo, s.idestadointerno AS estado,
          CASE WHEN s.idestadointerno = ${MODIFICACION} AND ${CON_RECHAZO}
            THEN coalesce(s.revisioncalidadcomentarios, '') END AS "rechazoCalidad"
        ${desdeSolicitud(id.data)}`.execute(db);
      if (!rows[0]) return reply.code(404).send({ error: NO_ENCONTRADA });
      const { tipo, estado, rechazoCalidad } = rows[0];
      if (!esTipoPc(tipo)) return reply.code(501).send({ error: SIN_TIPO });
      const pestanaInicial = PESTANAS[estado - 1] ?? "general";
      return { pestanaInicial, rechazoCalidad, ...(await leerDatosPc(db, id.data, tipo)) };
    },
  );
}
