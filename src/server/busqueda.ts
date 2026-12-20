import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import {
  type CriteriosBusqueda,
  criteriosBusquedaSchema,
  exportarBusquedaSchema,
  type HijosBusqueda,
  hijosBusquedaQuerySchema,
  type NodoBusqueda,
  type OpcionesBusqueda,
  type ResultadoBusqueda,
} from "../shared/busqueda.js";
import { ESTADOS_TITULO } from "../shared/estados.js";
import type { Database } from "./db.js";
import { dia, errorDeConsulta, plegar } from "./expedientes.js";
import {
  CADENA_CONTRATISTAS,
  DESDE_EXPEDIENTE_ENTIDADES,
  errorDeTope,
  MAX_FILAS_EXPORTACION,
  responderXlsx,
  SELECT_COLUMNAS,
} from "./exportar.js";
import { hoyEnMadrid } from "./fechas.js";
import { CODIGO } from "./tareas.js";

/** Tope de coincidencias de una búsqueda; por encima, 400 y se pide acotarla. */
export const MAX_RESULTADOS_BUSQUEDA = 2000;

/** AM, lote, basado o individual, como el legacy (sin distinguir mayúsculas). */
export const TIPO_NODO = sql`CASE WHEN lower(e.esam) = 'sí' THEN 'AM'
  WHEN lower(e.eslote) = 'sí' THEN 'L'
  WHEN lower(e.esbasado) = 'sí' THEN 'B'
  ELSE 'C' END`;

/** Los campos de un nodo que no dependen de la búsqueda (todos menos `padre` y `coincide`). */
const CAMPOS_NODO = sql`${TIPO_NODO} AS tipo, ${CODIGO} AS codigo, coalesce(e.titulo, '') AS titulo,
  e.nemotecnico AS nemotecnico, e.ordinal AS ordinal, e.estado AS estado,
  o.organocontratacion AS organo, nullif(j.ejercito, '') AS ejercito,
  ${dia(sql`e.fechainiciocontrato`)} AS inicio, ${dia(sql`e.fechafincontrato`)} AS fin,
  ${CADENA_CONTRATISTAS} AS contratista`;

/** Sin distinguir mayúsculas ni tildes: la columna contiene el texto. */
export const contiene = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`strpos(${plegar(sql`coalesce(${columna}, '')`)}, ${plegar(sql`${texto}::text`)}) > 0`;
const igual = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`lower(${columna}) = lower(${texto})`;

