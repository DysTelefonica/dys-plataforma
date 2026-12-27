import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type {
  ConsultaExpedientes,
  ExpedienteElegible,
  PaginaExpedientes,
} from "../shared/alta-proyecto.js";
import type { Database } from "./db.js";
import { texto } from "./ficha-comun.js";
import { contiene, TEXTO_EXPEDIENTE } from "./nc-proyecto.js";

/*
 * Los expedientes entre los que se elige el de una no conformidad. Son de otra aplicación: aquí solo se leen. Las citas
 * `fichero:línea` son del código del Access.
 */

/** Una persona «u» que se puede elegir: de Calidad se guarda el nombre (NCProyecto.cls:44). */
export const PERSONA_DE_CALIDAD = sql`u.id, u.nombre AS valor, u.nombre`;
/** Del jefe de proyecto, el usuario de red (NCProyecto.cls:24 y Form_FormNCProyectoGeneral.cls:917-919). */
export const JEFE_DE_PROYECTO = sql`u.id, u.usuariored AS valor, u.nombre`;

const leer = (db: Kysely<Database>, donde: RawBuilder<SqlBool>, pagina: RawBuilder<unknown>) =>
  sql<ExpedienteElegible>`
    SELECT e.idexpediente AS id, ${texto(sql`e.codexp`)} AS codexp,
      ${texto(sql`e.nemotecnico`)} AS nemotecnico, ${texto(sql`e.titulo`)} AS titulo,
      -- Expediente.cls:204-228, en el orden en que se dieron de alta.
      ${texto(sql`(SELECT string_agg(j.juridica, '|' ORDER BY ej.idexpedientejuridica)
        FROM expedientes_legacy.tbexpedientesjuridicas ej
        JOIN expedientes_legacy.tbjuridicas j USING (idjuridica)
        WHERE ej.idexpediente = e.idexpediente)`)} AS juridicas,
      (SELECT to_jsonb(p) FROM (SELECT ${PERSONA_DE_CALIDAD}
        FROM lanzadera_legacy.tbusuariosaplicaciones u
        WHERE u.id = e.idresponsablecalidad AND u.nombre <> '') p) AS "responsableCalidad",
      -- El primero marcado como jefe de proyecto (Expediente.cls:308-314).
      (SELECT to_jsonb(p) FROM (SELECT ${JEFE_DE_PROYECTO}
        FROM (SELECT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r
          WHERE r.idexpediente = e.idexpediente AND lower(r.esjefeproyecto) = 'sí'
          ORDER BY r.idexpedienteresponsable LIMIT 1) r
        JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = r.idusuario
        WHERE u.nombre <> '' AND u.usuariored <> '') p) AS "jefeProyecto"
    FROM expedientes_legacy.tbexpedientes e
    WHERE ${donde} ORDER BY ${TEXTO_EXPEDIENTE}, e.idexpediente ${pagina}`.execute(db);

/** `undefined` si no existe. */
export async function leerExpediente(
  db: Kysely<Database>,
  id: number,
): Promise<ExpedienteElegible | undefined> {
  return (await leer(db, sql`e.idexpediente = ${id}`, sql``)).rows[0];
}

/** constructor.bas:2577-2620. El Access no los ordena. */
export async function buscarExpedientes(
  db: Kysely<Database>,
  { q, calidad, page, size }: ConsultaExpedientes,
): Promise<PaginaExpedientes> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (calidad) cond.push(sql`e.idresponsablecalidad = ${calidad}`);
  if (q) {
    cond.push(sql`(e.idexpediente::text = ${q} OR ${contiene(sql`e.nemotecnico`, q)}
      OR ${contiene(sql`e.titulo`, q)})`);
  }
  const donde = sql<SqlBool>`${sql.join(cond, sql` AND `)}`;
  const [recuento, filas] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total
      FROM expedientes_legacy.tbexpedientes e WHERE ${donde}`.execute(db),
    leer(db, donde, sql`LIMIT ${size} OFFSET ${(page - 1) * size}`),
  ]);
  const total = recuento.rows[0]?.total ?? 0;
  return { total, page, size, paginas: Math.ceil(total / size), items: filas.rows };
}
