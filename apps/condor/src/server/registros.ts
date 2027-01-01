import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type ConsultaCambios,
  consultaCambiosSchema,
  type FilaCambio,
  type OpcionesCambios,
  type RespuestaCambios,
} from "../shared/registros.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./solicitudes.js";

const SIN_BD = "Ahora no se puede consultar el registro de cambios porque no hay base de datos.";
const SOLO_ADMINISTRADOR =
  "El registro de cambios solo está disponible para el perfil Administrador.";

/** As the Access compares text: ignoring case, but not accents. */
const igual = (columna: string, valor: string) =>
  sql`lower(${sql.ref(columna)}) = lower(${valor}::text)`;

/** Filters of `frmVerLogCambios` (`LogServicio.cls:170` at 26be0a2). */
function condiciones({ usuario, tabla, registro }: ConsultaCambios): RawBuilder<unknown>[] {
  const lista = [sql`true`];
  if (usuario) lista.push(igual("usuario", usuario));
  if (tabla) lista.push(igual("tabla", tabla));
  if (registro) lista.push(sql`registro = ${registro}`);
  return lista;
}

/** Newest first; the Access does not order equal dates. Each row carries the whole detail of the Access. */
async function listar(db: Kysely<Database>, consulta: ConsultaCambios): Promise<RespuestaCambios> {
  const desde = sql`FROM condor_legacy.tblogcambios
    WHERE ${sql.join(condiciones(consulta), sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<FilaCambio>`SELECT idlogcambio AS id,
        to_char(fechahora, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha, usuario,
        suplantadopor AS "suplantadoPor", tabla, registro, campo,
        valoranterior AS "valorAnterior", valornuevo AS "valorNuevo", tipooperacion AS operacion
      ${desde}
      ORDER BY fechahora DESC, idlogcambio DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return { filas: listado.rows, total: conteo.rows[0]?.total ?? 0 };
}

/** List of a filter (`LogFiltrosHelper.bas:28` at 26be0a2), without the blank value, which filters nothing. */
async function valores(db: Kysely<Database>, columna: string): Promise<string[]> {
  const { rows } = await sql<{ valor: string }>`SELECT DISTINCT ${sql.ref(columna)} AS valor
    FROM condor_legacy.tblogcambios WHERE ${sql.ref(columna)} <> '' ORDER BY valor`.execute(db);
  return rows.map(({ valor }) => valor);
}

/** `GET /api/registros/cambios` and its filter options: only for an Administrador, as in the Access. */
export function registrarRegistros(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/registros/cambios", async ({ identidad, query }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: SOLO_ADMINISTRADOR });
    const consulta = consultaCambiosSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listar(db, consulta.data);
  });
  app.get("/api/registros/cambios/opciones", async ({ identidad }, reply) => {
    if (identidad?.rol !== "administrador")
      return reply.code(403).send({ error: SOLO_ADMINISTRADOR });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const [usuarios, tablas] = await Promise.all([valores(db, "usuario"), valores(db, "tabla")]);
    return { usuarios, tablas } satisfies OpcionesCambios;
  });
}
