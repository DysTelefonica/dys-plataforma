import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import { type Proximos, TAREAS, type TareaId, type Tareas } from "../shared/tareas.js";
import type { Database } from "./db.js";
import { hoyEnMadrid, sumarDias } from "./fechas.js";

/** `Entorno.DiasParaAvisoFinExpediente` (15 por defecto) y `DiasParaOfertasSinDecision` (45). */
export const DIAS_AVISO = 15;
export const DIAS_OFERTA_SIN_DECISION = 45;
const ITEMS_POR_LISTA = 5;
const DIAS_PROXIMOS = 30;
const MAX_PROXIMOS = 200;

type Condicion = RawBuilder<SqlBool>;

/**
 * Las condiciones de `constructor.bas` (líneas 1471-1800) sobre `tbexpedientes e`. No filtran por
 * persona: las listas del legacy son globales (ver README). Jet compara texto sin distinguir
 * mayúsculas, de ahí el lower(). Las ventanas son las de `CondicionVentanaDias`: [hoy, hoy+N).
 */
export function condicionTarea(id: TareaId, hoy: string): Condicion {
  const dia = sql`${hoy}::date`;
  switch (id) {
    case 1:
      // `APLICAESTADO='Sí' AND ESTADO='Desconocido'` (`constructor.bas:1481-1485`): el título guardado.
      return sql<SqlBool>`lower(e.aplicaestado) = 'sí' AND lower(e.estado) = 'desconocido'`;
    case 2:
      return sql<SqlBool>`e.fechafincontrato >= ${dia}
        AND e.fechafincontrato < ${dia} + ${DIAS_AVISO}::int
        AND (lower(e.esbasado) = 'sí' OR lower(e.esexpediente) = 'sí')`;
    case 3:
      return sql<SqlBool>`EXISTS (
        SELECT 1 FROM expedientes_legacy.tbexpedienteshitos h
        WHERE h.idexpediente = e.idexpediente
          AND h.fechahito >= ${dia} AND h.fechahito < ${dia} + ${DIAS_AVISO}::int)`;
    case 4:
      return sql<SqlBool>`e.fechainiciocontrato IS NULL AND e.garantiameses IS NULL
        AND e.fechafincontrato IS NULL AND e.fechaadjudicacion IS NOT NULL
        AND lower(e.aplicaestado) <> 'no'`;
    case 5:
      return sql<SqlBool>`lower((
          SELECT string_agg(t.v, '|' ORDER BY t.ord)
          FROM (
            SELECT o.v, o.ord, bool_or(o.v <> '') OVER (ORDER BY o.ord) AS iniciada
            FROM (
              SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v,
                     x.idexpedientesuministrador AS ord
              FROM expedientes_legacy.tbexpedientessuministradores x
              JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
              WHERE x.idexpediente = e.idexpediente
                AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'
            ) o
          ) t
          WHERE t.iniciada
        )) = 'tsol'
        AND lower(e.adjudicado) = 'sí' AND e.cods4h IS NULL AND lower(e.aplicatareas4h) <> 'no'`;
    case 6:
      return sql<SqlBool>`e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL
        AND e.fechaoferta < ${dia} + ${1 - DIAS_OFERTA_SIN_DECISION}::int`;
  }
}

/** La fecha que explica por qué el expediente está en la lista, y el sentido en que se ordena. */
function fechaTarea(
  id: TareaId,
  hoy: string,
): { expr: RawBuilder<unknown>; orden: "asc" | "desc" } {
  const dia = sql`${hoy}::date`;
  switch (id) {
    case 1:
      return { expr: sql`e.fechacreacion`, orden: "desc" };
    case 2:
      return { expr: sql`e.fechafincontrato`, orden: "asc" };
    case 3:
      return {
        expr: sql`(SELECT min(h.fechahito) FROM expedientes_legacy.tbexpedienteshitos h
          WHERE h.idexpediente = e.idexpediente
            AND h.fechahito >= ${dia} AND h.fechahito < ${dia} + ${DIAS_AVISO}::int)`,
        orden: "asc",
      };
    case 4:
    case 5:
      return { expr: sql`e.fechaadjudicacion`, orden: "asc" };
    case 6:
      return { expr: sql`e.fechaoferta`, orden: "asc" };
  }
}

