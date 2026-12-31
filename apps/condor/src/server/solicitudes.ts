import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ZodError } from "zod";
import {
  type ConsultaSolicitudes,
  consultaSolicitudesSchema,
  type FilaSolicitud,
  NOMBRE_TIPO,
  type RespuestaSolicitudes,
} from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";

const SIN_BD = "Ahora no se pueden consultar las solicitudes porque no hay base de datos.";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const DESARROLLO_TECNICO = 3;
const APROBADA = 8;

type Condicion = RawBuilder<unknown>;

function errorDeConsulta({ issues }: ZodError): string {
  const nombres = issues.flatMap((i) => (i.code === "unrecognized_keys" ? i.keys : i.path));
  return `Parámetros no válidos: ${[...new Set(nombres)].join(", ")}. Revíselos y vuelva a intentarlo.`;
}

/** Lower case without accents; `ñ` is kept. */
const plegar = (texto: Condicion) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;
/** The words have no spaces, so none can match across two of the joined fields. */
const TEXTO = plegar(sql`concat_ws(' ', s.codigosolicitud, e.nemotecnico, e.codexp)`);

/** A Técnico owns the expedientes where they are a responsable; other roles, those whose quality they manage. */
const propias = ({ rol, usuarioId }: Identidad): Condicion =>
  rol === "tecnico"
    ? sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
        WHERE r.idexpediente = e.idexpediente AND r.idusuario::text = ${usuarioId})`
    : sql`e.idresponsablecalidad::text = ${usuarioId}`;

function condiciones(consulta: ConsultaSolicitudes, identidad: Identidad): Condicion[] {
  const tecnico = identidad.rol === "tecnico";
  const lista: Condicion[] = [sql`true`];
  if (tecnico || consulta.soloMias) lista.push(propias(identidad));
  if (consulta.soloPendientes) {
    lista.push(
      tecnico
        ? sql`s.idestadointerno = ${DESARROLLO_TECNICO}`
        : sql`s.idestadointerno NOT IN (${DESARROLLO_TECNICO}, ${APROBADA})`,
    );
  }
  for (const palabra of consulta.q.split(/\s+/).filter(Boolean)) {
    lista.push(sql`strpos(${TEXTO}, ${plegar(sql`${palabra}::text`)}) > 0`);
  }
  return lista;
}

async function listar(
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
        s.codigosolicitud AS codigo, e.nemotecnico, e.codexp AS "codExpediente",
        (SELECT u.nombre FROM expedientes_legacy.tbexpedientesresponsables r
          JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = r.idusuario
          WHERE r.idexpediente = e.idexpediente AND lower(r.esjefeproyecto) = 'sí'
          ORDER BY u.id LIMIT 1) AS "responsableTecnico",
        (SELECT u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
          WHERE u.id = e.idresponsablecalidad) AS "responsableCalidad"
      ${desde}
      ORDER BY s.fechacreacion DESC, s.idsolicitud DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return {
    filas: listado.rows.map((f) => ({ ...f, tipoNombre: NOMBRE_TIPO[f.tipo] ?? f.tipo })),
    total: conteo.rows[0]?.total ?? 0,
  };
}

/** `GET /api/solicitudes`: the role and the person always come from the pass, never from the query. */
export function registrarSolicitudes(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/solicitudes", async ({ identidad, query }, reply) => {
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const consulta = consultaSolicitudesSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listar(db, consulta.data, identidad);
  });
}
