import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { DatosSolicitud, Pestana } from "../shared/datos-solicitud.js";
import { numero } from "../shared/solicitudes.js";
import { esTipoCdca, leerDatosCdca } from "./datos-cdca.js";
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

/** `frmGestionSolicitud.cls:319` at 26be0a2. */
const SIN_TIPO = "No hay datos específicos para este tipo de solicitud.";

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

/** `GET /api/solicitudes/:id/datos`: same access and errors as the summary. */
export function registrarDatosSolicitud(
  app: FastifyInstance,
  db?: Kysely<Database>,
  direccionUte?: string,
): void {
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/datos",
    async ({ params }, reply): Promise<DatosSolicitud> => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      // Banner of `frmDatosPC.cls:479`, and the same in the other three forms.
      const { rows } = await sql<{ tipo: string; estado: number; rechazoCalidad: string | null }>`
        SELECT s.tiposolicitud AS tipo, s.idestadointerno AS estado,
          CASE WHEN s.idestadointerno = ${MODIFICACION} AND ${CON_RECHAZO}
            THEN coalesce(s.revisioncalidadcomentarios, '') END AS "rechazoCalidad"
        ${desdeSolicitud(id.data)}`.execute(db);
      if (!rows[0]) return reply.code(404).send({ error: NO_ENCONTRADA });
      const { tipo, estado, rechazoCalidad } = rows[0];
      const pestanaInicial = PESTANAS[estado - 1] ?? "general";
      const datos = esTipoPc(tipo)
        ? await leerDatosPc(db, id.data, tipo, direccionUte)
        : esTipoCdca(tipo) && (await leerDatosCdca(db, id.data, tipo, direccionUte));
      if (!datos) return reply.code(404).send({ error: SIN_TIPO });
      return { pestanaInicial, rechazoCalidad, ...datos };
    },
  );
}
