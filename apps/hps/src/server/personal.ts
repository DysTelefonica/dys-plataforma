import { type Kysely, type RawBuilder, sql } from "kysely";
import { z } from "zod";
import type { ConsultaParams } from "./consultas.js";
import type { Database } from "./db.js";

/** Scope key (also its SQL alias) and its certified `tipohps` value. */
const TIPOHPS = { nacional: "Nacional", otan: "OTAN", ue: "UE", esa: "ESA" } as const;
export type Ambito = keyof typeof TIPOHPS;
const AMBITOS = Object.keys(TIPOHPS) as Ambito[];

export type FilaPersonal = {
  id: number;
  dni: string | null;
  usuario: string;
  empresaUsuario: string | null;
  empresaTramitadora: string | null;
  expediente: string | null;
  hps: Record<Ambito, { estado: string | null; motivoIrregular: string | null }>;
  requiereCurso: boolean;
  semaforoVerde: boolean;
  referenciaBaja: string | null;
};

/** State filter (lower case) and the per-scope flag of the `hps` CTE it reads. */
const FLAG_ESTADO = {
  activo: "activo",
  "a punto de caducar": "a_punto",
  caducada: "caducada",
  solicitada: "solicitada",
  baja: "con_baja",
  "sin orden de renovación": "renovacion_si",
  "pendiente de renovación": "pendiente",
  irregular: "irregular",
} as const;
type EstadoConFlag = keyof typeof FLAG_ESTADO;
const NO_POSEE = "no posee";

// PostgreSQL text cannot hold NUL and legacy ids are int4: reject both here instead of failing in SQL.
const campoLargo = z
  .string()
  .min(1)
  .refine((v) => !v.includes("\0"));
const campoTexto = campoLargo.max(255);
const campoId = z.coerce.number().int().positive().max(2_147_483_647);

export const ESQUEMA = z
  .strictObject({
    estado: z
      .string()
      .toLowerCase()
      .pipe(z.enum([NO_POSEE, ...(Object.keys(FLAG_ESTADO) as EstadoConFlag[])])),
    nombre: campoTexto,
    dni: campoTexto,
    idexpediente: campoId,
    // By name, as the legacy does: the certified schema does not make supplier names unique.
    empresausuario: campoTexto,
    empresatramitadora: campoTexto,
    // The chains offered come from every expediente and can be longer than the stored column.
    cadenacontratistas: campoLargo,
    motivo: campoTexto,
    referenciabaja: campoTexto,
    nacional: campoTexto,
    otan: campoTexto,
    ue: campoTexto,
    esa: campoTexto,
    especialidad: campoTexto,
    operador: z.enum(["Y", "O"]),
  })
  .partial();
type Filtros = z.infer<typeof ESQUEMA>;

/** `LIKE` pattern that contains the typed text, with its wildcards taken literally. */
export const patronLiteral = (texto: string) => `%${texto.replace(/[\\%_]/g, "\\$&")}%`;

type Condicion = RawBuilder<unknown>;
const unir = (condiciones: Condicion[], operador: "AND" | "OR"): Condicion =>
  sql`(${sql.join(condiciones, sql.raw(` ${operador} `))})`;
const igual = (columna: string, valor: string): Condicion =>
  sql`lower(${sql.ref(columna)}) = lower(${valor})`;
const enAlgunAmbito = (condicion: (ambito: Ambito) => Condicion) =>
  unir(AMBITOS.map(condicion), "OR");
const sinFila = (ambito: Ambito): Condicion => sql`${sql.ref(`${ambito}.idusuario`)} IS NULL`;

function condicionEstado(estado: NonNullable<Filtros["estado"]>): Condicion {
  // A missing ESA row does not count as «No Posee».
  if (estado === NO_POSEE) return unir([sinFila("nacional"), sinFila("otan"), sinFila("ue")], "OR");
  return enAlgunAmbito((a) => sql`${sql.ref(`${a}.${FLAG_ESTADO[estado]}`)}`);
}

