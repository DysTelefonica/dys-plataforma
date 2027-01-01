import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import {
  type Auditorias,
  type ColumnaNcAuditoria,
  type ConsultaAuditorias,
  type ConsultaNcAuditoria,
  consultaAuditoriasSchema,
  consultaNcAuditoriaSchema,
  type OpcionesNcAuditoria,
  type PaginaNcAuditoria,
  TITULOS_TIPO,
} from "../shared/auditorias.js";
import { TITULOS_ESTADO } from "../shared/estado.js";
import { ABIERTAS } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { registrarDocumentosAuditoria } from "./documentos.js";
import { calculoAuditoria } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { registrarFichaAuditoria } from "./ficha-auditoria.js";
import { DOCUMENTO, NOMBRE, registrarSinBase } from "./ficha-comun.js";
import { esDeCalidad } from "./identidad.js";
import { CORREOS_CALIDAD, contiene, dia, noValidos } from "./nc-proyecto.js";

/*
 * «Buscar auditorías» y «Buscar NC auditorías», de solo lectura y solo para Calidad y administradores. Las citas
 * `fichero:línea` son del código del Access; «NG» es Form_FormNCAuditoriaGestion.cls.
 */

const RUTA_AUDITORIAS = "/api/auditorias";
const RUTA_NC = "/api/nc-auditoria";
const RUTA_OPCIONES = "/api/nc-auditoria/opciones";
const SIN_BASE = "Las auditorías no están disponibles: esta instalación no tiene base de datos.";
export const SOLO_CALIDAD = "Las auditorías solo las ven Calidad y los administradores.";

async function leerAuditorias(db: Kysely<Database>, c: ConsultaAuditorias): Promise<Auditorias> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (c.anio) cond.push(sql`extract(year FROM au.fechainicio) = ${c.anio}::int`);
  if (c.tipo) cond.push(sql`lower(au.tipo) = lower(${c.tipo}::text)`);
  const [anios, items] = await Promise.all([
    sql<{ v: number }>`SELECT DISTINCT extract(year FROM fechainicio)::int AS v
      FROM noconformidades_legacy.tbauditorias WHERE fechainicio IS NOT NULL
      ORDER BY v DESC`.execute(db),
    // La más reciente, la primera (constructor.bas:5253).
    sql<Auditorias["items"][number]>`
      SELECT au.idauditoria AS id, ${NOMBRE} AS nombre, coalesce(au.tipo, '') AS tipo,
        ${dia(sql`au.fechainicio`)} AS inicio, ${dia(sql`au.fechafin`)} AS fin,
        (SELECT count(*)::int FROM noconformidades_legacy.tbnoconformidadesauditoria n
          WHERE n.idauditoria = au.idauditoria) AS "noConformidades",
        (SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM (
          SELECT ${DOCUMENTO} FROM noconformidades_legacy.tbdocumentosauditorias d
          WHERE d.idauditoria = au.idauditoria) x) AS documentos
      FROM noconformidades_legacy.tbauditorias au
      WHERE ${sql.join(cond, sql` AND `)}
      ORDER BY au.idauditoria DESC`.execute(db),
  ]);
  return { anios: anios.rows.map((r) => r.v), items: items.rows };
}

type ConsultaLista = Omit<ConsultaNcAuditoria, "page" | "size">;

/** Todos los filtros menos el estado, que además se cuenta aparte. Un texto vacío no filtra. */
function condiciones(c: ConsultaLista): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (c.auditoria) cond.push(sql`n.idauditoria = ${c.auditoria}`);
  if (c.tipo) cond.push(sql`n.tipo = ${c.tipo}`);
  if (c.descripcion) cond.push(contiene(sql`n.descripcion`, c.descripcion));
  // Se guarda por su nombre (NCAuditoria.cls:24).
  if (c.responsable) {
    cond.push(sql`lower(n.responsableimplantacion) IN (SELECT lower(nullif(u.nombre, ''))
      FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${c.responsable})`);
  }
  // NG:860-862.
  if (c.requiereControl) {
    const valor = c.requiereControl === "si" ? "sí" : "no";
    cond.push(sql`lower(n.requierecontroleficacia) = ${valor}`);
  }
  // NG:867-873: lo vacío es «No».
  if (c.controlDescrito) {
    cond.push(sql`(coalesce(n.controleficacia, '') <> '') = ${c.controlDescrito === "si"}`);
  }
  // constructor.bas:6239-6249.
  if (c.q) {
    cond.push(sql`(${contiene(sql`n.descripcion`, c.q)}
      OR ${contiene(sql`n.causaraiz`, c.q)}
      OR EXISTS (SELECT 1 FROM noconformidades_legacy.tbncauditoriaaccioncorrectivas a
        LEFT JOIN noconformidades_legacy.tbncauditoriaaccionesrealizadas t USING (idaccioncorrectiva)
        WHERE a.id = n.id
          AND (${contiene(sql`a.accioncorrectiva`, c.q)} OR ${contiene(sql`t.accionrealizada`, c.q)})))`);
  }
  return sql`${sql.join(cond, sql` AND `)}`;
}

function condicionEstado({ estado }: ConsultaLista): RawBuilder<SqlBool> {
  if (!estado) return sql`true`;
  return estado === ABIERTAS ? sql`calculo.abierta` : sql`calculo.estado = ${estado}`;
}

const titulo = (titulos: object, clave: RawBuilder<unknown>) =>
  sql`${JSON.stringify(titulos)}::jsonb ->> ${clave}`;
