import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import { TITULOS_TAREA } from "../shared/ficha-proyecto.js";
import { type Resumen, RUTA_RESUMEN } from "../shared/resumen.js";
import {
  AMBITOS,
  type Ambito,
  type ConsultaExcelTareas,
  type ConsultaRevision,
  type ConsultaTareas,
  type Contador,
  consultaExcelTareasSchema,
  consultaRevisionSchema,
  consultaTareasSchema,
  type InicialSeguimiento,
  type PaginaRevision,
  type PaginaTareas,
  PENDIENTES,
  type Revision,
} from "../shared/seguimiento.js";
import type { Database } from "./db.js";
import { calculoAuditoria, calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { estadoTarea, NOMBRE, nombreDe, texto } from "./ficha-comun.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { CORREOS_CALIDAD, dia, noValidos, TEXTO_EXPEDIENTE } from "./nc-proyecto.js";

/*
 * «Seguimiento», de solo lectura, con las consultas del Access: qué tareas y qué NC están pendientes. El Access guarda
 * estados al abrirlo (constructor.bas:3563-3618); aquí se calculan. Las citas `fichero:línea` son del código del Access.
 */

const RUTA_EXCEL = "/api/seguimiento/proyecto/tareas/exportar.xlsx";
const SIN_BASE = "El seguimiento no está disponible: esta instalación no tiene base de datos.";
const SOLO_CALIDAD = "Las auditorías solo las ven Calidad y los administradores.";
const SIN_CONTADOR = "El contador es solo para Calidad y administradores.";

/** «n» es la NC; «calculo», su estado; «e», el expediente; «au», la auditoría. */
type Origen = {
  /** Desde la NC, con lo que la nombra. */
  nc: (hoy: string) => RawBuilder<unknown>;
  acciones: RawBuilder<unknown>;
  tareas: RawBuilder<unknown>;
  /** El identificador de la NC en su tabla y en la de acciones. */
  id: RawBuilder<unknown>;
  deLaAccion: RawBuilder<unknown>;
  nombre: RawBuilder<unknown>;
  expediente: RawBuilder<unknown>;
  tipo: RawBuilder<unknown>;
  responsableNc: RawBuilder<string>;
  responsableTarea: RawBuilder<string>;
  calidad: RawBuilder<string>;
  /** Las cinco listas de «Rev. Estados»; «h» son los hechos de sus acciones y tareas. */
  revisiones: (hoy: string) => Record<Revision, RawBuilder<SqlBool>>;
};

const ORIGENES: Record<Ambito, Origen> = {
  proyecto: {
    // Una NC sin expediente no sale (constructor.bas:4053).
    nc: (hoy) => sql`noconformidades_legacy.tbnoconformidades n
      JOIN ${calculoProyecto(hoy)} ON calculo.id = n.idnoconformidad
      LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente
      LEFT JOIN noconformidades_legacy.tbtiposncproyectos ti ON ti.idtipo = n.idtipo`,
    acciones: sql`noconformidades_legacy.tbncaccioncorrectivas`,
    tareas: sql`noconformidades_legacy.tbncaccionesrealizadas`,
    id: sql`n.idnoconformidad`,
    deLaAccion: sql`a.idnoconformidad`,
    nombre: sql`n.codigonoconformidad`,
    expediente: texto(TEXTO_EXPEDIENTE),
    tipo: texto(sql`ti.tipologia`),
    responsableNc: nombreDe(sql`n.responsabletelefonica`),
    responsableTarea: nombreDe(sql`t.responsable`),
    calidad: texto(sql`n.responsablecalidad`),
    // constructor.bas:4057, 4190, 4383, 6505 y 4257.
    revisiones: (hoy) => ({
      REGISTRADA: sql`h.id IS NULL`,
      ACSSINTAREAS: sql`h.sintareas AND calculo.fechacierre IS NULL`,
      CERRADAPTECE: sql`h.terminada AND n.fechacontroleficacia IS NULL
        AND n.fechaprevistacontroleficacia IS NOT NULL`,
      CERRADAPTECECADUCADA: sql`h.terminada AND n.fechacontroleficacia IS NULL
        AND n.fechaprevistacontroleficacia <= ${hoy}::date`,
      CERRADACENOCONFORME: sql`h.terminada AND lower(n.conformecontroleficacia) = 'no'`,
    }),
  },
  auditoria: {
    nc: (hoy) => sql`noconformidades_legacy.tbnoconformidadesauditoria n
      JOIN ${calculoAuditoria(hoy)} ON calculo.id = n.id
      JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria`,
    acciones: sql`noconformidades_legacy.tbncauditoriaaccioncorrectivas`,
    tareas: sql`noconformidades_legacy.tbncauditoriaaccionesrealizadas`,
    id: sql`n.id`,
    deLaAccion: sql`a.id`,
    nombre: sql`concat(${NOMBRE}, ' · ', n.numero)`,
    expediente: sql`''`,
    tipo: texto(sql`n.tipo`),
    // También en las tareas, el de la NC (VariablesGlobales.bas:601).
    responsableNc: texto(sql`n.responsableimplantacion`),
    responsableTarea: texto(sql`n.responsableimplantacion`),
    calidad: sql`''`,
    // constructor.bas:4450, 4582, 4650, 6523 y 4775.
    revisiones: (hoy) => {
      const accion = sql`lower(n.requiereaccioncorrectiva) = 'sí'`;
      const control = sql`lower(n.requierecontroleficacia) = 'sí' AND h.terminada`;
      return {
        REGISTRADA: sql`h.id IS NULL AND ${accion}`,
        ACSSINTAREAS: sql`h.sintareas AND ${accion}`,
        CERRADAPTECE: sql`${control} AND nullif(n.resultadocontroleficacia, '') IS NULL`,
        CERRADAPTECECADUCADA: sql`${control} AND n.fechacontroleficacia IS NULL
          AND n.fechaprevistacontroleficacia <= ${hoy}::date`,
        CERRADACENOCONFORME: sql`${control} AND n.fechacontroleficacia IS NOT NULL
          AND lower(n.conformecontroleficacia) = 'no'`,
      };
    },
  },
};

/** Ni borrada ni cerrada del todo (modSeguimientoPendientes.bas:25-35). */
const VIGENTE = sql<SqlBool>`(n.borrado = 0 AND calculo.estado <> 'Cerrada')`;

const cualquiera = (cond: RawBuilder<SqlBool>[]) =>
  sql<SqlBool>`(${sql.join(
    cond.map((c) => sql`(${c})`),
    sql` OR `,
  )})`;

/** Alguna acción sin tareas y alguna tarea terminada. Sin acciones, no hay fila. */
const hechos = (o: Origen) => sql`LEFT JOIN (
  SELECT ${o.deLaAccion} AS id, bool_or(t.idaccionrealizada IS NULL) AS sintareas,
    bool_or(t.fechafinreal IS NOT NULL) AS terminada
  FROM ${o.acciones} a LEFT JOIN ${o.tareas} t USING (idaccioncorrectiva)
  GROUP BY ${o.deLaAccion}) h ON h.id = ${o.id}`;

const desdeTareas = (o: Origen, hoy: string) => sql`${o.nc(hoy)}
  JOIN ${o.acciones} a ON ${o.deLaAccion} = ${o.id}
  JOIN ${o.tareas} t USING (idaccioncorrectiva)`;
const desdeRevision = (o: Origen, ambito: Ambito, hoy: string) => sql`${o.nc(hoy)}
  ${hechos(o)} ${ambito === "proyecto" ? sql`JOIN (SELECT 1) uno ON e.idexpediente IS NOT NULL` : sql``}`;

/** Pendiente de replanificar: empezada, sin terminar y con el fin previsto en hoy o antes (constructor.bas:6477 y 6485). */
const tareaPendiente = (hoy: string) => sql<SqlBool>`(t.fechainicio IS NOT NULL
  AND t.fechafinprevista <= ${hoy}::date AND t.fechafinreal IS NULL AND ${VIGENTE})`;

function estadoDeTareas({ estado }: ConsultaExcelTareas, hoy: string): RawBuilder<SqlBool> {
  // También las de NC borradas (constructor.bas:3502).
  if (!estado) return sql`true`;
  // constructor.bas:3655.
  if (estado === "ACTIVA") {
    return sql`t.fechainicio IS NOT NULL AND t.fechafinprevista IS NOT NULL
      AND t.fechafinreal IS NULL`;
  }
  // constructor.bas:3960 y 3993.
  if (estado === "IRREGULAR") {
    return sql`n.borrado = 0 AND (
      (t.fechainicio IS NULL AND (t.fechafinprevista IS NOT NULL OR t.fechafinreal IS NOT NULL))
      OR (t.fechafinprevista IS NULL AND (t.fechainicio IS NOT NULL OR t.fechafinreal IS NOT NULL)))`;
  }
  return tareaPendiente(hoy);
}

const ncPendiente = (o: Origen, hoy: string) =>
  sql<SqlBool>`(${VIGENTE} AND ${cualquiera(Object.values(o.revisiones(hoy)))})`;

type ConsultaListaRevision = Omit<ConsultaRevision, "page" | "size">;

function estadoDeRevision(o: Origen, { estado }: ConsultaListaRevision, hoy: string) {
  // constructor.bas:4123.
  if (!estado) return sql<SqlBool>`n.borrado = 0`;
  if (estado === PENDIENTES) return ncPendiente(o, hoy);
  return sql<SqlBool>`(${VIGENTE} AND ${o.revisiones(hoy)[estado]})`;
}

/** Las personas se comparan por su nombre, como en el Access; llegan por su identificador. */
const esPersona = (nombre: RawBuilder<string>, id: number) =>
  sql<SqlBool>`lower(nullif(${nombre}, '')) IN (SELECT lower(u.nombre)
    FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${id})`;

function filtrar(
  o: Origen,
  ambito: Ambito,
  c: ConsultaExcelTareas | ConsultaListaRevision,
  responsable: RawBuilder<string>,
): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (c.responsable) cond.push(esPersona(responsable, c.responsable));
  if (ambito === "proyecto" && c.calidad) cond.push(esPersona(o.calidad, c.calidad));
  if (ambito === "proyecto" && c.expediente) cond.push(sql`n.idexpediente = ${c.expediente}`);
  if (ambito === "auditoria" && c.auditoria) cond.push(sql`n.idauditoria = ${c.auditoria}`);
  return sql`${sql.join(cond, sql` AND `)}`;
}