/** Every filter combines with AND; only grades and speciality share the chosen Y/O operator. */
function condiciones(f: Filtros): Condicion[] {
  const lista: Condicion[] = [];
  if (f.estado) lista.push(condicionEstado(f.estado));
  if (f.nombre) {
    lista.push(
      sql`concat(p.nombre, ' ', p.apellido_1, ' ', p.apellido_2) ILIKE ${patronLiteral(f.nombre)} ESCAPE '\\'`,
    );
  }
  if (f.dni) lista.push(igual("p.dni", f.dni));
  if (f.idexpediente) lista.push(sql`p.idexpediente = ${f.idexpediente}`);
  if (f.empresausuario) lista.push(igual("eu.nombre", f.empresausuario));
  if (f.empresatramitadora) lista.push(igual("et.nombre", f.empresatramitadora));
  if (f.cadenacontratistas) lista.push(igual("p.cadenacontratistas", f.cadenacontratistas));
  if (f.motivo) lista.push(igual("p.motivo_hps", f.motivo));
  if (f.referenciabaja) lista.push(igual("p.referenciabaja", f.referenciabaja));

  const habilitacion: Condicion[] = [];
  for (const a of AMBITOS) {
    const grado = f[a];
    if (grado)
      habilitacion.push(grado.toLowerCase() === NO_POSEE ? sinFila(a) : igual(`${a}.grado`, grado));
  }
  const { especialidad } = f;
  if (especialidad)
    habilitacion.push(enAlgunAmbito((a) => igual(`${a}.especialidad`, especialidad)));
  if (habilitacion.length > 0) lista.push(unir(habilitacion, f.operador === "Y" ? "AND" : "OR"));
  return lista;
}

/**
 * CTEs shared by the staff list and the counters, up to `flags`: one row per habilitation with its
 * legacy state. Days are Europe/Madrid calendar days. `ubaja` already covers any scope with
 * `f_baja`, so the flags that require "not withdrawn" only check `ubaja`.
 */
const conFlags = (hoy: Date): Condicion => sql`
    WITH dia AS (
      SELECT (${hoy.toISOString()}::timestamptz AT TIME ZONE 'Europe/Madrid')::date AS hoy
    ),
    fechas AS (
      SELECT h.idusuario, h.tipohps, h.grado, h.especialidad, dia.hoy,
        (dia.hoy + interval '9 months')::date AS limite,
        h.f_concesion::date AS fc, h.f_caducidad::date AS fk, h.f_solicitud::date AS fs,
        h.f_baja IS NOT NULL AS con_baja, lower(h.renovacion) AS renovacion,
        h.grado <> '' AND EXISTS (
          SELECT FROM hpst_legacy.tbhpsgrado g
          WHERE g.tipohps = h.tipohps AND lower(g.grado) = lower(h.grado)
        ) AS con_grado
      FROM hpst_legacy.tbhps h CROSS JOIN dia
    ),
    resumen AS (
      SELECT idusuario, bool_or(fc IS NOT NULL) AS con_concesion,
        bool_or(con_baja OR (renovacion = 'no' AND fk < hoy)) AS con_baja
      FROM fechas GROUP BY idusuario
    ),
    persona AS (
      SELECT u.*, u.f_baja IS NOT NULL OR coalesce(r.con_baja, false) AS ubaja,
        coalesce(r.con_concesion, false) AND u.f_curso IS NULL AS sin_curso
      FROM hpst_legacy.tbusuarios u LEFT JOIN resumen r ON r.idusuario = u.id
    ),
    flags AS (
      SELECT f.*, p.ubaja,
        NOT p.ubaja AND fc IS NOT NULL AND fk >= hoy AS activo,
        NOT p.ubaja AND fk BETWEEN hoy AND limite AS a_punto,
        NOT p.ubaja AND fc IS NOT NULL AND fk < hoy AS caducada,
        NOT p.ubaja AND fs IS NOT NULL AS solicitada,
        f.renovacion = 'sí' AS renovacion_si,
        NOT p.ubaja AND f.renovacion IS DISTINCT FROM 'no'
          AND fs IS NOT NULL AND fk IS NOT NULL AS pendiente
      FROM fechas f JOIN persona p ON p.id = f.idusuario
    )`;

/** Habilitations that meet the «Activo» state on the day of `hoy`. */
export async function contarHabilitacionesActivas(db: Kysely<Database>, hoy: Date) {
  const { rows } = await sql<{ n: number }>`${conFlags(hoy)}
    SELECT count(*)::int AS n FROM flags WHERE activo`.execute(db);
  return rows[0]?.n ?? 0;
}