/** Cada palabra (hasta 10) debe aparecer en el título, el nemotécnico, el Nº Exp o el id. */
export function condicionesPalabraClave(q: string | undefined): RawBuilder<SqlBool>[] {
  return (q ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .map(
      (palabra) => sql<SqlBool>`(
      ${contiene(sql`e.titulo`, palabra)}
      OR ${contiene(sql`e.nemotecnico`, palabra)}
      OR ${contiene(CODIGO, palabra)}
      OR ${contiene(sql`e.idexpediente::text`, palabra)})`,
    );
}

/** El WHERE de los 15 criterios; todo valor del cliente va como parámetro. */
function condicionesDe(c: CriteriosBusqueda): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [];
  cond.push(...condicionesPalabraClave(c.q));
  // `Estado='…'` de `FUNCIONES UTILES.bas:284-287`; Jet no distingue mayúsculas.
  if (c.estado) cond.push(sql<SqlBool>`lower(e.estado) = lower(${c.estado})`);
  if (c.contratista) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
      WHERE x.idexpediente = e.idexpediente
        AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'
        AND ${contiene(sql`coalesce(nullif(s.nemotecnico, ''), s.nombre, '')`, c.contratista)})`);
  }
  if (c.pecal) cond.push(sql<SqlBool>`lower(e.pecal) = ${c.pecal === "con" ? "sí" : "no"}`);
  if (c.seguridad) cond.push(igual(sql`g.gradoclasificacion`, c.seguridad));
  if (c.ambito) cond.push(igual(sql`e.ambito`, c.ambito));
  if (c.codigo) cond.push(igual(CODIGO, c.codigo));
  if (c.idexp !== undefined) cond.push(sql<SqlBool>`e.idexpediente = ${c.idexp}`);
  if (c.tecnico) cond.push(igual(sql`nullif(us.nombre, '')`, c.tecnico));
  if (c.calidad) cond.push(igual(sql`nullif(uc.nombre, '')`, c.calidad));
  if (c.comercial) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales x
      JOIN expedientes_legacy.tbcomerciales cm ON cm.idcomercial = x.idcomercial
      WHERE x.idexpediente = e.idexpediente
        AND ${contiene(sql`cm.comercial`, c.comercial)})`);
  }
  if (c.jp) {
    cond.push(sql<SqlBool>`lower(coalesce(e.agedysgenerico, '')) <> 'sí' AND EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
      JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario
      WHERE r.idexpediente = e.idexpediente
        AND lower(coalesce(r.esjefeproyecto, '')) <> 'no'
        AND ${contiene(sql`u.nombre`, c.jp)})`);
  }
  if (c.rac) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesracs x
      JOIN expedientes_legacy.tbracs r ON r.idrac = x.idrac
      WHERE x.idexpediente = e.idexpediente
        AND ${contiene(sql`r.rac`, c.rac)})`);
  }
  if (c.postagedo === "solo") cond.push(sql<SqlBool>`lower(e.postagedo) = 'sí'`);
  if (c.postagedo === "no") {
    cond.push(sql<SqlBool>`(e.postagedo IS NULL OR lower(e.postagedo) = 'no')`);
  }
  if (c.e2e) {
    // EnlazadoE2E_PasaCriterioExpediente (E2EEnlacesUIHelper.bas:66-108): enlace vivo = FechaBaja nula;
    // un ordinal residual en TbExpedientes no cuenta.
    const vivo = sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
      WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL)`;
    cond.push(c.e2e === "si" ? sql<SqlBool>`${vivo}` : sql<SqlBool>`NOT ${vivo}`);
  }
  return cond.length ? sql<SqlBool>`${sql.join(cond, sql` AND `)}` : sql<SqlBool>`true`;
}

const collator = new Intl.Collator("es");
const ordenadas = (xs: string[]) => [...new Set(xs)].sort(collator.compare);

type FilaNodo = Omit<NodoBusqueda, "id"> & { id: number };

