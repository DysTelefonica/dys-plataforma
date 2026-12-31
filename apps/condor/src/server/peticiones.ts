import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ZodError } from "zod";
import {
  type ConsultaPeticiones,
  consultaPeticionesSchema,
  type FilaPeticion,
  type RespuestaPeticiones,
} from "../shared/peticiones.js";
import type { Database } from "./db.js";
import { conCalidad, errorDeConsulta, RESPONSABLE_CALIDAD } from "./solicitudes.js";

const SIN_BD = "Ahora no se pueden consultar las peticiones porque no hay base de datos.";

/** If only the dates are wrong, the notice of the Access; otherwise, the names of the parameters. */
function errorDePeticiones(error: ZodError): string {
  const soloFechas = error.issues.every(({ path }) => /^fecha/.test(String(path[0])));
  return (soloFechas && error.issues[0]?.message) || errorDeConsulta(error);
}

function condiciones(consulta: ConsultaPeticiones): RawBuilder<unknown>[] {
  const { subsuministrador, expediente, fechaDesde, fechaHasta, resultado } = consulta;
  const lista = [sql`true`];
  if (subsuministrador) lista.push(sql`p.idsuministrador = ${subsuministrador}`);
  if (expediente) lista.push(sql`p.idexpediente = ${expediente}`);
  if (fechaDesde) lista.push(sql`p.fechacreacion >= ${fechaDesde}::date`);
  if (fechaHasta) lista.push(sql`p.fechacreacion < ${fechaHasta}::date + 1`);
  if (resultado) lista.push(sql`upper(p.resultadoevaluacion) = ${resultado}`);
  if (consulta.vinculacion === "VINCULADA") lista.push(sql`p.idsolicitud IS NOT NULL`);
  if (consulta.vinculacion === "PENDIENTE") lista.push(sql`p.idsolicitud IS NULL`);
  if (consulta.responsableCalidad) lista.push(conCalidad(String(consulta.responsableCalidad)));
  return lista;
}

/** Left joins, as in the Access: a petition is listed even if its expediente or supplier is missing. */
const PETICIONES = sql`FROM condor_legacy.tbpeticionessub p
  LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = p.idexpediente
  LEFT JOIN expedientes_legacy.tbsuministradores su ON su.idsuministrador = p.idsuministrador`;

/** Nemotécnico of the supplier or, if blank, its name. */
const SUBSUMINISTRADOR = sql`coalesce(nullif(btrim(su.nemotecnico), ''), nullif(btrim(su.nombre), ''))`;

async function listar(
  db: Kysely<Database>,
  consulta: ConsultaPeticiones,
): Promise<RespuestaPeticiones> {
  const desde = sql`${PETICIONES} WHERE ${sql.join(condiciones(consulta), sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<FilaPeticion>`SELECT p.idpeticionsub AS id, e.codexp AS "codigoExpediente", e.nemotecnico,
        ${SUBSUMINISTRADOR} AS subsuministrador, p.tipopeticion AS tipo,
        p.resultadoevaluacion AS resultado, p.idsolicitud AS "idSolicitud",
        ${RESPONSABLE_CALIDAD} AS "responsableCalidad",
        to_char(p.fechacreacion, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaCreacion"
      ${desde}
      ORDER BY p.fechacreacion DESC, p.idpeticionsub DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return { filas: listado.rows, total: conteo.rows[0]?.total ?? 0 };
}

/** `GET /api/peticiones`: every Condor role sees all of them, also a Técnico. */
export function registrarPeticiones(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/peticiones", async ({ query }, reply) => {
    const consulta = consultaPeticionesSchema.safeParse(query);
    if (!consulta.success)
      return reply.code(400).send({ error: errorDePeticiones(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listar(db, consulta.data);
  });
}