async function paginar<F>(
  db: Kysely<Database>,
  c: { page: number; size: number },
  columnas: RawBuilder<unknown>,
  desde: RawBuilder<unknown>,
  donde: RawBuilder<SqlBool>,
  orden: RawBuilder<unknown>,
) {
  const [recuento, filas] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total FROM ${desde} WHERE ${donde}`.execute(db),
    sql<F>`SELECT ${columnas} FROM ${desde} WHERE ${donde} ORDER BY ${orden}
      LIMIT ${c.size} OFFSET ${(c.page - 1) * c.size}`.execute(db),
  ]);
  const total = recuento.rows[0]?.total ?? 0;
  const { page, size } = c;
  return { total, page, size, paginas: Math.ceil(total / size), items: filas.rows };
}

const ORDEN_TAREAS = sql`t.fechafinprevista NULLS LAST, t.idaccionrealizada`;

/** El Access no ordena ninguna de las dos listas. Las tareas van por su fin previsto, como en el diseño. */
const leerTareas = (
  db: Kysely<Database>,
  ambito: Ambito,
  c: ConsultaTareas,
): Promise<PaginaTareas> => {
  const o = ORIGENES[ambito];
  const hoy = hoyEnMadrid();
  // Solo con este filtro, la que vence hoy sale también como pendiente (Form_FormNCProyectoSeguimientoTareas.cls:532-538
  // y Form_FormNCAuditoriaSeguimientoTareas.cls:253-263).
  const pendientes = c.estado === PENDIENTES || c.estado === "PTEREPLANIFICAR";
  const estado = pendientes ? sql`'PTEREPLANIFICAR'` : estadoTarea(hoy);
  return paginar(
    db,
    c,
    sql`t.idaccionrealizada AS id, ${o.id} AS "ncId", ${o.nombre} AS nc,
      ${o.expediente} AS expediente, a.naccion AS "numeroAccion", t.naccion AS numero,
      ${texto(sql`t.accionrealizada`)} AS texto, ${o.tipo} AS tipo,
      ${o.responsableTarea} AS responsable, ${o.calidad} AS calidad,
      ${estado} AS estado, calculo.estado AS "estadoNc", ${dia(sql`t.fechafinprevista`)} AS prevista`,
    desdeTareas(o, hoy),
    sql`${filtrar(o, ambito, c, o.responsableTarea)} AND ${estadoDeTareas(c, hoy)}`,
    ORDEN_TAREAS,
  );
};

/** Las nueve columnas del Access, en su orden y con sus rótulos (FuncionesGenerales.bas:3965-3974). */
const COLUMNAS_EXCEL: LibroXlsx["columnas"] = [
  { cabecera: "Nemotécnico", tipo: "texto", ancho: 26 },
  { cabecera: "NC", tipo: "texto", ancho: 14 },
  { cabecera: "Nº Tarea", tipo: "texto", ancho: 10 },
  { cabecera: "Tarea", tipo: "texto", ancho: 60 },
  { cabecera: "Responsable", tipo: "texto", ancho: 26 },
  {
    cabecera: "Estado",
    tipo: "texto",
    ancho: 26,
    convertir: (v) => TITULOS_TAREA[v as keyof typeof TITULOS_TAREA],
  },
  { cabecera: "Fecha inicio", tipo: "fecha", ancho: 13 },
  { cabecera: "Fecha prev. cierre", tipo: "fecha", ancho: 17 },
  { cabecera: "Tipo NC", tipo: "texto", ancho: 30 },
];

/** Todas las que cumplen los filtros, hasta el tope; cada fila lleva cuántas son en total. */
async function filasExcel(db: Kysely<Database>, c: ConsultaExcelTareas, hoy: string) {
  const o = ORIGENES.proyecto;
  const { rows } = await sql<Record<string, string | null> & { total: number }>`
    SELECT coalesce(nullif(e.nemotecnico, ''), e.codexp) AS c0, ${o.nombre} AS c1,
      lpad(t.naccion::text, greatest(2, length(t.naccion::text)), '0') AS c2,
      t.accionrealizada AS c3, ${o.responsableTarea} AS c4, ${estadoTarea(hoy)} AS c5,
      ${dia(sql`t.fechainicio`)} AS c6, ${dia(sql`t.fechafinprevista`)} AS c7, ${o.tipo} AS c8,
      (count(*) OVER ())::int AS total
    FROM ${desdeTareas(o, hoy)}
    WHERE ${filtrar(o, "proyecto", c, o.responsableTarea)} AND ${estadoDeTareas(c, hoy)}
    ORDER BY ${ORDEN_TAREAS}
    LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db);
  return rows;
}

