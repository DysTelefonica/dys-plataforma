import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { FichaNc, Historial } from "../shared/ficha-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { esDeCalidad } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * Lo que tienen igual la ficha de una NC de proyecto y la de una de auditoría: acciones, tareas, documentos,
 * replanificaciones e históricos. El Access lo tiene dos veces, con las mismas reglas y otras tablas.
 */

export const ID_NO_VALIDO = "Identificador no válido.";
export const NO_EXISTE = "No existe o ya no está.";
const SOLO_CALIDAD =
  "El histórico de una no conformidad solo lo ven Calidad y los administradores.";

/** Las tablas de `noconformidades_legacy`, y cómo se lee a un responsable. */
export type Origen = {
  nc: string;
  acciones: string;
  tareas: string;
  /** El identificador de la NC, con el mismo nombre en su tabla y en la de acciones. */
  clave: string;
  documentos: string;
  replanificaciones: string;
  log: string;
  /** El fin real de una acción; «h» son los datos de sus tareas. */
  finReal: RawBuilder<unknown>;
  persona: (columna: RawBuilder<unknown>) => RawBuilder<string>;
};

/** El nombre de una auditoría, «au»: el año de inicio y el tipo (Auditoria.cls:110). */
export const NOMBRE = sql<string>`concat_ws('_', extract(year FROM au.fechainicio)::int, nullif(au.tipo, ''))`;

export const tabla = (nombre: string) => sql.table(`noconformidades_legacy.${nombre}`);

export const texto = (columna: RawBuilder<unknown>) => sql<string>`coalesce(${columna}, '')`;

/** El nombre de quien tiene ese usuario de red; vacío si no hay nadie (constructor.bas:119). */
export const nombreDe = (usuarioRed: RawBuilder<unknown>) =>
  texto(sql`(SELECT u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.usuariored <> '' AND lower(u.usuariored) = lower(${usuarioRed}) ORDER BY u.id LIMIT 1)`);

/** Del fichero, solo el nombre, como `GetFileName` (Form_FormNCProyectoDocumentos.cls:154). */
export const DOCUMENTO = sql`d.iddocumento AS id, d.documento AS titulo,
  regexp_replace(coalesce(d.nombreanexo, ''), '^.*[\\\\/]', '') AS archivo`;

/**
 * El estado de la tarea «t» (ARProyecto.cls:95-156 y ARAuditoria.cls:101-170): el día en que vence sigue activa, menos
 * en el seguimiento.
 */
export const estadoTarea = (
  hoy: string,
  vencida: RawBuilder<unknown> = sql`t.fechafinprevista < ${hoy}::date`,
) => sql`CASE
  WHEN (t.fechainicio IS NULL) <> (t.fechafinprevista IS NULL) THEN 'IRREGULAR'
  WHEN t.fechainicio IS NULL AND t.fechafinreal IS NOT NULL THEN 'IRREGULAR'
  WHEN t.fechainicio IS NULL THEN 'REGISTRADA'
  WHEN t.fechafinreal IS NOT NULL THEN 'FINALIZADA'
  WHEN ${vencida} THEN 'PTEREPLANIFICAR'
  ELSE 'ACTIVA' END`;

/**
 * Lo que se calcula de las tareas «t» de una acción. Como «h», de ahí salen su estado y sus fechas, también las que se
 * guardan (escritura.ts).
 */
export const hechosAccion = (hoy: string) => sql`min(t.fechainicio) AS inicio,
  max(t.fechafinprevista) AS previsto, max(t.fechafinreal) AS fin,
  bool_or(t.fechafinreal IS NULL) AS pendiente,
  bool_or(t.fechainicio IS NOT NULL AND t.fechafinprevista IS NULL) AS irregular,
  bool_or(t.fechafinreal IS NULL AND t.fechafinprevista < ${hoy}::date) AS vencida,
  bool_or(t.fechafinreal IS NULL AND t.fechafinprevista IS NOT NULL) AS activa`;

/** ACProyecto.cls:152-193, en su orden. Sin tareas, los hechos son nulos. */
export const ESTADO_ACCION = sql`CASE WHEN h.pendiente IS NULL THEN 'SINACCIONES'
  WHEN h.irregular THEN 'PTEREREGULARIZAR'
  WHEN h.vencida THEN 'PTEREPLANIFICAR'
  WHEN NOT h.pendiente THEN 'FINALIZADA'
  WHEN h.activa THEN 'ACTIVA'
  ELSE 'REGISTRADA' END`;

