import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { ZodError } from "zod";
import { ESTADOS_TITULO } from "../shared/estados.js";
import {
  type ColumnaOrden,
  consultaExpedientesSchema,
  type FiltrosDisponibles,
  type FiltrosExpedientes,
  type PaginaExpedientes,
} from "../shared/expedientes.js";
import type { Database } from "./db.js";
import { hoyEnMadrid } from "./fechas.js";
import { CODIGO, condicionTarea } from "./tareas.js";

/** Minúsculas y sin tildes (la ñ se conserva): la búsqueda no distingue mayúsculas ni acentos. */
export const plegar = (texto: RawBuilder<unknown>) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;

export const TIPO = sql`CASE WHEN lower(e.esam) = 'sí' THEN 'acuerdo_marco'
  WHEN lower(e.esbasado) = 'sí' THEN 'basado'
  WHEN lower(e.esexpediente) = 'sí' THEN 'expediente' END`;

const ORGANO = sql`o.organocontratacion`;

/** Columna de orden → expresión SQL. Es la lista blanca: nada del cliente llega al SQL sin pasar por aquí. */
const ORDEN: Record<ColumnaOrden, RawBuilder<unknown>> = {
  codigo: CODIGO,
  titulo: sql`e.titulo`,
  organo: ORGANO,
  estado: sql`e.estado`,
  tipo: TIPO,
  adjudicado: sql`e.adjudicado`,
  importe: sql`e.importelicitacion`,
  fin: sql`e.fechafincontrato`,
  adjudicacion: sql`e.fechaadjudicacion`,
  oferta: sql`e.fechaoferta`,
};

export const DESDE_BANDEJA = sql`expedientes_legacy.tbexpedientes e
  LEFT JOIN expedientes_legacy.tborganoscontratacion o
    ON o.idorganocontratacion = e.idorganocontratacion`;

export const dia = (columna: RawBuilder<unknown>) => sql`to_char(${columna}, 'YYYY-MM-DD')`;

/** El mensaje de un 400 por parámetros no válidos (el mismo en la bandeja y en la exportación). */
export const errorDeConsulta = (error: ZodError) =>
  `Parámetros no válidos: ${[...new Set(error.issues.map((i) => i.path.join(".") || "consulta"))].join(", ")}.`;

export const PANTALLA_DESACTUALIZADA =
  "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.";

/** El de guardar una cabecera: un campo que ya no existe lo manda una pestaña abierta con una versión anterior. */
export const errorDeCuerpo = (error: ZodError) =>
  error.issues.some((i) => i.code === "unrecognized_keys")
    ? PANTALLA_DESACTUALIZADA
    : errorDeConsulta(error);

/**
 * WHERE y ORDER BY de la bandeja sobre `DESDE_BANDEJA`: los comparten el listado y la exportación,
 * así ambos aplican exactamente los mismos filtros, búsqueda y orden.
 */
export function filtrarYOrdenar(c: FiltrosExpedientes, hoy: string) {
  const condiciones: RawBuilder<SqlBool>[] = [];
  // Cada palabra debe aparecer en el código, el título o el órgano de contratación.
  for (const palabra of (c.q ?? "").split(/\s+/).filter(Boolean).slice(0, 10)) {
    const buscada = plegar(sql`${palabra}::text`);
    condiciones.push(sql<SqlBool>`(
        strpos(${plegar(CODIGO)}, ${buscada}) > 0
        OR strpos(${plegar(sql`coalesce(e.titulo, '')`)}, ${buscada}) > 0
        OR strpos(${plegar(sql`coalesce(${ORGANO}, '')`)}, ${buscada}) > 0)`);
  }
  // `Estado='…'` de `FUNCIONES UTILES.bas:284-287`; Jet no distingue mayúsculas.
  if (c.estado) condiciones.push(sql<SqlBool>`lower(e.estado) = lower(${c.estado})`);
  if (c.organo) condiciones.push(sql<SqlBool>`e.idorganocontratacion = ${c.organo}`);
  if (c.tipo) condiciones.push(sql<SqlBool>`${TIPO} = ${c.tipo}`);
  if (c.adjudicado) condiciones.push(sql<SqlBool>`lower(e.adjudicado) = lower(${c.adjudicado})`);
  if (c.tarea) condiciones.push(condicionTarea(c.tarea, hoy));
  const rangos = [
    ["e.fechaadjudicacion", c.adjudicacionDesde, c.adjudicacionHasta],
    ["e.fechafincontrato", c.finDesde, c.finHasta],
    ["e.fechaoferta", c.ofertaDesde, c.ofertaHasta],
  ] as const;
  for (const [columna, desde, hasta] of rangos) {
    const col = sql.raw(columna);
    if (desde) condiciones.push(sql<SqlBool>`${col} >= ${desde}::date`);
    // «Hasta» incluye todo ese día.
    if (hasta) condiciones.push(sql<SqlBool>`${col} < ${hasta}::date + 1`);
  }
  const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;
  const sentido = c.dir === "desc" ? sql`DESC` : sql`ASC`;
  return {
    donde,
    orden: sql`ORDER BY ${ORDEN[c.sort]} ${sentido} NULLS LAST, e.idexpediente`,
  };
}

export function registrarExpedientes(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  app.get("/api/expedientes", async (request, reply): Promise<PaginaExpedientes> => {
    const parsed = consultaExpedientesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const c = parsed.data;
    const { donde, orden } = filtrarYOrdenar(c, hoyEnMadrid(ahora()));

    const [total, filas] = await Promise.all([
      sql<{ n: string }>`SELECT count(*) AS n FROM ${DESDE_BANDEJA} ${donde}`.execute(db),
      sql<PaginaExpedientes["items"][number]>`
        SELECT e.idexpediente AS id, ${CODIGO} AS codigo, coalesce(e.titulo, '') AS titulo,
               ${ORGANO} AS organo, e.estado AS estado, ${TIPO} AS tipo,
               e.adjudicado AS adjudicado, e.importelicitacion AS importe,
               ${dia(sql`e.fechafincontrato`)} AS fin,
               ${dia(sql`e.fechaadjudicacion`)} AS adjudicacion,
               ${dia(sql`e.fechaoferta`)} AS oferta
        FROM ${DESDE_BANDEJA}
        ${donde}
        ${orden}
        LIMIT ${c.size} OFFSET ${(c.page - 1) * c.size}`.execute(db),
    ]);
    const n = Number(total.rows[0]?.n ?? 0);
    return {
      total: n,
      page: c.page,
      size: c.size,
      paginas: Math.ceil(n / c.size),
      items: filas.rows,
    };
  });

  app.get("/api/expedientes/filtros", async (): Promise<FiltrosDisponibles> => {
    // El combo del legacy lista los títulos de ColEstadosTitulo (`RellenarComboEstado`), no `tbestados`.
    const organos = await db
      .selectFrom("expedientes_legacy.tborganoscontratacion")
      .select(["idorganocontratacion as id", "organocontratacion as nombre"])
      .orderBy("organocontratacion")
      .execute();
    return { estados: [...ESTADOS_TITULO], organos };
  });
}