/** La NC de cada tarea que cumple los filtros, en el orden de la lista (modInformeSeguimiento.bas:92-114). */
export async function idsDeTareasProyecto(db: Kysely<Database>, c: ConsultaExcelTareas) {
  const o = ORIGENES.proyecto;
  const hoy = hoyEnMadrid();
  const { rows } = await sql<{ id: number }>`SELECT ${o.id} AS id FROM ${desdeTareas(o, hoy)}
    WHERE ${filtrar(o, "proyecto", c, o.responsableTarea)} AND ${estadoDeTareas(c, hoy)}
    ORDER BY ${ORDEN_TAREAS}`.execute(db);
  return rows.map((r) => r.id);
}

/** Todas las que cumplen los filtros, en el orden de la lista. */
export async function idsDeRevisionProyecto(db: Kysely<Database>, c: ConsultaListaRevision) {
  const o = ORIGENES.proyecto;
  const hoy = hoyEnMadrid();
  const { rows } = await sql<{ id: number }>`
    SELECT ${o.id} AS id FROM ${desdeRevision(o, "proyecto", hoy)}
    WHERE ${filtrar(o, "proyecto", c, o.responsableNc)} AND ${estadoDeRevision(o, c, hoy)}
    ORDER BY ${o.nombre}, ${o.id}`.execute(db);
  return rows.map((r) => r.id);
}