/** Por su número (Form_FormNCProyectoAcciones.cls:588-640). */
export async function leerAcciones(db: Kysely<Database>, origen: Origen, id: number, hoy: string) {
  const { log, persona } = origen;
  const { rows } = await sql<FichaNc["acciones"][number]>`
    SELECT a.idaccioncorrectiva AS id, a.naccion AS numero,
      ${texto(sql`a.accioncorrectiva`)} AS texto,
      ${persona(sql`a.responsable`)} AS responsable,
      ${dia(sql`h.inicio`)} AS inicio, ${dia(sql`h.previsto`)} AS "finPrevisto",
      ${dia(origen.finReal)} AS "finReal",
      ${texto(sql`a.notas`)} AS notas,
      (SELECT count(*)::int FROM ${tabla(log)} l
        WHERE l.idac = a.idaccioncorrectiva) AS cambios,
      ${ESTADO_ACCION} AS estado,
      coalesce(h.tareas, '[]') AS tareas
    FROM ${tabla(origen.acciones)} a
    CROSS JOIN LATERAL (
      SELECT ${hechosAccion(hoy)},
        json_agg(json_build_object(
          'id', t.idaccionrealizada, 'numero', t.naccion,
          'texto', ${texto(sql`t.accionrealizada`)},
          'responsable', ${persona(sql`t.responsable`)},
          'inicio', ${dia(sql`t.fechainicio`)},
          'finPrevisto', ${dia(sql`t.fechafinprevista`)},
          'finReal', ${dia(sql`t.fechafinreal`)},
          'notas', ${texto(sql`t.notas`)},
          'cambios', (SELECT count(*) FROM ${tabla(log)} l
            WHERE l.idar = t.idaccionrealizada),
          'estado', ${estadoTarea(hoy)},
          'documentos', (SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM (
            SELECT ${DOCUMENTO} FROM ${tabla(origen.documentos)} d
            WHERE d.idaccionrealizada = t.idaccionrealizada) x)
        ) ORDER BY t.naccion NULLS FIRST, t.idaccionrealizada) AS tareas
      FROM ${tabla(origen.tareas)} t
      WHERE t.idaccioncorrectiva = a.idaccioncorrectiva
    ) h
    WHERE ${sql.ref(`a.${origen.clave}`)} = ${id}
    ORDER BY a.naccion NULLS FIRST, a.idaccioncorrectiva`.execute(db);
  return rows;
}

/**
 * Los de la NC, también los que se conservan de una tarea eliminada, y los de sus tareas (constructor.bas:738-772). El
 * Access no los ordena.
 */
export async function leerDocumentos(db: Kysely<Database>, origen: Origen, id: number) {
  type Documento = FichaNc["documentos"][number];
  const { rows } = await sql<Omit<Documento, "deTareaEliminada"> & { eliminada: boolean }>`
    SELECT ${DOCUMENTO}, d.idaccionrealizada IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM ${tabla(origen.tareas)} t
      WHERE t.idaccionrealizada = d.idaccionrealizada) AS eliminada
    FROM ${tabla(origen.documentos)} d
    WHERE d.idnoconformidad = ${id} OR d.idaccionrealizada IN (
      SELECT t.idaccionrealizada FROM ${tabla(origen.tareas)} t
      JOIN ${tabla(origen.acciones)} a USING (idaccioncorrectiva)
      WHERE ${sql.ref(`a.${origen.clave}`)} = ${id})
    ORDER BY d.iddocumento`.execute(db);
  return rows.map(
    ({ eliminada, ...d }): Documento => ({ ...d, ...(eliminada && { deTareaEliminada: true }) }),
  );
}

/** constructor.bas:3220. El Access no las ordena; aquí, de la más antigua a la más reciente. */
export async function leerReplanificaciones(db: Kysely<Database>, origen: Origen, id: number) {
  const { rows } = await sql<FichaNc["replanificaciones"][number]>`
    SELECT r.idreplanificacion AS id, a.naccion AS "numeroAccion", t.naccion AS "numeroTarea",
      ${texto(sql`a.accioncorrectiva`)} AS accion, ${texto(sql`t.accionrealizada`)} AS tarea,
      ${dia(sql`r.fechareprogramacion`)} AS fecha, ${dia(sql`r.fechaprevistaalinicio`)} AS antes,
      ${dia(sql`r.fechaprevistareplanificada`)} AS despues,
      ${texto(sql`r.observaciones`)} AS observaciones
    FROM ${tabla(origen.replanificaciones)} r
    JOIN ${tabla(origen.tareas)} t USING (idaccionrealizada)
    LEFT JOIN ${tabla(origen.acciones)} a USING (idaccioncorrectiva)
    WHERE r.idnoconformidad = ${id}
    ORDER BY r.fechareprogramacion, r.idreplanificacion`.execute(db);
  return rows;
}

/** De qué es un histórico: la columna del registro que lo dice (constructor.bas:1240-1253). */
type DeQue = "nc" | "accion" | "tarea";