export function registrarBusqueda(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  const coincidencias = async (c: CriteriosBusqueda, ids?: number[]) => {
    const criterios = condicionesDe(c);
    const donde = ids
      ? sql<SqlBool>`(${criterios} AND e.idexpediente = ANY(${ids}::int[]))`
      : criterios;
    const total = Number(
      (
        await sql<{
          n: string;
        }>`SELECT count(*) AS n FROM ${DESDE_EXPEDIENTE_ENTIDADES} WHERE ${donde}`.execute(db)
      ).rows[0]?.n ?? 0,
    );
    return { donde, total };
  };

  app.get("/api/busqueda", async (request, reply): Promise<ResultadoBusqueda> => {
    const parsed = criteriosBusquedaSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { donde, total } = await coincidencias(parsed.data);
    if (total > MAX_RESULTADOS_BUSQUEDA) {
      const n = (x: number) => x.toLocaleString("es-ES");
      return reply.code(400).send({
        error: `La búsqueda admite como máximo ${n(MAX_RESULTADOS_BUSQUEDA)} resultados y hay ${n(total)} con estos criterios. Acota la búsqueda.`,
      });
    }

    // Las coincidencias y, subiendo por idexpedientepadre, todos sus ancestros (UNION corta ciclos).
    const { rows } = await sql<FilaNodo>`
      WITH RECURSIVE coincidencias AS (
        SELECT e.idexpediente AS id FROM ${DESDE_EXPEDIENTE_ENTIDADES} WHERE ${donde}
      ), arbol AS (
        SELECT id FROM coincidencias
        UNION
        SELECT p.idexpedientepadre
        FROM arbol a JOIN expedientes_legacy.tbexpedientes p ON p.idexpediente = a.id
        WHERE p.idexpedientepadre IS NOT NULL
      )
      SELECT e.idexpediente AS id,
             CASE WHEN e.idexpedientepadre IN (SELECT id FROM arbol)
                  THEN e.idexpedientepadre END AS padre,
             ${CAMPOS_NODO},
             e.idexpediente IN (SELECT id FROM coincidencias) AS coincide
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE e.idexpediente IN (SELECT id FROM arbol)
      ORDER BY ${CODIGO}, e.idexpediente`.execute(db);

    const recuentos = { am: 0, individuales: 0, lotes: 0, basados: 0 };
    const clave = { AM: "am", C: "individuales", L: "lotes", B: "basados" } as const;
    for (const n of rows) if (n.coincide) recuentos[clave[n.tipo]]++;
    return { nodos: rows, recuentos };
  });

  // Lo que el legacy muestra al pulsar un AM o un lote: sus hijos directos, estén o no en los criterios.
  app.get("/api/busqueda/hijos", async (request, reply): Promise<HijosBusqueda> => {
    const parsed = hijosBusquedaQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { rows } = await sql<FilaNodo>`
      SELECT e.idexpediente AS id, e.idexpedientepadre AS padre, ${CAMPOS_NODO}, true AS coincide
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE e.idexpedientepadre = ${parsed.data.id} AND ${TIPO_NODO} IN ('L', 'B')
      ORDER BY ${CODIGO}, e.idexpediente`.execute(db);
    return { nodos: rows };
  });

  app.get("/api/busqueda/opciones", async (): Promise<OpcionesBusqueda> => {
    const texto = async (valores: RawBuilder<unknown>) =>
      ordenadas(
        (await sql<{ v: string | null }>`${valores}`.execute(db)).rows
          .map((r) => r.v?.trim() ?? "")
          .filter(Boolean),
      );
    const [seguridad, ambitos, codigos, ids] = await Promise.all([
      texto(sql`SELECT g.gradoclasificacion AS v FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbgradosclasificacion g
          ON g.idgradoclasificacion = e.idgradoclasificacion`),
      texto(sql`SELECT e.ambito AS v FROM expedientes_legacy.tbexpedientes e`),
      texto(sql`SELECT ${CODIGO} AS v FROM expedientes_legacy.tbexpedientes e`),
      sql<{ id: number }>`SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
        ORDER BY idexpediente`.execute(db),
    ]);
    const [contratistas, tecnicos, calidad, comerciales, jps, racs] = await Promise.all([
      texto(sql`SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v
        FROM expedientes_legacy.tbexpedientessuministradores x
        JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
        WHERE x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'`),
      texto(sql`SELECT nullif(u.nombre, '0') AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes.usuarios u ON u.id_lanzadera = e.idresponsableseguridad`),
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes.usuarios u ON u.id_lanzadera = e.idresponsablecalidad`),
      texto(sql`SELECT cm.comercial AS v
        FROM expedientes_legacy.tbexpedientescomerciales x
        JOIN expedientes_legacy.tbcomerciales cm ON cm.idcomercial = x.idcomercial`),
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbexpedientesresponsables r ON r.idexpediente = e.idexpediente
        JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario
        WHERE lower(coalesce(e.agedysgenerico, '')) <> 'sí'
          AND lower(coalesce(r.esjefeproyecto, '')) <> 'no'`),
      texto(sql`SELECT r.rac AS v
        FROM expedientes_legacy.tbexpedientesracs x
        JOIN expedientes_legacy.tbracs r ON r.idrac = x.idrac`),
    ]);
    return {
      // El combo del legacy es `ColEstadosTitulo` (`RellenarComboEstado`, `FUNCIONES UTILES.bas:83-107`).
      estados: [...ESTADOS_TITULO],
      contratistas,
      seguridad,
      ambitos,
      codigos,
      ids: ids.rows.map((r) => r.id),
      tecnicos,
      calidad,
      comerciales,
      jps,
      racs,
    };
  });

  app.get("/api/busqueda/exportar", async (request, reply) => {
    const parsed = exportarBusquedaSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { ids, ...criterios } = parsed.data;
    const { donde, total } = await coincidencias(criterios, ids);
    if (total > MAX_FILAS_EXPORTACION) return reply.code(400).send({ error: errorDeTope(total) });

    const { rows } = await sql<Record<string, string | number | null>>`
      SELECT ${SELECT_COLUMNAS}
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE ${donde}
      ORDER BY ${CODIGO}, e.idexpediente
      LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db);
    const hoy = hoyEnMadrid(ahora());
    return responderXlsx(reply, rows, `busqueda-expedientes-${hoy.replaceAll("-", "")}.xlsx`);
  });
}