const leerRevision = (
  db: Kysely<Database>,
  ambito: Ambito,
  c: ConsultaRevision,
): Promise<PaginaRevision> => {
  const o = ORIGENES[ambito];
  const hoy = hoyEnMadrid();
  return paginar(
    db,
    c,
    sql`${o.id} AS id, ${o.id} AS "ncId", ${o.nombre} AS nc, ${o.expediente} AS expediente,
      ${texto(sql`n.descripcion`)} AS descripcion, ${o.responsableNc} AS responsable,
      ${o.calidad} AS calidad, calculo.estado`,
    desdeRevision(o, ambito, hoy),
    sql`${filtrar(o, ambito, c, o.responsableNc)} AND ${estadoDeRevision(o, c, hoy)}`,
    sql`${o.nombre}, ${o.id}`,
  );
};

/** El identificador de la Lanzadera; el de la identidad de desarrollo no es un número. */
const idDe = ({ usuarioId }: Identidad) => Number(usuarioId) || 0;

/**
 * FuncionesGenerales.bas:120-160 y getColSeguimientoPorUsuario: tareas pendientes más NC pendientes. Las propias son, en
 * proyecto, las de su NC como responsable de Calidad, también las tareas; en auditoría, las de su NC como responsable de
 * implantación. Un administrador las sigue todas.
 */
