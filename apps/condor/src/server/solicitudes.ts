import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ZodError } from "zod";
import {
  type ConsultaSolicitudes,
  consultaSolicitudesSchema,
  type FilaSolicitud,
  NOMBRE_TIPO,
  type Opcion,
  type OpcionesFiltros,
  type RespuestaSolicitudes,
} from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";

export const SIN_BD = "Ahora no se pueden consultar las solicitudes porque no hay base de datos.";
const SIN_FILTROS = "Los filtros avanzados no están disponibles para el perfil Técnico.";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const DESARROLLO_TECNICO = 3;
export const APROBADA = 8;
/** `IDAplicacion` of Condor in the Lanzadera permissions (`CONST_ID_APLICACION`). */
const ID_APLICACION = 23;

type Condicion = RawBuilder<unknown>;

export function errorDeConsulta({ issues }: ZodError): string {
  const nombres = issues.flatMap((i) =>
    i.code === "unrecognized_keys" ? i.keys : i.path.slice(0, 1),
  );
  return `Parámetros no válidos: ${[...new Set(nombres)].join(", ")}. Revíselos y vuelva a intentarlo.`;
}

/** Lower case without accents; `ñ` is kept. */
const plegar = (texto: Condicion) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;
/** Every word of `q` is in some of the fields. The words have no spaces, so none can match across two of them. */
export const conTexto = (q: string, campos: Condicion): Condicion[] =>
  q
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (palabra) =>
        sql`strpos(${plegar(sql`concat_ws(' ', ${campos})`)}, ${plegar(sql`${palabra}::text`)}) > 0`,
    );

export const CON_PECAL = sql`lower(e.pecal) = 'sí'`;
export const ES_JEFE_PROYECTO = sql`lower(r.esjefeproyecto) = 'sí'`;

/** Any responsable of the expediente, not only the project manager. */
const conResponsable = (usuario: string): Condicion =>
  sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
    WHERE r.idexpediente = e.idexpediente AND r.idusuario::text = ${usuario})`;
export const conCalidad = (usuario: string): Condicion =>
  sql`e.idresponsablecalidad::text = ${usuario}`;

/** A Técnico owns the expedientes where they are a responsable; other roles, those whose quality they manage. */
const propias = ({ rol, usuarioId }: Identidad): Condicion =>
  rol === "tecnico" ? conResponsable(usuarioId) : conCalidad(usuarioId);

function condiciones(consulta: ConsultaSolicitudes, identidad: Identidad): Condicion[] {
  const tecnico = identidad.rol === "tecnico";
  const lista: Condicion[] = [sql`true`];
  const { tipo, estado, responsableTecnico, responsableCalidad, suministrador } = consulta;
  // As in the Access, «solo mis» replaces both responsable filters and «solo pendientes» the state filter.
  if (tecnico || consulta.soloMias) {
    lista.push(propias(identidad));
  } else {
    if (responsableTecnico) lista.push(conResponsable(String(responsableTecnico)));
    if (responsableCalidad) lista.push(conCalidad(String(responsableCalidad)));
  }
  if (consulta.soloPendientes) {
    lista.push(
      tecnico
        ? sql`s.idestadointerno = ${DESARROLLO_TECNICO}`
        : sql`s.idestadointerno NOT IN (${DESARROLLO_TECNICO}, ${APROBADA})`,
    );
  } else if (estado) {
    lista.push(sql`s.idestadointerno IN (${sql.join(estado)})`);
  }
  if (tipo) lista.push(sql`s.tiposolicitud = ${tipo}`);
  if (suministrador) {
    lista.push(sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores es
      WHERE es.idexpediente = e.idexpediente AND es.idsuministrador = ${suministrador})`);
  }
  return [...lista, ...conTexto(consulta.q, sql`s.codigosolicitud, e.nemotecnico, e.codexp`)];
}

/** Project manager of the expediente `e`; with several, the one with the lowest user id. */
export const RESPONSABLE_TECNICO = sql`(SELECT u.nombre
  FROM expedientes_legacy.tbexpedientesresponsables r
  JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = r.idusuario
  WHERE r.idexpediente = e.idexpediente AND ${ES_JEFE_PROYECTO}
  ORDER BY u.id LIMIT 1)`;
