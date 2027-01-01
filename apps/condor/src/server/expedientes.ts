import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type ConsultaExpedientes,
  consultaExpedientesSchema,
  type FichaExpediente,
  type FilaExpediente,
  type RespuestaExpedientes,
} from "../shared/expedientes.js";
import { numero } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import { suministradores } from "./solicitud.js";
import {
  CON_PECAL,
  conCalidad,
  conTexto,
  ES_JEFE_PROYECTO,
  errorDeConsulta,
  RESPONSABLE_CALIDAD,
  RESPONSABLE_TECNICO,
} from "./solicitudes.js";

const SIN_BD = "Ahora no se pueden consultar los expedientes porque no hay base de datos.";
const SOLO_ADMINISTRADOR =
  "La consulta de expedientes solo está disponible para el perfil Administrador.";
const ID_NO_VALIDO = "El número de expediente no es válido.";
const NO_ENCONTRADO = "No se ha encontrado el expediente.";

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

/** The expediente `e` has some sub-supplier petition. */
const CON_PETICION = sql`EXISTS (SELECT 1 FROM condor_legacy.tbpeticionessub p
  WHERE p.idexpediente = e.idexpediente)`;

/** Record of `frmDetalleExpediente` (`frmDetalleExpediente.cls:55` at 26be0a2), if `visible`. */
async function leerFicha(
  db: Kysely<Database>,
  id: number,
  visible: RawBuilder<unknown>,
): Promise<FichaExpediente | undefined> {
  const { rows } = await sql<FichaExpediente>`SELECT e.idexpediente AS id, e.titulo, e.nemotecnico,
      e.codexp AS codigo, e.codexplargo AS "codigoLargo", e.codigoactividad AS "codigoActividad",
      ${suministradores("contratistaprincipal")} AS contratistas,
      ${suministradores("subcontratista")} AS subcontratistas,
      ${RESPONSABLE_CALIDAD} AS "responsableCalidad",
      ${RESPONSABLE_TECNICO} AS "responsableTecnico", ${RAC} AS rac,
      to_char(e.fechainiciocontrato, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaInicio",
      to_char(e.fechafincontrato, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaFin",
      to_char(e.fechafingarantia, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaFinGarantia"
    FROM expedientes_legacy.tbexpedientes e
    WHERE e.idexpediente = ${id} AND ${visible}`.execute(db);
  return rows[0];
}

/** `GET /api/expedientes`: only for an Administrador, the only profile that can open this search in the Access.
 * `GET /api/expedientes/:id`: with some petition; Administrador and Calidad, also with PECAL. Otherwise, as if it did not exist. */
export function registrarExpedientes(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/expedientes", async ({ identidad, query }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: SOLO_ADMINISTRADOR });
    const consulta = consultaExpedientesSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listar(db, consulta.data);
  });
  app.get<{ Params: { id: string } }>(
    "/api/expedientes/:id",
    async ({ identidad, params }, reply) => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const conPecal = identidad?.rol === "administrador" || identidad?.rol === "calidad";
      const visible = conPecal ? sql`(${CON_PECAL} OR ${CON_PETICION})` : CON_PETICION;
      const ficha = await leerFicha(db, id.data, visible);
      return ficha ?? reply.code(404).send({ error: NO_ENCONTRADO });
    },
  );
}
