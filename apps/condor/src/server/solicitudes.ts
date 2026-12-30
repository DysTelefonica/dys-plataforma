import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { ZodError } from "zod";
import type { Me } from "../shared/me.js";
import {
  type BandejaSolicitud,
  type ConsultaSolicitudes,
  type ContadoresSolicitudes,
  consultaSolicitudesSchema,
  type DetalleSolicitud,
  type FilaSolicitud,
  paramsIdSolicitudSchema,
  type RespuestaEstados,
  type RespuestaSolicitudes,
  TIPOS_SOLICITUD,
  type TipoSolicitud,
} from "../shared/solicitudes.js";
import type { Database } from "./db.js";

export const SIN_BD =
  "La consulta no está disponible temporalmente porque no hay conexión con la base de datos.";

export type IdentidadConsulta = {
  rol: Me["rol"];
  usuarioId: string;
};

const ID_TECNICO_ESTADO = 3;
const ID_APROBADA_ESTADO = 8;

/** Lowercase and accent-folded SQL expression preserving `ñ` (accent-insensitive matching). */
export const plegar = (texto: RawBuilder<unknown>) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;

/** Accent- and case-insensitive substring match using `strpos` (no LIKE wildcard injection). */
export const contiene = (columna: RawBuilder<unknown>, valor: string) =>
  sql<SqlBool>`strpos(${plegar(sql`coalesce(${columna}::text, '')`)}, ${plegar(sql`${valor}::text`)}) > 0`;

export const errorDeConsulta = (error: ZodError): string =>
  `Parámetros no válidos: ${[...new Set(error.issues.map((i) => i.path.join(".") || "consulta"))].join(", ")}.`;

function palabrasDe(texto: string | undefined): string[] {
  return (texto ?? "").split(/\s+/).filter(Boolean).slice(0, 10);
}