/** Quality manager of the expediente `e`. */
export const RESPONSABLE_CALIDAD = sql`(SELECT u.nombre
  FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = e.idresponsablecalidad)`;

export async function listarSolicitudes(
  db: Kysely<Database>,
  consulta: ConsultaSolicitudes,
  identidad: Identidad,
): Promise<RespuestaSolicitudes> {
  // Inner joins, as in the Access: a request without a known state or expediente is not listed.
  const desde = sql`FROM condor_legacy.tbsolicitudes s
    JOIN condor_legacy.tbestados est ON est.idestado = s.idestadointerno
    JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = s.idexpediente
    WHERE ${sql.join(condiciones(consulta, identidad), sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<Omit<FilaSolicitud, "tipoNombre">>`SELECT s.idsolicitud AS id,
        s.idexpediente AS "idExpediente", est.nombreestado AS estado, s.tiposolicitud AS tipo,
        s.codigosolicitud AS codigo, e.nemotecnico,
        ${RESPONSABLE_TECNICO} AS "responsableTecnico",
        ${RESPONSABLE_CALIDAD} AS "responsableCalidad"
      ${desde}
      ORDER BY s.fechacreacion DESC, s.idsolicitud DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return {
    filas: listado.rows.map((f) => ({ ...f, tipoNombre: NOMBRE_TIPO[f.tipo] ?? f.tipo })),
    total: conteo.rows[0]?.total ?? 0,
  };
}

/** Active people with the Calidad permission in Condor; the email only joins and is never selected. */
export async function listarResponsablesCalidad(db: Kysely<Database>): Promise<Opcion[]> {
  const { rows } = await sql<Opcion>`SELECT u.id, coalesce(u.nombre, '') AS nombre
    FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.fechabaja IS NULL AND EXISTS (
      SELECT 1 FROM lanzadera_legacy.tbusuariosaplicacionespermisos p
      WHERE lower(p.correousuario) = lower(u.correousuario)
        AND p.idaplicacion = ${ID_APLICACION} AND lower(p.esusuariocalidad) = 'sí')
    ORDER BY u.nombre, u.id`.execute(db);
  return rows;
}

/** Lists of `frmFiltrosAvanzadosSolicitudes` at 26be0a2: same rows and order, except the types, where the Access lacks PC_SUB. */
async function listarOpciones(db: Kysely<Database>): Promise<OpcionesFiltros> {
  const [estados, responsablesTecnicos, responsablesCalidad, suministradores] = await Promise.all([
    sql<Opcion>`SELECT idestado AS id, nombreestado AS nombre
      FROM condor_legacy.tbestados ORDER BY orden, idestado`.execute(db),
    // Active project managers of an expediente with PECAL.
    sql<Opcion>`SELECT u.id, coalesce(u.nombre, '') AS nombre
      FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.fechabaja IS NULL AND EXISTS (
        SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
        JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = r.idexpediente
        WHERE r.idusuario = u.id AND ${ES_JEFE_PROYECTO} AND ${CON_PECAL})
      ORDER BY u.nombre, u.id`.execute(db),
    listarResponsablesCalidad(db),
    // Shown by nemotécnico, but sorted by name.
    sql<Opcion>`SELECT idsuministrador AS id, coalesce(nullif(nemotecnico, ''), nombre, '') AS nombre
      FROM expedientes_legacy.tbsuministradores s ORDER BY s.nombre, idsuministrador`.execute(db),
  ]);
  return {
    tipos: Object.entries(NOMBRE_TIPO).map(([id, nombre]) => ({ id, nombre })),
    estados: estados.rows,
    responsablesTecnicos: responsablesTecnicos.rows,
    responsablesCalidad,
    suministradores: suministradores.rows,
  };
}

/** `GET /api/solicitudes` and its filter options: the role and the person always come from the pass, never from the query. */
export function registrarSolicitudes(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/solicitudes", async ({ identidad, query }, reply) => {
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const consulta = consultaSolicitudesSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listarSolicitudes(db, consulta.data, identidad);
  });
  app.get("/api/solicitudes/opciones", async ({ identidad }, reply) => {
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    if (identidad.rol === "tecnico") return reply.code(403).send({ error: SIN_FILTROS });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listarOpciones(db);
  });
}