/** Active staff list with the state computed per scope; `hoy` is injectable for deterministic tests. */
export async function consultaPersonal(
  db: Kysely<Database>,
  params: ConsultaParams,
  hoy: Date = new Date(),
): Promise<FilaPersonal[]> {
  const { success, data } = ESQUEMA.safeParse(params);
  if (!success) throw Object.assign(new Error("La petición no es válida."), { statusCode: 400 });
  const filtro = condiciones(data);

  const { rows } = await sql<FilaPersonal>`
    ${conFlags(hoy)},
    motivos AS (
      SELECT *,
        CASE
          WHEN ubaja THEN NULL
          WHEN renovacion = 'no' AND solicitada THEN 'HPS Solicitada con Renovación No'
          WHEN fc IS NOT NULL AND fk IS NULL THEN 'HPS Con Fecha de Concesión y no de Caducidad'
          WHEN fc IS NULL AND fk IS NOT NULL THEN 'HPS Con Fecha de Caducidad y no de Concesión'
          WHEN fc > fk THEN 'HPS Con Fecha de Caducidad anterior a la de Concesión'
          WHEN fc IS NOT NULL AND con_grado IS NOT TRUE
            THEN 'HPS Con Fecha de Concesión y de Caducidad sin Grado reconocido'
          WHEN fs < fc THEN 'HPS Activo con Fecha de solicitud anterior a la de concesión'
          WHEN solicitada AND con_grado IS NOT TRUE
            THEN 'HPS Con Fecha de Solicitud sin Grado reconocido'
        END AS motivo,
        CASE
          WHEN ubaja THEN NULL
          WHEN a_punto AND renovacion = 'no' THEN 'A punto de Caducar con Renovación No'
          WHEN a_punto AND solicitada THEN 'A punto de Caducar con Renovación<>No Con Solicitud'
          WHEN a_punto THEN 'A punto de Caducar con Renovación<>No Sin Solicitud'
          WHEN caducada AND solicitada THEN 'Caducada con Renovación<>No Con Solicitud'
          WHEN caducada THEN 'Caducada con Renovación<>No Sin Solicitud'
          WHEN activo AND solicitada THEN 'Activo con Solicitud'
          WHEN activo THEN 'Activo sin Solicitud'
          WHEN renovacion = 'no' THEN 'Caducada con Renovación No'
          WHEN solicitada THEN 'Solicitud Nueva'
          ELSE 'Pendiente de Renovación'
        END AS estado
      FROM flags
    ),
    hps AS (SELECT *, motivo IS NOT NULL AS irregular FROM motivos)
    SELECT p.id, p.dni, trim(concat(p.nombre, ' ', p.apellido_1, ' ', p.apellido_2)) AS usuario,
      eu.nombre AS "empresaUsuario", et.nombre AS "empresaTramitadora", e.codexp AS expediente,
      json_build_object(${sql.join(
        AMBITOS.map(
          (a) => sql`${sql.lit(a)}, json_build_object(
            'estado', ${sql.ref(`${a}.estado`)}, 'motivoIrregular', ${sql.ref(`${a}.motivo`)})`,
        ),
      )}) AS hps,
      p.sin_curso AS "requiereCurso",
      NOT p.sin_curso AND coalesce(${enAlgunAmbito((a) => sql.ref(`${a}.activo`))}, false)
        AS "semaforoVerde",
      p.referenciabaja AS "referenciaBaja"
    FROM persona p
    LEFT JOIN expedientes_legacy.tbsuministradores eu ON eu.idsuministrador = p.idempresausuario
    LEFT JOIN expedientes_legacy.tbsuministradores et ON et.idsuministrador = p.idempresahps
    LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = p.idexpediente
    ${sql.join(
      AMBITOS.map(
        (a) => sql`LEFT JOIN hps ${sql.id(a)}
          ON ${sql.ref(`${a}.idusuario`)} = p.id AND ${sql.ref(`${a}.tipohps`)} = ${TIPOHPS[a]}`,
      ),
      sql` `,
    )}
    ${filtro.length > 0 ? sql`WHERE ${unir(filtro, "AND")}` : sql``}
    ORDER BY p.apellido_1, p.apellido_2, p.nombre, p.id`.execute(db);
  return rows;
}
