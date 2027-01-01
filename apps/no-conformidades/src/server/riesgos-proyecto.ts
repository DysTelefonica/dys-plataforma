import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { RiesgosExpediente } from "../shared/ficha-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { ID_NO_VALIDO, NO_EXISTE, texto } from "./ficha-comun.js";
import { esDeCalidad } from "./identidad.js";

/* Los riesgos de una NC de proyecto, de solo lectura: son de Gestión de Riesgos. Las citas son del código del Access. */

const RUTA = "/api/nc-proyecto/:id/riesgos";
const SIN_BASE = "La ficha no está disponible: esta instalación no tiene base de datos.";
const SOLO_CALIDAD = "Los riesgos del expediente solo los ven Calidad y los administradores.";

/**
 * El expediente de la NC y su última edición, la mayor de todos sus proyectos (RiesgoRepositorio.bas:57-61). Un 0 es no
 * tenerlo: es también lo que lleva por defecto un proyecto sin expediente.
 */
const deLaNc = (id: number) => sql`(SELECT x.expediente, (SELECT max(e.idedicion)
    FROM gestion_riesgos_legacy.tbproyectosediciones e
    JOIN gestion_riesgos_legacy.tbproyectos p USING (idproyecto)
    WHERE p.idexpediente = x.expediente) AS edicion
  FROM (SELECT nullif(n.idexpediente, 0) AS expediente
    FROM noconformidades_legacy.tbnoconformidades n WHERE n.idnoconformidad = ${id}) x)`;

/** Una asociación repetida cuenta una vez. */
const asociado = (id: number) => sql<SqlBool>`r.idriesgo IN (
  SELECT l.idriesgo FROM gestion_riesgos_legacy.tbriesgosnc l WHERE l.idnc = ${id})`;

const CANDIDATO = sql<SqlBool>`(r.fecharetirado IS NULL AND r.idedicion IS NOT DISTINCT FROM u.edicion)`;

async function leer(db: Kysely<Database>, id: number, donde: RawBuilder<SqlBool>) {
  const { rows } = await sql<RiesgosExpediente["items"][number]>`
    SELECT r.idriesgo AS id, r.codigoriesgo AS codigo, ${texto(sql`r.descripcion`)} AS descripcion,
      ${CANDIDATO} AS candidato, ${asociado(id)} AS asociado,
      r.fecharetirado IS NOT NULL AS retirado,
      (u.expediente IS NOT NULL AND r.idedicion IS DISTINCT FROM u.edicion) AS "otraEdicion"
    FROM gestion_riesgos_legacy.tbriesgos r CROSS JOIN ${deLaNc(id)} u
    WHERE ${donde}
    ORDER BY r.codigoriesgo, r.idriesgo`.execute(db);
  return rows;
}

/** De la tabla de Riesgos, no de la columna `codigoriesgo` (constructor.bas:5816). */
export async function leerRiesgosAsociados(db: Kysely<Database>, id: number, tecnico: boolean) {
  const filas = await leer(db, id, sql`r.codigoriesgo <> '' AND ${asociado(id)}`);
  return filas.map(({ codigo, descripcion, retirado, otraEdicion }) => ({
    codigo,
    descripcion,
    ...(!tecnico && retirado && { retirado }),
    ...(!tecnico && otraEdicion && { otraEdicion }),
  }));
}

/** `undefined` si no existe la NC. */
async function leerRiesgosExpediente(db: Kysely<Database>, id: number) {
  const { rows } = await sql<Pick<RiesgosExpediente, "falta">>`
    SELECT CASE WHEN u.expediente IS NULL THEN 'expediente'
      WHEN u.edicion IS NULL THEN 'ediciones' END AS falta FROM ${deLaNc(id)} u`.execute(db);
  return rows[0] && { ...rows[0], items: await leer(db, id, sql`${CANDIDATO} OR ${asociado(id)}`) };
}

export function registrarRiesgosProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  app.get(RUTA, async ({ identidad, params }, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const riesgos = await leerRiesgosExpediente(db, id.data);
    return riesgos ?? reply.code(404).send({ error: NO_EXISTE });
  });
}