async function contar(db: Kysely<Database>, identidad: Identidad): Promise<Contador> {
  const hoy = hoyEnMadrid();
  const cuenta = async (ambito: Ambito) => {
    const o = ORIGENES[ambito];
    const suya =
      identidad.rol === "administrador"
        ? sql<SqlBool>`true`
        : esPersona(ambito === "proyecto" ? o.calidad : o.responsableNc, idDe(identidad));
    const { rows } = await sql<{ propios: number; total: number }>`
      SELECT (count(*) FILTER (WHERE suya))::int AS propios, count(*)::int AS total FROM (
        SELECT ${suya} AS suya FROM ${desdeTareas(o, hoy)} WHERE ${tareaPendiente(hoy)}
        UNION ALL
        SELECT ${suya} FROM ${desdeRevision(o, ambito, hoy)} WHERE ${ncPendiente(o, hoy)}
      ) pendientes`.execute(db);
    return rows[0] ?? { propios: 0, total: 0 };
  };
  const [proyecto, auditoria] = await Promise.all([cuenta("proyecto"), cuenta("auditoria")]);
  return { proyecto, auditoria };
}

/**
 * Un técnico empieza por aquello de lo que es responsable; quien está en la lista de Calidad, por lo suyo
 * (Form_FormNCProyectoSeguimientoNC.cls:362-386 y Form_FormNCAuditoriaSeguimientoNC.cls:161-181).
 */
async function leerInicial(
  db: Kysely<Database>,
  ambito: Ambito,
  identidad: Identidad,
): Promise<InicialSeguimiento> {
  const id = idDe(identidad);
  if (identidad.rol === "tecnico") return { responsable: id };
  const { rows } = await sql`SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.id = ${id} AND u.correousuario IN (${CORREOS_CALIDAD})`.execute(db);
  if (rows.length === 0) return {};
  return ambito === "proyecto" ? { calidad: id } : { responsable: id };
}

const URGENTES = "Son urgentes las tareas que vencen hoy o ya han vencido.";

