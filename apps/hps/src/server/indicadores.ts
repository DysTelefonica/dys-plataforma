import { type Kysely, type RawBuilder, sql } from "kysely";
import type { Resultado } from "./consultas.js";
import type { Database } from "./db.js";

type Condicion = RawBuilder<unknown>;

/** Any habilitation of the person `u`, in any scope. */
const algunaHps = (condicion: Condicion): Condicion =>
  sql`EXISTS (SELECT FROM hpst_legacy.tbhps h WHERE h.idusuario = u.id AND ${condicion})`;
const REQUIERE_CURSO: Condicion = sql`lower(u.requiere_curso) = 'sí'`;

/**
 * The only definition of each indicator, read by both counters and lists, in panel order.
 * `u` is the person and `dia.hoy` the current day; staff with `f_baja` are included on purpose.
 */
const INDICADORES = {
  "pendientes-curso": { etiqueta: "Pendientes de curso", condicion: REQUIERE_CURSO },
  "a-punto-de-caducar": {
    etiqueta: "A punto de caducar",
    condicion: algunaHps(sql`h.f_baja IS NULL
      AND h.f_caducidad::date BETWEEN dia.hoy AND (dia.hoy + interval '9 months')::date`),
  },
  caducados: {
    etiqueta: "Caducados",
    condicion: algunaHps(sql`h.f_baja IS NULL AND h.f_caducidad::date < dia.hoy`),
  },
  "en-solicitud": {
    etiqueta: "En solicitud",
    condicion: algunaHps(sql`h.f_solicitud IS NOT NULL`),
  },
  "primera-convocatoria": {
    etiqueta: "Pendientes de 1ª convocatoria",
    condicion: sql`${REQUIERE_CURSO} AND u.fechaprimeraconvocatoria::date < dia.hoy`,
  },
  "segunda-convocatoria": {
    etiqueta: "Pendientes de 2ª convocatoria",
    condicion: sql`${REQUIERE_CURSO} AND u.fechasegundaconvocatoria::date < dia.hoy`,
  },
  "correo-jefe-seguridad": {
    etiqueta: "Pendientes de correo al Jefe de Seguridad",
    condicion: sql`${REQUIERE_CURSO}
      AND u.fechacorreonocurso::date < (dia.hoy - interval '15 days')::date`,
  },
} satisfies Record<string, { etiqueta: string; condicion: Condicion }>;
export type Indicador = keyof typeof INDICADORES;
const CLAVES = Object.keys(INDICADORES) as Indicador[];

export type FilaIndicador = {
  id: number;
  nombre: string;
  dni: string | null;
  /** Trimmed address, or null when it has no «@» and so cannot be copied. */
  correo: string | null;
};
export type ListaIndicador = Omit<Resultado, "filas"> & {
  filas: FilaIndicador[];
};
export type Contador = { indicador: Indicador; etiqueta: string; total: number };

/** Every person next to the Europe/Madrid calendar day of `hoy`. */
const personasEn = (hoy: Date) => sql`hpst_legacy.tbusuarios u CROSS JOIN (
  SELECT (${hoy.toISOString()}::timestamptz AT TIME ZONE 'Europe/Madrid')::date AS hoy) dia`;

/** The seven counters; `hoy` is injectable for deterministic tests. */
export async function contarIndicadores(
  db: Kysely<Database>,
  hoy: Date = new Date(),
): Promise<Contador[]> {
  const totales = CLAVES.map(
    (k) => sql`count(*) FILTER (WHERE ${INDICADORES[k].condicion})::int AS ${sql.id(k)}`,
  );
  const { rows } = await sql<Record<Indicador, number>>`
    SELECT ${sql.join(totales)} FROM ${personasEn(hoy)}`.execute(db);
  return CLAVES.map((indicador) => ({
    indicador,
    etiqueta: INDICADORES[indicador].etiqueta,
    total: rows[0]?.[indicador] ?? 0,
  }));
}

/** People of one indicator, one row each. */
export async function listarIndicador(
  db: Kysely<Database>,
  indicador: string,
  hoy: Date = new Date(),
): Promise<ListaIndicador> {
  const clave = CLAVES.find((k) => k === indicador);
  if (!clave) throw Object.assign(new Error("Indicador no válido."), { statusCode: 400 });

  const { etiqueta, condicion } = INDICADORES[clave];
  const { rows: filas } = await sql<FilaIndicador>`
    SELECT u.id, u.dni,
      concat_ws(' ', nullif(trim(u.nombre), ''), nullif(trim(u.apellido_1), ''),
        nullif(trim(u.apellido_2), '')) AS nombre,
      CASE WHEN u.correo_e LIKE '%@%' THEN trim(u.correo_e) END AS correo
    FROM ${personasEn(hoy)}
    WHERE ${condicion}
    ORDER BY u.apellido_1, u.apellido_2, u.nombre, u.id`.execute(db);
  return {
    titulo: etiqueta,
    columnas: [
      { id: "id", etiqueta: "ID" },
      { id: "nombre", etiqueta: "Nombre" },
      { id: "dni", etiqueta: "DNI" },
    ],
    filas,
  };
}
