import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { ResumenSolicitud } from "../shared/solicitud.js";
import { NOMBRE_TIPO, numero } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import { RESPONSABLE_CALIDAD, RESPONSABLE_TECNICO, SIN_BD } from "./solicitudes.js";

export const ID_NO_VALIDO = "El número de solicitud no es válido.";
export const NO_ENCONTRADA = "No se ha encontrado la solicitud.";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
export const DESARROLLO_TECNICO = 3;
export const MODIFICACION = 4;
export const RECHAZADA = 9;

/** Suppliers of the expediente `e` with that role. The same one can have both roles. */
export const suministradores = (papel: "contratistaprincipal" | "subcontratista") =>
  sql`ARRAY(SELECT coalesce(nullif(su.nemotecnico, ''), su.nombre)
    FROM expedientes_legacy.tbexpedientessuministradores es
    JOIN expedientes_legacy.tbsuministradores su ON su.idsuministrador = es.idsuministrador
    WHERE es.idexpediente = e.idexpediente AND lower(${sql.ref(`es.${papel}`)}) = 'sí'
      AND coalesce(nullif(su.nemotecnico, ''), su.nombre) <> ''
    ORDER BY es.idexpedientesuministrador)`;

/** In Modificación, the stored review; in Desarrollo Técnico, only an active rejection. */
const DECISION_CALIDAD = sql`CASE s.idestadointerno
  WHEN ${MODIFICACION} THEN CASE upper(s.revisioncalidadestado)
    WHEN 'RECHAZADO' THEN 'RECHAZADO PTE REVISIÓN CAMBIOS'
    WHEN '' THEN 'PENDIENTE'
    ELSE upper(s.revisioncalidadestado) END
  WHEN ${DESARROLLO_TECNICO} THEN (SELECT 'RECHAZADO' WHERE EXISTS (
    SELECT 1 FROM condor_legacy.tbrechazos r
    WHERE r.idsolicitud = s.idsolicitud AND r.esactivo = -1))
  END`;

async function leerResumen(
  db: Kysely<Database>,
  id: number,
): Promise<ResumenSolicitud | undefined> {
  // As in the Access, it does not open without its expediente, but it does with an unknown state.
  const { rows } = await sql<Omit<ResumenSolicitud, "tipoNombre">>`SELECT s.idsolicitud AS id,
      s.codigosolicitud AS codigo, s.tiposolicitud AS tipo, est.nombreestado AS estado,
      to_char(s.fechacreacion, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaCreacion",
      s.usuariocreacion AS "creadaPor",
      ${DECISION_CALIDAD} AS "decisionCalidad",
      CASE WHEN s.idncasociada > 0 THEN json_build_object('id', s.idncasociada, 'codigo',
        (SELECT nc.codigonoconformidad FROM noconformidades_legacy.tbnoconformidades nc
          WHERE nc.idnoconformidad = s.idncasociada)) END AS "ncAsociada",
      e.codexp AS "codigoExpediente", e.nemotecnico,
      ${suministradores("contratistaprincipal")} AS contratistas,
      ${suministradores("subcontratista")} AS subsuministradores,
      ${RESPONSABLE_TECNICO} AS "responsableTecnico",
      ${RESPONSABLE_CALIDAD} AS "responsableCalidad",
      s.idestadointerno = ${RECHAZADA} AS rechazada,
      (SELECT json_build_object(
          'fecha', to_char(c.fechacancelacion, 'YYYY-MM-DD"T"HH24:MI:SS'),
          'usuario', c.usuariocancelacion, 'motivo', btrim(c.motivo))
        FROM condor_legacy.tbcancelaciones c
        WHERE s.idestadointerno = ${RECHAZADA} AND c.idsolicitud = s.idsolicitud
          AND c.fecharehabilitacion IS NULL
        ORDER BY c.idcancelacion DESC LIMIT 1) AS rechazo,
      (SELECT min(p.idpeticionsub) FROM condor_legacy.tbpeticionessub p
        WHERE p.idsolicitud = s.idsolicitud) AS "idPeticion"
    FROM condor_legacy.tbsolicitudes s
    JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = s.idexpediente
    LEFT JOIN condor_legacy.tbestados est ON est.idestado = s.idestadointerno
    WHERE s.idsolicitud = ${id}`.execute(db);
  const fila = rows[0];
  return fila && { ...fila, tipoNombre: NOMBRE_TIPO[fila.tipo] ?? fila.tipo };
}

/** `GET /api/solicitudes/:id`: every Condor role reads any solicitud; only the listing is limited for a Técnico. */
export function registrarSolicitud(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>("/api/solicitudes/:id", async ({ params }, reply) => {
    const id = numero.safeParse(params.id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const resumen = await leerResumen(db, id.data);
    return resumen ?? reply.code(404).send({ error: NO_ENCONTRADA });
  });
}