/** El código con el que se conoce al expediente (EXP-2026-0412). */
export const CODIGO = sql<string>`coalesce(nullif(e.codexplargo, ''), e.codexp, '')`;

async function resolverTarea(db: Kysely<Database>, id: TareaId, hoy: string) {
  const condicion = condicionTarea(id, hoy);
  const { expr, orden } = fechaTarea(id, hoy);
  const [recuento, items] = await Promise.all([
    sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e WHERE ${condicion}`.execute(db),
    sql<{ id: number; codigo: string; titulo: string; fecha: string | null }>`
      SELECT e.idexpediente AS id, ${CODIGO} AS codigo, coalesce(e.titulo, '') AS titulo,
             to_char(${expr}, 'YYYY-MM-DD') AS fecha
      FROM expedientes_legacy.tbexpedientes e
      WHERE ${condicion}
      ORDER BY ${expr} ${sql.raw(orden)} NULLS LAST, e.idexpediente
      LIMIT ${ITEMS_POR_LISTA}`.execute(db),
  ]);
  return { n: Number(recuento.rows[0]?.n ?? 0), items: items.rows };
}

export function registrarTareas(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  app.get("/api/tareas", async (request): Promise<Tareas> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const hoy = hoyEnMadrid(ahora());
    const tareas = await Promise.all(
      TAREAS.map(async (t) => {
        const { n, items } = await resolverTarea(db, t.id, hoy);
        return {
          id: t.id,
          nombre: t.nombre,
          descripcion: t.descripcion,
          recuento: n,
          urgencia: n === 0 ? ("ok" as const) : t.urgencia,
          items,
        };
      }),
    );
    return { hoy, usuario: { id: identidad.usuarioId, nombre: identidad.nombre }, tareas };
  });

  app.get("/api/proximos", async (): Promise<Proximos> => {
    const desde = hoyEnMadrid(ahora());
    const hasta = sumarDias(desde, DIAS_PROXIMOS - 1);
    const dia = sql`${desde}::date`;
    const fin = sql`${dia} + ${DIAS_PROXIMOS}::int`;
    const { rows } = await sql<Proximos["eventos"][number]>`
      SELECT * FROM (
        SELECT 'hito' AS tipo, to_char(h.fechahito, 'YYYY-MM-DD') AS fecha, e.idexpediente AS id,
               ${CODIGO} AS codigo, coalesce(e.titulo, '') AS titulo, h.descripcion AS detalle,
               nullif(o.organocontratacion, '') AS organo
        FROM expedientes_legacy.tbexpedienteshitos h
        JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = h.idexpediente
        LEFT JOIN expedientes_legacy.tborganoscontratacion o
          ON o.idorganocontratacion = e.idorganocontratacion
        WHERE h.fechahito >= ${dia} AND h.fechahito < ${fin}
        UNION ALL
        SELECT 'fin_contrato', to_char(e.fechafincontrato, 'YYYY-MM-DD'), e.idexpediente,
               ${CODIGO}, coalesce(e.titulo, ''), NULL, nullif(o.organocontratacion, '')
        FROM expedientes_legacy.tbexpedientes e
        LEFT JOIN expedientes_legacy.tborganoscontratacion o
          ON o.idorganocontratacion = e.idorganocontratacion
        WHERE e.fechafincontrato >= ${dia} AND e.fechafincontrato < ${fin}
        UNION ALL
        SELECT 'fin_garantia', to_char(e.fechafingarantia, 'YYYY-MM-DD'), e.idexpediente,
               ${CODIGO}, coalesce(e.titulo, ''), NULL, nullif(o.organocontratacion, '')
        FROM expedientes_legacy.tbexpedientes e
        LEFT JOIN expedientes_legacy.tborganoscontratacion o
          ON o.idorganocontratacion = e.idorganocontratacion
        WHERE e.fechafingarantia >= ${dia} AND e.fechafingarantia < ${fin}
      ) ev
      ORDER BY fecha, tipo, id
      LIMIT ${MAX_PROXIMOS}`.execute(db);
    return { desde, hasta, eventos: rows };
  });
}
