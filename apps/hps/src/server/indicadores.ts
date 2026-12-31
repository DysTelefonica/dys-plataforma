import { type Kysely, type RawBuilder, sql } from "kysely";
import { z } from "zod";
import type { ConsultaParams, Resultado } from "./consultas.js";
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
/** The only list with a company filter. */
const FILTRABLE: Indicador = "pendientes-curso";

/** Company filter types and the person column that holds each company id. */
const COLUMNA_EMPRESA = {
  usuario: "u.idempresausuario",
  tramitadora: "u.idempresahps",
  juridica: "u.idjuridicacontrato",
} as const;
type TipoEmpresa = keyof typeof COLUMNA_EMPRESA;
const TIPOS_EMPRESA = Object.keys(COLUMNA_EMPRESA) as TipoEmpresa[];

const ESQUEMA = z
  .strictObject({
    tipoempresa: z.enum(TIPOS_EMPRESA).optional(),
    // PostgreSQL text cannot hold NUL: reject it here instead of failing in SQL.
    empresa: z
      .string()
      .min(1)
      .max(255)
      .refine((v) => !v.includes("\0"))
      .optional(),
  })
  .refine((p) => (p.tipoempresa === undefined) === (p.empresa === undefined));

export type FilaIndicador = {
  id: number;
  nombre: string;
  dni: string | null;
  /** Trimmed address, or null when it has no «@» and so cannot be copied. */
  correo: string | null;
};
export type ListaIndicador = Omit<Resultado, "filas"> & {
  filas: FilaIndicador[];
  /** Filter options per company type; only on the list that can be filtered. */
  empresas?: Record<TipoEmpresa, string[]>;
};
export type Contador = { indicador: Indicador; etiqueta: string; total: number };

/** Every person next to the Europe/Madrid calendar day of `hoy`. */
const personasEn = (hoy: Date) => sql`hpst_legacy.tbusuarios u CROSS JOIN (
  SELECT (${hoy.toISOString()}::timestamptz AT TIME ZONE 'Europe/Madrid')::date AS hoy) dia`;

/** The seven counters, never company-filtered; `hoy` is injectable for deterministic tests. */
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

/** Companies in use in the filterable list, by short name; only «tramitadora» requires processing HPS. */
async function opcionesEmpresa(db: Kysely<Database>, hoy: Date) {
  const pares = TIPOS_EMPRESA.map((t) => sql`(${sql.lit(t)}, ${sql.ref(COLUMNA_EMPRESA[t])})`);
  const { rows } = await sql<{ tipo: TipoEmpresa; empresa: string }>`
    SELECT e.tipo, coalesce(nullif(s.nemotecnico, ''), s.nombre) AS empresa
    FROM ${personasEn(hoy)}
    CROSS JOIN LATERAL (VALUES ${sql.join(pares)}) AS e (tipo, id)
    LEFT JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = e.id
    WHERE ${INDICADORES[FILTRABLE].condicion}
      AND coalesce(nullif(s.nemotecnico, ''), s.nombre) <> ''
      AND (e.tipo <> 'tramitadora' OR lower(s.tramitadorahps) = 'sí')
    GROUP BY 1, 2 ORDER BY min(s.nombre), 2`.execute(db);
  const de = (tipo: TipoEmpresa) => rows.filter((r) => r.tipo === tipo).map((r) => r.empresa);
  return { usuario: de("usuario"), tramitadora: de("tramitadora"), juridica: de("juridica") };
}

/** People of one indicator, one row each; other indicators ignore a valid company filter. */
export async function listarIndicador(
  db: Kysely<Database>,
  indicador: string,
  params: ConsultaParams,
  hoy: Date = new Date(),
): Promise<ListaIndicador> {
  const clave = CLAVES.find((k) => k === indicador);
  if (!clave) throw Object.assign(new Error("Indicador no válido."), { statusCode: 400 });
  const { success, data } = ESQUEMA.safeParse(params);
  if (!success) throw Object.assign(new Error("La petición no es válida."), { statusCode: 400 });

  const { etiqueta, condicion } = INDICADORES[clave];
  const { tipoempresa, empresa } = data;
  const filtro =
    clave === FILTRABLE && tipoempresa
      ? sql`AND EXISTS (SELECT FROM expedientes_legacy.tbsuministradores s
          WHERE s.idsuministrador = ${sql.ref(COLUMNA_EMPRESA[tipoempresa])}
            AND lower(${empresa}) IN (lower(s.nombre), lower(s.nemotecnico)))`
      : sql``;
  const { rows: filas } = await sql<FilaIndicador>`
    SELECT u.id, u.dni,
      concat_ws(' ', nullif(trim(u.nombre), ''), nullif(trim(u.apellido_1), ''),
        nullif(trim(u.apellido_2), '')) AS nombre,
      CASE WHEN u.correo_e LIKE '%@%' THEN trim(u.correo_e) END AS correo
    FROM ${personasEn(hoy)}
    WHERE ${condicion} ${filtro}
    ORDER BY u.apellido_1, u.apellido_2, u.nombre, u.id`.execute(db);
  return {
    titulo: etiqueta,
    columnas: [
      { id: "id", etiqueta: "ID" },
      { id: "nombre", etiqueta: "Nombre" },
      { id: "dni", etiqueta: "DNI" },
    ],
    filas,
    ...(clave === FILTRABLE && { empresas: await opcionesEmpresa(db, hoy) }),
  };
}