/** El número se guarda como texto: «10» va detrás de «9». */
const NUMERO = sql`lpad(n.numero, 10, '0')`;

/** Solo se ordena por lo que hay aquí. El estado y el tipo, por el título que se lee. */
const ORDEN: Record<ColumnaNcAuditoria, RawBuilder<unknown>[]> = {
  auditoria: [NOMBRE, NUMERO],
  descripcion: [sql`n.descripcion`],
  tipo: [titulo(TITULOS_TIPO, sql`n.tipo`), NUMERO],
  responsable: [sql`nullif(n.responsableimplantacion, '')`],
  estado: [titulo(TITULOS_ESTADO, sql`calculo.estado`)],
  apertura: [sql`n.fechaapertura`],
  cierre: [sql`calculo.fechacierre`],
};

const desdeNc = (hoy: string) => sql`noconformidades_legacy.tbnoconformidadesauditoria n
  JOIN ${calculoAuditoria(hoy)} ON calculo.id = n.id`;

function ordenar({ sort, dir }: ConsultaLista) {
  const sentido = dir === "desc" ? sql`DESC NULLS LAST` : sql`ASC NULLS LAST`;
  return sql`${sql.join(ORDEN[sort].map((columna) => sql`${columna} ${sentido}`))}, n.id`;
}

/** Todas las que cumplen los filtros, en el orden de la lista. */
export async function idsDeListaAuditoria(db: Kysely<Database>, c: ConsultaLista) {
  const { rows } = await sql<{ id: number }>`SELECT n.id FROM ${desdeNc(hoyEnMadrid())}
    LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria
    WHERE ${condiciones(c)} AND ${condicionEstado(c)} ORDER BY ${ordenar(c)}`.execute(db);
  return rows.map((r) => r.id);
}

async function buscar(db: Kysely<Database>, c: ConsultaNcAuditoria): Promise<PaginaNcAuditoria> {
  const desde = desdeNc(hoyEnMadrid());
  const donde = condiciones(c);
  const enEstado = condicionEstado(c);
  const [recuento, filas] = await Promise.all([
    sql<{ total: number; todas: number }>`
      SELECT (count(*) FILTER (WHERE ${enEstado}))::int AS total, count(*)::int AS todas
      FROM ${desde} WHERE ${donde}`.execute(db),
    sql<PaginaNcAuditoria["items"][number]>`
      SELECT n.id, ${NOMBRE} AS auditoria, coalesce(n.numero, '') AS numero,
        coalesce(n.descripcion, '') AS descripcion, coalesce(n.tipo, '') AS tipo,
        coalesce(n.responsableimplantacion, '') AS responsable, calculo.estado,
        ${dia(sql`n.fechaapertura`)} AS apertura, ${dia(sql`calculo.fechacierre`)} AS cierre
      FROM ${desde}
      LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria
      WHERE ${donde} AND ${enEstado}
      ORDER BY ${ordenar(c)}
      LIMIT ${c.size} OFFSET ${(c.page - 1) * c.size}`.execute(db),
  ]);
  const { total, todas } = recuento.rows[0] ?? { total: 0, todas: 0 };
  return {
    total,
    page: c.page,
    size: c.size,
    paginas: Math.ceil(total / c.size),
    enOtrosEstados: c.estado ? todas - total : null,
    items: filas.rows,
  };
}

async function leerOpciones(db: Kysely<Database>): Promise<Omit<OpcionesNcAuditoria, "inicial">> {
  type Opcion = { id: number; nombre: string };
  const [auditorias, responsables] = await Promise.all([
    sql<Opcion>`SELECT au.idauditoria AS id, ${NOMBRE} AS nombre
      FROM noconformidades_legacy.tbauditorias au ORDER BY au.idauditoria DESC`.execute(db),
    // Solo los de Calidad (FuncionesGenerales.bas:2841-2852).
    sql<Opcion>`SELECT u.id, u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.correousuario IN (${CORREOS_CALIDAD})
      ORDER BY u.nombre, u.id`.execute(db),
  ]);
  return { auditorias: auditorias.rows, responsables: responsables.rows };
}

/** `raizAnexos`: la carpeta de sus documentos. */
export function registrarAuditorias(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  raizAnexos: string | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    registrarDocumentosAuditoria(rutas, db, raizAnexos);
    if (!db) {
      for (const url of [RUTA_AUDITORIAS, RUTA_NC, RUTA_OPCIONES]) {
        rutas.get(url, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      }
      registrarSinBase(rutas, RUTA_NC, SIN_BASE);
      return;
    }

    rutas.get(RUTA_AUDITORIAS, async (request, reply) => {
      const consulta = consultaAuditoriasSchema.safeParse(request.query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      return leerAuditorias(db, consulta.data);
    });

    rutas.get(RUTA_NC, async (request, reply) => {
      const consulta = consultaNcAuditoriaSchema.safeParse(request.query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      return buscar(db, consulta.data);
    });

    rutas.get(RUTA_OPCIONES, async ({ identidad }): Promise<OpcionesNcAuditoria> => {
      return {
        ...(await leerOpciones(db)),
        // Form_Form0BDOpcionesAuditorias.cls:129-134: también si no está entre los responsables. Un técnico no llega aquí.
        inicial: { estado: ABIERTAS, responsable: Number(identidad?.usuarioId) || undefined },
      };
    });
    registrarFichaAuditoria(rutas, db);
  });
}