function idUsuarioNumerico(usuarioId: string): number | null {
  if (!/^\d+$/.test(usuarioId)) return null;
  const n = Number(usuarioId);
  return Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

/** Restricts visible rows for Técnico to expedientes where the user is a responsable. */
function alcanceSql(identidad: IdentidadConsulta): RawBuilder<SqlBool> {
  if (identidad.rol !== "tecnico") return sql<SqlBool>`TRUE`;
  const idUsuario = idUsuarioNumerico(identidad.usuarioId);
  if (idUsuario === null) return sql<SqlBool>`FALSE`;
  return sql<SqlBool>`EXISTS (
    SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables er
    WHERE er.idexpediente = s.idexpediente AND er.idusuario = ${idUsuario}
  )`;
}

function condicionBandeja(bandeja: BandejaSolicitud, rol: Me["rol"]): RawBuilder<SqlBool> {
  switch (bandeja) {
    case "pendientes":
      return rol === "tecnico"
        ? sql<SqlBool>`s.idestadointerno = ${ID_TECNICO_ESTADO}`
        : sql<SqlBool>`s.idestadointerno NOT IN (${ID_TECNICO_ESTADO}, ${ID_APROBADA_ESTADO})`;
    case "calidad":
      return sql<SqlBool>`s.idestadointerno IN (2, 5)`;
    case "desarrollo":
      return sql<SqlBool>`s.idestadointerno IN (3, 4)`;
    case "todas":
      return sql<SqlBool>`TRUE`;
  }
}

function condicionesFiltro(
  consulta: ConsultaSolicitudes,
  identidad: IdentidadConsulta,
): RawBuilder<SqlBool>[] {
  const condiciones: RawBuilder<SqlBool>[] = [
    alcanceSql(identidad),
    condicionBandeja(consulta.bandeja, identidad.rol),
  ];
  if (consulta.soloAbiertas) {
    condiciones.push(
      sql<SqlBool>`NOT EXISTS (
        SELECT 1 FROM condor_legacy.tbestados est_f
        WHERE est_f.idestado = s.idestadointerno AND est_f.esestadofinal = -1
      )`,
    );
  }
  if (consulta.tipos && consulta.tipos.length > 0) {
    condiciones.push(sql<SqlBool>`s.tiposolicitud = ANY(${consulta.tipos}::text[])`);
  }
  if (consulta.estado !== undefined) {
    condiciones.push(sql<SqlBool>`s.idestadointerno = ${consulta.estado}`);
  }
  for (const palabra of palabrasDe(consulta.q)) {
    condiciones.push(
      sql<SqlBool>`(
        ${contiene(sql`s.codigosolicitud`, palabra)}
        OR ${contiene(sql`e.nemotecnico`, palabra)}
        OR ${contiene(sql`e.codexp`, palabra)}
      )`,
    );
  }
  return condiciones;
}

const DESDE = sql`condor_legacy.tbsolicitudes s
  LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = s.idexpediente
  LEFT JOIN condor_legacy.tbestados est ON est.idestado = s.idestadointerno`;

/** Title (asunto/propuesta) from each type-specific table, falling back to expediente title. */
const SEL_TITULO = sql`CASE s.tiposolicitud
  WHEN 'PC' THEN COALESCE(
    NULLIF(btrim((SELECT pc.descripcionpropuestacambio FROM condor_legacy.tbdatospc pc WHERE pc.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT pc.objetocontrato FROM condor_legacy.tbdatospc pc WHERE pc.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT pc.descripcionmaterialafectado FROM condor_legacy.tbdatospc pc WHERE pc.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim(e.titulo), '')
  )
  WHEN 'PC_SUB' THEN COALESCE(
    NULLIF(btrim((SELECT ps.descripcionpropuestacambio FROM condor_legacy.tbdatospcsub ps WHERE ps.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT ps.objetocontrato FROM condor_legacy.tbdatospcsub ps WHERE ps.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT ps.descripcionmaterialafectado FROM condor_legacy.tbdatospcsub ps WHERE ps.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim(e.titulo), '')
  )
  WHEN 'CD_CA' THEN COALESCE(
    NULLIF(btrim((SELECT c.causanc FROM condor_legacy.tbdatoscdca c WHERE c.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT c.descripcionimpactonc FROM condor_legacy.tbdatoscdca c WHERE c.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT c.identificacionmaterial FROM condor_legacy.tbdatoscdca c WHERE c.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim(e.titulo), '')
  )
  ELSE COALESCE(
    NULLIF(btrim((SELECT cs.causanc FROM condor_legacy.tbdatoscdcasub cs WHERE cs.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT cs.descripcionimpactonc FROM condor_legacy.tbdatoscdcasub cs WHERE cs.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim((SELECT cs.identificacionmaterial FROM condor_legacy.tbdatoscdcasub cs WHERE cs.idsolicitud = s.idsolicitud LIMIT 1)), ''),
    NULLIF(btrim(e.titulo), '')
  )
END`;

const SEL_SUMINISTRADOR = sql`(
  SELECT sm.nombre
  FROM expedientes_legacy.tbexpedientessuministradores es
  JOIN expedientes_legacy.tbsuministradores sm ON sm.idsuministrador = es.idsuministrador
  WHERE es.idexpediente = s.idexpediente
  ORDER BY es.idexpedientesuministrador ASC
  LIMIT 1
)`;

const SEL_RESP_TECNICO = sql`COALESCE(
  (SELECT u.nombre
   FROM expedientes_legacy.tbexpedientesresponsables er
   JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = er.idusuario
   WHERE er.idexpediente = s.idexpediente
     AND lower(coalesce(er.esjefeproyecto, '')) = 'sí'
   ORDER BY er.idexpedienteresponsable ASC
   LIMIT 1),
  (SELECT u.nombre
   FROM expedientes_legacy.tbexpedientesresponsables er
   JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = er.idusuario
   WHERE er.idexpediente = s.idexpediente
   ORDER BY er.idexpedienteresponsable ASC
   LIMIT 1)
)`;

const SEL_RESP_CALIDAD = sql`(
  SELECT u.nombre
  FROM lanzadera_legacy.tbusuariosaplicaciones u
  WHERE u.id = e.idresponsablecalidad
  LIMIT 1
)`;

const SEL_DIAS = sql`GREATEST(0, COALESCE(
  (SELECT (CURRENT_DATE - MAX(l.fechatransicion)::date)::int
   FROM condor_legacy.tblogestados l
   WHERE l.idsolicitud = s.idsolicitud AND l.idestadonuevo = s.idestadointerno),
  (CURRENT_DATE - COALESCE(s.fechamodificacion, s.fechacreacion)::date)::int
))::int`;

type FilaDbSolicitud = {
  id: number;
  codigo: string;
  tipo: string;
  id_estado: number;
  estado_nombre: string;
  id_expediente: number;
  cod_expediente: string | null;
  nemotecnico: string | null;
  titulo: string | null;
  suministrador: string | null;
  responsable_tecnico: string | null;
  responsable_calidad: string | null;
  dias: number | null;
  fecha_creacion: string | null;
};

const SEL_CAMPOS_LISTADO = sql`
  s.idsolicitud::int AS id,
  s.codigosolicitud::text AS codigo,
  s.tiposolicitud::text AS tipo,
  s.idestadointerno::int AS id_estado,
  coalesce(est.nombreestado, '')::text AS estado_nombre,
  s.idexpediente::int AS id_expediente,
  nullif(btrim(e.codexp), '') AS cod_expediente,
  nullif(btrim(e.nemotecnico), '') AS nemotecnico,
  ${SEL_TITULO} AS titulo,
  ${SEL_SUMINISTRADOR} AS suministrador,
  ${SEL_RESP_TECNICO} AS responsable_tecnico,
  ${SEL_RESP_CALIDAD} AS responsable_calidad,
  ${SEL_DIAS} AS dias,
  to_char(s.fechacreacion, 'YYYY-MM-DD') AS fecha_creacion`;

function mapearFila(fila: FilaDbSolicitud): FilaSolicitud {
  return {
    id: Number(fila.id),
    codigo: fila.codigo,
    tipo: fila.tipo as TipoSolicitud,
    idEstado: Number(fila.id_estado),
    estadoNombre: fila.estado_nombre,
    idExpediente: Number(fila.id_expediente),
    codExpediente: fila.cod_expediente,
    nemotecnico: fila.nemotecnico,
    titulo: fila.titulo,
    suministrador: fila.suministrador,
    responsableTecnico: fila.responsable_tecnico,
    responsableCalidad: fila.responsable_calidad,
    dias: fila.dias === null ? null : Number(fila.dias),
    fechaCreacion: fila.fecha_creacion,
  };
}

/** Builds the paginated listing query shared by `/api/solicitudes` and Excel export. */
export function construirConsultaListado(
  consulta: ConsultaSolicitudes,
  identidad: IdentidadConsulta,
): RawBuilder<FilaDbSolicitud> {
  const condiciones = condicionesFiltro(consulta, identidad);
  const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;
  const offset = (consulta.pagina - 1) * consulta.porPagina;
  return sql<FilaDbSolicitud>`SELECT ${SEL_CAMPOS_LISTADO}
    FROM ${DESDE}
    ${donde}
    ORDER BY s.fechacreacion DESC, s.idsolicitud DESC
    LIMIT ${consulta.porPagina} OFFSET ${offset}`;
}

export function construirConteoListado(
  consulta: ConsultaSolicitudes,
  identidad: IdentidadConsulta,
): RawBuilder<{ total: number }> {
  const condiciones = condicionesFiltro(consulta, identidad);
  const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;
  return sql<{ total: number }>`SELECT count(*)::int AS total FROM ${DESDE} ${donde}`;
}

export function construirConsultaExportacion(
  consulta: ConsultaSolicitudes,
  identidad: IdentidadConsulta,
  limite: number,
): RawBuilder<FilaDbSolicitud> {
  const condiciones = condicionesFiltro(consulta, identidad);
  const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;
  return sql<FilaDbSolicitud>`SELECT ${SEL_CAMPOS_LISTADO}
    FROM ${DESDE}
    ${donde}
    ORDER BY s.fechacreacion DESC, s.idsolicitud DESC
    LIMIT ${limite}`;
}

export function mapearFilaExportacion(fila: FilaDbSolicitud) {
  return {
    c0: fila.codigo,
    c1: fila.tipo,
    c2: Number(fila.id_estado),
    c3: fila.estado_nombre,
    c4: fila.cod_expediente ?? "",
    c5: fila.nemotecnico ?? "",
    c6: fila.titulo ?? "",
    c7: fila.suministrador ?? "",
    c8: fila.responsable_tecnico ?? "",
    c9: fila.responsable_calidad ?? "",
    c10: fila.dias === null ? null : Number(fila.dias),
    c11: fila.fecha_creacion ?? "",
  };
}

export function exportarFilas(listado: FilaDbSolicitud[]) {
  return listado.map(mapearFilaExportacion);
}

export function mapearFilas(listado: FilaDbSolicitud[]): FilaSolicitud[] {
  return listado.map(mapearFila);
}

export async function consultarContadores(
  db: Kysely<Database>,
  identidad: IdentidadConsulta,
): Promise<ContadoresSolicitudes> {
  const alcance = alcanceSql(identidad);
  const pendientes = condicionBandeja("pendientes", identidad.rol);
  const calidad = condicionBandeja("calidad", identidad.rol);
  const desarrollo = condicionBandeja("desarrollo", identidad.rol);

  const [bandejasRes, tiposRes, peticionesRes] = await Promise.all([
    sql<{ pendientes: number; calidad: number; desarrollo: number }>`SELECT
      count(*) FILTER (WHERE ${pendientes})::int AS pendientes,
      count(*) FILTER (WHERE ${calidad})::int AS calidad,
      count(*) FILTER (WHERE ${desarrollo})::int AS desarrollo
      FROM condor_legacy.tbsolicitudes s
      WHERE ${alcance}`.execute(db),
    sql<{ tipo: string; n: number }>`SELECT s.tiposolicitud::text AS tipo, count(*)::int AS n
      FROM condor_legacy.tbsolicitudes s
      WHERE ${alcance}
      GROUP BY s.tiposolicitud`.execute(db),
    identidad.rol === "tecnico"
      ? Promise.resolve({ rows: [{ n: 0 }] })
      : sql<{ n: number }>`SELECT count(*)::int AS n
          FROM condor_legacy.tbpeticionessub
          WHERE idsolicitud IS NULL`.execute(db),
  ]);

  const totalPorTipo: Record<string, number> = Object.fromEntries(
    TIPOS_SOLICITUD.map((tipo) => [tipo, 0]),
  );
  for (const row of tiposRes.rows) {
    if ((TIPOS_SOLICITUD as readonly string[]).includes(row.tipo)) {
      totalPorTipo[row.tipo] = Number(row.n);
    }
  }

  return {
    pendientesMiPerfil: Number(bandejasRes.rows[0]?.pendientes ?? 0),
    enRevisionCalidadRac: Number(bandejasRes.rows[0]?.calidad ?? 0),
    enDesarrolloModificacion: Number(bandejasRes.rows[0]?.desarrollo ?? 0),
    peticionesSub: Number(peticionesRes.rows[0]?.n ?? 0),
    totalPorTipo,
  };
}

type FilaDbDetalle = FilaDbSolicitud & {
  estado_descripcion: string | null;
  estado_inicial: number;
  estado_final: number;
  estado_orden: number | null;
  exp_id: number;
  exp_titulo: string | null;
  exp_pecal: string | null;
  rev_estado: string;
  rev_comentarios: string | null;
  fecha_modificacion: string | null;
  adjuntos_total: number;
  adjuntos_etapas: number;
  nc_id: number | null;
  nc_codigo: string | null;
  motivo_rechazo: string | null;
};

function resumenDetalle(estadoId: number, motivo: string | null): string {
  switch (estadoId) {
    case 1:
      return "Pre-registro: pendiente de completar los datos generales y pasar a Registro.";
    case 2:
      return "Registro: pendiente de revisión inicial de Calidad y asignación al Técnico.";
    case 3:
      return "Desarrollo técnico: pendiente de completar propuesta e impacto y enviar a Calidad.";
    case 4:
      return "Modificación: pendiente de subsanar los motivos de rechazo técnico.";
    case 5:
      return "Validación: pendiente de revisión y dictamen del RAC.";
    case 6:
      return "Revisión: pendiente de la revisión de Calidad.";
    case 7:
      return "Formalización: pendiente de la decisión final y cierre firmado.";
    case 8:
      return "Aprobada: solicitud cerrada; consulte la ficha completa en la próxima fase.";
    case 9:
      return motivo
        ? `Rechazada: ${motivo}`
        : "Rechazada: consulta en solo lectura hasta deshacer el rechazo.";
    default:
      return "Consulte el detalle completo en la ficha de la solicitud.";
  }
}

export function registrarSolicitudes(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/estados", async (_request, reply): Promise<RespuestaEstados> => {
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const { rows } = await sql<{
      id: number;
      nombre: string;
      descripcion: string | null;
      inicial: number;
      final: number;
      orden: number | null;
    }>`SELECT idestado::int AS id,
        nombreestado::text AS nombre,
        nullif(btrim(descripcion), '') AS descripcion,
        coalesce(esestadoinicial, 0)::int AS inicial,
        coalesce(esestadofinal, 0)::int AS final,
        orden::int AS orden
      FROM condor_legacy.tbestados
      ORDER BY coalesce(orden, idestado), idestado`.execute(db);
    return {
      estados: rows.map((r) => ({
        id: Number(r.id),
        nombre: r.nombre,
        descripcion: r.descripcion,
        esInicial: Number(r.inicial) === -1,
        esFinal: Number(r.final) === -1,
        orden: r.orden === null ? null : Number(r.orden),
      })),
    };
  });

  app.get("/api/solicitudes", async (request, reply): Promise<RespuestaSolicitudes> => {
    const parsed = consultaSolicitudesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const identidad = request.identidad;
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");

    const consulta = parsed.data;
    const actual: IdentidadConsulta = { rol: identidad.rol, usuarioId: identidad.usuarioId };
    const [conteoRes, listadoRes, contadores] = await Promise.all([
      construirConteoListado(consulta, actual).execute(db),
      construirConsultaListado(consulta, actual).execute(db),
      consultarContadores(db, actual),
    ]);

    return {
      filas: mapearFilas(listadoRes.rows),
      total: Number(conteoRes.rows[0]?.total ?? 0),
      pagina: consulta.pagina,
      porPagina: consulta.porPagina,
      contadores,
    };
  });

  app.get("/api/solicitudes/:id", async (request, reply): Promise<DetalleSolicitud> => {
    const parsed = paramsIdSolicitudSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const identidad = request.identidad;
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");

    const actual: IdentidadConsulta = { rol: identidad.rol, usuarioId: identidad.usuarioId };
    const { rows } = await sql<FilaDbDetalle>`SELECT ${SEL_CAMPOS_LISTADO},
      est.descripcion::text AS estado_descripcion,
      coalesce(est.esestadoinicial, 0)::int AS estado_inicial,
      coalesce(est.esestadofinal, 0)::int AS estado_final,
      est.orden::int AS estado_orden,
      e.idexpediente::int AS exp_id,
      nullif(btrim(e.titulo), '') AS exp_titulo,
      nullif(btrim(e.pecal), '') AS exp_pecal,
      s.revisioncalidadestado::text AS rev_estado,
      nullif(btrim(s.revisioncalidadcomentarios), '') AS rev_comentarios,
      to_char(s.fechamodificacion, 'YYYY-MM-DD') AS fecha_modificacion,
      (SELECT count(*)::int FROM condor_legacy.tbadjuntos a WHERE a.idsolicitud = s.idsolicitud) AS adjuntos_total,
      (SELECT count(DISTINCT a.etapawf)::int FROM condor_legacy.tbadjuntos a WHERE a.idsolicitud = s.idsolicitud) AS adjuntos_etapas,
      s.idncasociada::int AS nc_id,
      (SELECT nullif(btrim(nc.codigonoconformidad), '')
       FROM noconformidades_legacy.tbnoconformidades nc
       WHERE nc.idnoconformidad = s.idncasociada LIMIT 1) AS nc_codigo,
      (SELECT nullif(btrim(c.motivo), '')
       FROM condor_legacy.tbcancelaciones c
       WHERE c.idsolicitud = s.idsolicitud
       ORDER BY c.idcancelacion DESC LIMIT 1) AS motivo_rechazo
      FROM ${DESDE}
      WHERE s.idsolicitud = ${parsed.data.id} AND ${alcanceSql(actual)}
      LIMIT 1`.execute(db);

    const fila = rows[0];
    if (!fila) return reply.code(404).send({ error: "No se ha encontrado la solicitud." });

    return {
      id: Number(fila.id),
      codigo: fila.codigo,
      tipo: fila.tipo as TipoSolicitud,
      estado: {
        id: Number(fila.id_estado),
        nombre: fila.estado_nombre,
        descripcion: fila.estado_descripcion,
        esInicial: Number(fila.estado_inicial) === -1,
        esFinal: Number(fila.estado_final) === -1,
        orden: fila.estado_orden === null ? null : Number(fila.estado_orden),
      },
      titulo: fila.titulo,
      expediente: {
        id: Number(fila.exp_id ?? fila.id_expediente),
        codExpediente: fila.cod_expediente,
        nemotecnico: fila.nemotecnico,
        titulo: fila.exp_titulo,
        pecal: fila.exp_pecal,
      },
      suministrador: fila.suministrador,
      responsableTecnico: fila.responsable_tecnico,
      responsableCalidad: fila.responsable_calidad,
      adjuntos: {
        total: Number(fila.adjuntos_total ?? 0),
        etapas: Number(fila.adjuntos_etapas ?? 0),
      },
      ncAsociada: fila.nc_id === null ? null : { id: Number(fila.nc_id), codigo: fila.nc_codigo },
      diasEnEstado: fila.dias === null ? null : Number(fila.dias),
      fechaCreacion: fila.fecha_creacion,
      fechaModificacion: fila.fecha_modificacion,
      revisionCalidad: {
        estado: String(fila.rev_estado ?? "PENDIENTE"),
        comentarios: fila.rev_comentarios,
      },
      resumen: resumenDetalle(Number(fila.id_estado), fila.motivo_rechazo),
    };
  });
}