/** `undefined` si no existe aquello de lo que se pide. */
async function leerHistorial(
  db: Kysely<Database>,
  origen: Origen,
  de: DeQue,
  id: number,
): Promise<Historial | undefined> {
  const [donde, clave, columna] = {
    nc: [origen.nc, origen.clave, "l.idnc"],
    accion: [origen.acciones, "idaccioncorrectiva", "l.idac"],
    tarea: [origen.tareas, "idaccionrealizada", "l.idar"],
  }[de] as [string, string, string];
  const existe = await sql`SELECT 1 FROM ${tabla(donde)}
    WHERE ${sql.ref(clave)} = ${id}`.execute(db);
  if (existe.rows.length === 0) return undefined;
  const { rows } = await sql<Omit<Historial[number], "lineas"> & { linea: string }>`
    SELECT l.idlog AS id, ${texto(sql`l.titulo`)} AS titulo,
      to_char(l.fecha, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha,
      ${nombreDe(sql`l.usuario`)} AS usuario, ${texto(sql`l.linea`)} AS linea
    FROM ${tabla(origen.log)} l WHERE ${sql.ref(columna)} = ${id}
    ORDER BY l.fecha NULLS FIRST, l.idlog`.execute(db);
  // Sin las líneas en blanco (modHtmlNC.bas:261).
  return rows.map(({ linea, ...entrada }) => ({
    ...entrada,
    lineas: linea.split(/\r?\n/).filter((l) => l.trim() !== ""),
  }));
}

/** Los tres históricos de una ficha, bajo `/api/<base>`. El de la NC, solo Calidad y administradores; los otros dos, quien ve la ficha. */
export function registrarHistoriales(
  app: FastifyInstance,
  db: Kysely<Database>,
  base: string,
  origen: Origen,
): void {
  const rutas: [ruta: string, de: DeQue][] = [
    [`${base}/:id/historial`, "nc"],
    [`${base}/acciones/:id/historial`, "accion"],
    [`${base}/tareas/:id/historial`, "tarea"],
  ];
  for (const [ruta, de] of rutas) {
    app.get(ruta, async ({ identidad, params }, reply) => {
      // Form_FormNCProyectoGestion.cls:924 y 1275.
      if (!esDeCalidad(identidad) && de === "nc") {
        return reply.code(403).send({ error: SOLO_CALIDAD });
      }
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const entradas = await leerHistorial(db, origen, de, id.data);
      return entradas ?? reply.code(404).send({ error: NO_EXISTE });
    });
  }
}

/** Sin base de datos, la ficha y sus históricos responden 503. */
export function registrarSinBase(app: FastifyInstance, base: string, error: string): void {
  for (const ruta of [
    "/:id",
    "/:id/historial",
    "/acciones/:id/historial",
    "/tareas/:id/historial",
  ]) {
    app.get(`${base}${ruta}`, async (_request, reply) => reply.code(503).send({ error }));
  }
}

const vacio = (columna: RawBuilder<unknown>) => sql`coalesce(${columna}::text, '') = ''`;

/** Falta alguno de esos datos. */
export const faltaAlguno = (columnas: RawBuilder<unknown>[]) =>
  sql<boolean>`(${sql.join(columnas.map(vacio), sql` OR `)})`;

/**
 * Lo que le falta al control de eficacia de «n»: decir si lo requiere o, si ya hay algo del resultado, el resto
 * (NCProyecto.cls:1121-1192 y NCAuditoria.cls:747-818).
 */
export const FALTA_EFICACIA = sql<boolean>`(${vacio(sql`n.requierecontroleficacia`)} OR (
  SELECT count(*) FILTER (WHERE v) NOT IN (0, 3) FROM (VALUES
    (${vacio(sql`n.fechacontroleficacia`)}), (${vacio(sql`n.resultadocontroleficacia`)}),
    (${vacio(sql`n.conformecontroleficacia`)})) AS x (v)))`;

/** Las pestañas que el Access marca, con su criterio (FuncionesGenerales.bas:2098-2118 y 2189-2215). */
export function porCompletar(
  estado: FichaNc["estado"],
  falta: { general: boolean; eficacia: boolean; requiereAccion: boolean },
): FichaNc["porCompletar"] {
  if (estado === "Cerrada" || estado === "BORRADA") return [];
  const acciones =
    falta.requiereAccion &&
    ["REGISTRADA", "ACSSINTAREAS", "ENEJECUCIONFUERADEPLAZO"].includes(estado);
  return [
    ...(falta.general ? (["general"] as const) : []),
    ...(acciones ? (["acciones"] as const) : []),
    ...(falta.eficacia ? (["eficacia"] as const) : []),
  ];
}
