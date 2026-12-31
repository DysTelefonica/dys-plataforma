import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type ConsultaExpedientes,
  consultaExpedientesSchema,
  type FilaExpediente,
  type RespuestaExpedientes,
} from "../shared/expedientes.js";
import type { Database } from "./db.js";
import {
  CON_PECAL,
  conCalidad,
  conTexto,
  ES_JEFE_PROYECTO,
  errorDeConsulta,
  RESPONSABLE_TECNICO,
} from "./solicitudes.js";

const SIN_BD = "Ahora no se pueden consultar los expedientes porque no hay base de datos.";
const SOLO_ADMINISTRADOR =
  "La consulta de expedientes solo está disponible para el perfil Administrador.";

/** RAC of the expediente `e`; with several, the one with the lowest id (D-CON-32). */
const RAC = sql`(SELECT ra.rac
  FROM expedientes_legacy.tbexpedientesracs er
  JOIN expedientes_legacy.tbracs ra ON ra.idrac = er.idrac
  WHERE er.idexpediente = e.idexpediente
  ORDER BY ra.idrac LIMIT 1)`;

function condiciones(consulta: ConsultaExpedientes): RawBuilder<unknown>[] {
  const { q, responsableCalidad, jefeProyecto } = consulta;
  const lista = [CON_PECAL, ...conTexto(q, sql`e.nemotecnico, e.codexp`)];
  if (responsableCalidad) lista.push(conCalidad(String(responsableCalidad)));
  if (jefeProyecto) {
    lista.push(sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
      WHERE r.idexpediente = e.idexpediente AND r.idusuario = ${jefeProyecto}
        AND ${ES_JEFE_PROYECTO})`);
  }
  return lista;
}

/** Search of `frmBuscarExpediente` (`ExpedienteServicio.cls:17` at 26be0a2). */
async function listar(
  db: Kysely<Database>,
  consulta: ConsultaExpedientes,
): Promise<RespuestaExpedientes> {
  const desde = sql`FROM expedientes_legacy.tbexpedientes e
    WHERE ${sql.join(condiciones(consulta), sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<FilaExpediente>`SELECT e.idexpediente AS id, e.codexp AS codigo, e.nemotecnico,
        to_char(e.fechainiciocontrato, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaInicio",
        to_char(e.fechafincontrato, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaFin",
        ${RESPONSABLE_TECNICO} AS "responsableTecnico", ${RAC} AS rac
      ${desde}
      ORDER BY e.idexpediente DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return { filas: listado.rows, total: conteo.rows[0]?.total ?? 0 };
}

/** `GET /api/expedientes`: only for an Administrador, the only profile that can open this search in the Access. */
export function registrarExpedientes(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/expedientes", async ({ identidad, query }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: SOLO_ADMINISTRADOR });
    const consulta = consultaExpedientesSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listar(db, consulta.data);
  });
}
