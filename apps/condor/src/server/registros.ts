import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type ConsultaCambios,
  type ConsultaErrores,
  consultaCambiosSchema,
  consultaErroresSchema,
  type OpcionesCambios,
  type OpcionesErrores,
  type Pagina,
  type RespuestaCambios,
  type RespuestaErrores,
} from "../shared/registros.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./solicitudes.js";

const sinBd = (registro: string) =>
  `Ahora no se puede consultar el registro de ${registro} porque no hay base de datos.`;
const soloAdministrador = (registro: string) =>
  `El registro de ${registro} solo está disponible para el perfil Administrador.`;

const CAMBIOS = sql`condor_legacy.tblogcambios`;
const ERRORES = sql`condor_legacy.tblogerrores`;

/** As the Access compares text: ignoring case, but not accents. */
const igual = (columna: string, valor: string) =>
  sql`lower(${sql.ref(columna)}) = lower(${valor}::text)`;

/** One page of a log, newest first; the Access does not order equal dates: here, by id. */
async function paginar<Fila>(
  db: Kysely<Database>,
  tabla: RawBuilder<unknown>,
  columnas: RawBuilder<unknown>,
  condiciones: RawBuilder<unknown>[],
  { pagina, porPagina }: { pagina: number; porPagina: number },
): Promise<Pagina<Fila>> {
  const desde = sql`FROM ${tabla} WHERE ${sql.join([sql`true`, ...condiciones], sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<Fila>`SELECT to_char(fechahora, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha, usuario,
        suplantadopor AS "suplantadoPor", ${columnas}
      ${desde}
      ORDER BY fechahora DESC, id DESC
      LIMIT ${porPagina} OFFSET ${(pagina - 1) * porPagina}`.execute(db),
  ]);
  return { filas: listado.rows, total: conteo.rows[0]?.total ?? 0 };
}

/** Filters of `frmVerLogCambios` (`LogServicio.cls:170` at 26be0a2). Each row carries the whole detail. */
function listarCambios(db: Kysely<Database>, consulta: ConsultaCambios): Promise<RespuestaCambios> {
  const { usuario, tabla, registro } = consulta;
  const condiciones: RawBuilder<unknown>[] = [];
  if (usuario) condiciones.push(igual("usuario", usuario));
  if (tabla) condiciones.push(igual("tabla", tabla));
  if (registro) condiciones.push(sql`registro = ${registro}`);
  const columnas = sql`idlogcambio AS id, tabla, registro, campo,
    valoranterior AS "valorAnterior", valornuevo AS "valorNuevo", tipooperacion AS operacion`;
  return paginar(db, CAMBIOS, columnas, condiciones, consulta);
}

/** Filters of `frmVerLogErrores` (`LogServicio.cls:184` at 26be0a2). Each row carries the whole detail. */
function listarErrores(db: Kysely<Database>, consulta: ConsultaErrores): Promise<RespuestaErrores> {
  const { usuario, modulo, procedimiento } = consulta;
  const condiciones: RawBuilder<unknown>[] = [];
  if (usuario) condiciones.push(igual("usuario", usuario));
  if (modulo) condiciones.push(igual("modulo", modulo));
  // Without LIKE, `%` and `_` are plain text: the Access escapes them.
  if (procedimiento)
    condiciones.push(sql`strpos(lower(procedimiento), lower(${procedimiento}::text)) > 0`);
  const columnas = sql`idlogerror AS id, modulo, procedimiento, numeroerror AS "numeroError",
    descripcionerror AS "descripcionError", contexto`;
  return paginar(db, ERRORES, columnas, condiciones, consulta);
}

/** List of a filter (`LogFiltrosHelper.bas:28` at 26be0a2), without the blank value, which filters nothing. */
async function valores(
  db: Kysely<Database>,
  tabla: RawBuilder<unknown>,
  columna: string,
): Promise<string[]> {
  const { rows } = await sql<{ valor: string }>`SELECT DISTINCT ${sql.ref(columna)} AS valor
    FROM ${tabla} WHERE ${sql.ref(columna)} <> '' ORDER BY valor`.execute(db);
  return rows.map(({ valor }) => valor);
}

/** `GET /api/registros/cambios` and `/errores`, with their filter options: only for an Administrador, as in the Access. */
export function registrarRegistros(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/registros/cambios", async ({ identidad, query }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: soloAdministrador("cambios") });
    const consulta = consultaCambiosSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: sinBd("cambios") });
    return listarCambios(db, consulta.data);
  });
  app.get("/api/registros/cambios/opciones", async ({ identidad }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: soloAdministrador("cambios") });
    if (!db) return reply.code(503).send({ error: sinBd("cambios") });
    const [usuarios, tablas] = await Promise.all([
      valores(db, CAMBIOS, "usuario"),
      valores(db, CAMBIOS, "tabla"),
    ]);
    return { usuarios, tablas } satisfies OpcionesCambios;
  });
  app.get("/api/registros/errores", async ({ identidad, query }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: soloAdministrador("errores") });
    const consulta = consultaErroresSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: sinBd("errores") });
    return listarErrores(db, consulta.data);
  });
  app.get("/api/registros/errores/opciones", async ({ identidad }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: soloAdministrador("errores") });
    if (!db) return reply.code(503).send({ error: sinBd("errores") });
    const [usuarios, modulos] = await Promise.all([
      valores(db, ERRORES, "usuario"),
      valores(db, ERRORES, "modulo"),
    ]);
    return { usuarios, modulos } satisfies OpcionesErrores;
  });
}
