import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { ResumenSolicitud } from "../shared/solicitud.js";
import { NOMBRE_TIPO, numero } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import { leerCambios } from "./rechazo.js";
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

/** `RechazoRepositorio.bas:21` and `:68`; the Access leaves ties undefined, here the last one recorded wins. */
const ULTIMO = sql`ORDER BY r.fecharechazo DESC NULLS LAST, r.idrechazo DESC LIMIT 1`;
const CON_RECHAZO = sql`upper(s.revisioncalidadestado) = 'RECHAZADO'`;

/** `frmGestionSolicitud.cls:577`, offered at `WorkflowServicio.cls:202` and `:3136`, only in that state. */
const MOTIVO_RECHAZO = sql`CASE WHEN s.idestadointerno = ${DESARROLLO_TECNICO} THEN coalesce(
  (SELECT coalesce(r.comentarios, '') FROM condor_legacy.tbrechazos r
    WHERE r.idsolicitud = s.idsolicitud AND r.esactivo = -1 ${ULTIMO}),
  CASE WHEN ${CON_RECHAZO} THEN coalesce(s.revisioncalidadcomentarios, '') END) END`;

type DatosRechazo = {
  enCorreccion: boolean;
  trasDesarrollo: boolean;
  cambiosTecnico: string | null;
};
const DATOS_RECHAZO = sql`
  (s.idestadointerno = ${DESARROLLO_TECNICO} AND ${CON_RECHAZO}) AS "enCorreccion",
  coalesce(est.orden > (SELECT d.orden FROM condor_legacy.tbestados d
    WHERE d.idestado = ${DESARROLLO_TECNICO}), false) AS "trasDesarrollo",
  (SELECT r.cambiostecnico FROM condor_legacy.tbrechazos r
    WHERE r.idsolicitud = s.idsolicitud ${ULTIMO}) AS "cambiosTecnico"`;

/** As in the Access, it does not open without its expediente, but it does with an unknown state. */
const desdeSolicitud = (id: number) => sql`FROM condor_legacy.tbsolicitudes s
  JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = s.idexpediente
  LEFT JOIN condor_legacy.tbestados est ON est.idestado = s.idestadointerno
  WHERE s.idsolicitud = ${id}`;

/**
 * When the Access opens the window (`WorkflowServicio.cls:205`, `:231` and `:478`), whatever the profile. Also with
 * an unreadable record in Desarrollo Técnico, which the Access hides, so that somebody finds out.
 */
function ofrecerCambios(datos: DatosRechazo) {
  const { hayCambios, cambios } = leerCambios(datos.cambiosTecnico);
  const ofrecidos =
    datos.trasDesarrollo || (datos.enCorreccion && (hayCambios || cambios.ilegible));
  return { ofrecidos, cambios: ofrecidos ? cambios : leerCambios(null).cambios };
}

type FilaResumen = Omit<ResumenSolicitud, "tipoNombre" | "verCambiosRechazo"> & DatosRechazo;

async function leerResumen(
  db: Kysely<Database>,
  id: number,
): Promise<ResumenSolicitud | undefined> {
  const { rows } = await sql<FilaResumen>`SELECT s.idsolicitud AS id,
      s.codigosolicitud AS codigo, s.tiposolicitud AS tipo, est.nombreestado AS estado,
      to_char(s.fechacreacion, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaCreacion",
      s.usuariocreacion AS "creadaPor",
      ${DECISION_CALIDAD} AS "decisionCalidad", ${MOTIVO_RECHAZO} AS "motivoRechazo",
      ${DATOS_RECHAZO},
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
    ${desdeSolicitud(id)}`.execute(db);
  if (!rows[0]) return undefined;
  const { enCorreccion, trasDesarrollo, cambiosTecnico, ...fila } = rows[0];
  const { ofrecidos } = ofrecerCambios({ enCorreccion, trasDesarrollo, cambiosTecnico });
  const tipoNombre = NOMBRE_TIPO[fila.tipo] ?? fila.tipo;
  return { ...fila, tipoNombre, verCambiosRechazo: ofrecidos };
}

/** `GET /api/solicitudes/:id` and its `/cambios-rechazo`: every Condor role reads any solicitud; only the listing is limited for a Técnico. */
export function registrarSolicitud(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>("/api/solicitudes/:id", async ({ params }, reply) => {
    const id = numero.safeParse(params.id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const resumen = await leerResumen(db, id.data);
    return resumen ?? reply.code(404).send({ error: NO_ENCONTRADA });
  });
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/cambios-rechazo",
    async ({ params }, reply) => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const { rows } = await sql<DatosRechazo>`SELECT ${DATOS_RECHAZO}
        ${desdeSolicitud(id.data)}`.execute(db);
      if (!rows[0]) return reply.code(404).send({ error: NO_ENCONTRADA });
      return ofrecerCambios(rows[0]).cambios;
    },
  );
}