/** Lo mismo que suma «Inicio» (Inicio.tsx): las dos listas pendientes, con los filtros con los que empieza la persona. */
async function resumir(db: Kysely<Database>, identidad: Identidad): Promise<Resumen> {
  const hoy = hoyEnMadrid();
  const contarEn = async (ambito: Ambito) => {
    const o = ORIGENES[ambito];
    const inicial = await leerInicial(db, ambito, identidad);
    const c = { ...inicial, estado: PENDIENTES } as const;
    const { rows } = await sql<{ tareas: number; revision: number }>`SELECT
      (SELECT count(*) FROM ${desdeTareas(o, hoy)}
        WHERE ${filtrar(o, ambito, c, o.responsableTarea)} AND ${estadoDeTareas(c, hoy)})::int AS tareas,
      (SELECT count(*) FROM ${desdeRevision(o, ambito, hoy)}
        WHERE ${filtrar(o, ambito, c, o.responsableNc)} AND ${estadoDeRevision(o, c, hoy)})::int AS revision`.execute(
      db,
    );
    const { tareas = 0, revision = 0 } = rows[0] ?? {};
    return { tareas, revision, suyo: Object.keys(inicial).length > 0 };
  };
  const deCalidad = esDeCalidad(identidad);
  const cuentas = await Promise.all((deCalidad ? AMBITOS : (["proyecto"] as const)).map(contarEn));
  const urgentes = cuentas.reduce((suma, { tareas }) => suma + tareas, 0);
  let deQue = "Las tareas y no conformidades de proyecto a su cargo.";
  if (deCalidad) {
    deQue = cuentas.some(({ suyo }) => suyo)
      ? "Lo que tiene a su cargo en proyecto y en auditorías."
      : "Lo de todo el equipo en proyecto y en auditorías.";
  }
  return {
    pendientes: cuentas.reduce((suma, { revision }) => suma + revision, urgentes),
    urgentes,
    detalle: `${deQue} ${URGENTES}`,
  };
}

export function registrarSeguimiento(app: FastifyInstance, db: Kysely<Database> | undefined): void {
  if (!db) {
    app.get(RUTA_RESUMEN, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    for (const ruta of [
      "contador",
      "proyecto/tareas/exportar.xlsx",
      ...AMBITOS.flatMap((a) => ["tareas", "revision", "inicial"].map((r) => `${a}/${r}`)),
    ]) {
      app.get(`/api/seguimiento/${ruta}`, async (_request, reply) =>
        reply.code(503).send({ error: SIN_BASE }),
      );
    }
    return;
  }

  app.get("/api/seguimiento/contador", async ({ identidad }, reply) => {
    if (!identidad || !esDeCalidad(identidad)) return reply.code(403).send({ error: SIN_CONTADOR });
    return contar(db, identidad);
  });

  app.get(RUTA_RESUMEN, async ({ identidad }, reply) => {
    if (!identidad) throw new Error("Petición sin identidad");
    reply.header("Cache-Control", "no-store");
    return resumir(db, identidad);
  });

  // Todos los usuarios, como en el Access (Form_FormNCProyectoSeguimientoTareas.cls:109).
  app.get(RUTA_EXCEL, async (request, reply) => {
    const consulta = consultaExcelTareasSchema.safeParse(request.query);
    if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
    const hoy = hoyEnMadrid();
    const filas = await filasExcel(db, consulta.data, hoy);
    const total = filas[0]?.total ?? 0;
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "tareas") });
    }
    app.observability.audit({
      action: "nc_seguimiento.export_xlsx",
      outcome: "success",
      resource: { type: "nc_seguimiento_export", id: hoy },
      message: "Pending project tasks exported to Excel",
      details: { row_count: total },
    });
    // El nombre y la hoja del Access (FuncionesGenerales.bas:3939 y 3975), con el mes y el día bien puestos (D-10).
    return responderXlsx(reply, filas, `Tareas_Filtradas_${hoy.replaceAll("-", "_")}.xlsx`, {
      hoja: hoy.split("-").reverse().join("_"),
      columnas: COLUMNAS_EXCEL,
    });
  });

  for (const ambito of AMBITOS) {
    // En su propio contexto: el de proyecto lo ve cualquiera con acceso; el de auditoría, no.
    app.register(async (rutas) => {
      if (ambito === "auditoria") {
        rutas.addHook("onRequest", async ({ identidad }, reply) => {
          if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
        });
      }
      const base = `/api/seguimiento/${ambito}`;
      rutas.get(`${base}/tareas`, async (request, reply) => {
        const consulta = consultaTareasSchema.safeParse(request.query);
        if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
        return leerTareas(db, ambito, consulta.data);
      });
      rutas.get(`${base}/revision`, async (request, reply) => {
        const consulta = consultaRevisionSchema.safeParse(request.query);
        if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
        return leerRevision(db, ambito, consulta.data);
      });
      rutas.get(`${base}/inicial`, async ({ identidad }) => {
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        return leerInicial(db, ambito, identidad);
      });
    });
  }
}
