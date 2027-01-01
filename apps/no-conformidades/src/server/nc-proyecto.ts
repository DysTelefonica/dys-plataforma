import { ahoraEnMadrid } from "@dys/correos";
import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { ZodError } from "zod";
import { TITULOS_ESTADO } from "../shared/estado.js";
import {
  ABIERTAS,
  type ColumnaNc,
  type ConsultaExcel,
  type ConsultaNc,
  consultaExcelSchema,
  consultaNcSchema,
  type OpcionesNc,
  type PaginaNc,
} from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";

/*
 * «Buscar no conformidad» de proyecto, de solo lectura. Lee cualquiera con acceso, que ya se ha comprobado antes de
 * llegar a la ruta. Las citas `fichero:línea` son del código del Access; «G» es Form_FormNCProyectoGestion.cls.
 */

/** `IDAplicacion` de No Conformidades en la Lanzadera. */
export const ID_APLICACION = 8;

const RUTA = "/api/nc-proyecto";
const RUTA_OPCIONES = "/api/nc-proyecto/opciones";
const RUTA_EXCEL = "/api/nc-proyecto/exportar.xlsx";
const SIN_BASE = "La búsqueda no está disponible: esta instalación no tiene base de datos.";

/** Expediente.cls:123-132. */
export const TEXTO_EXPEDIENTE = sql`CASE
  WHEN coalesce(e.nemotecnico, '') = '' THEN coalesce(e.codexp, '')
  WHEN coalesce(e.codexp, '') = '' THEN e.nemotecnico
  ELSE e.nemotecnico || ' (' || e.codexp || ')' END`;

/** Las personas de Calidad (constructor.bas:399-403). */
export const CORREOS_CALIDAD = sql`SELECT p.correousuario
  FROM lanzadera_legacy.tbusuariosaplicacionespermisos p
  WHERE p.idaplicacion = ${ID_APLICACION} AND lower(p.esusuariocalidad) = 'sí'`;

/**
 * El `InStr` del Access: no distingue mayúsculas, pero sí tildes. Un nulo no contiene nada. `strpos` no tiene comodines:
 * «%», «_» y «\» son lo que se ha escrito.
 */
export const contiene = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`strpos(lower(${columna}), lower(${texto}::text)) > 0`;

/** Todos los filtros menos el estado, que además se cuenta aparte. Un texto vacío no filtra. */
function condiciones(c: ConsultaExcel): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (c.codigo) cond.push(sql`lower(n.codigonoconformidad) = lower(${c.codigo}::text)`);
  if (c.expediente) cond.push(sql`n.idexpediente = ${c.expediente}`);
  // G:1012: en el texto que Expedientes mantiene en la NC, no en sus tablas.
  if (c.juridica) cond.push(contiene(sql`n.juridicaexp`, c.juridica));
  if (c.tipo) cond.push(sql`n.idtipo = ${c.tipo}`);
  if (c.descripcion) cond.push(contiene(sql`n.descripcion`, c.descripcion));
  if (c.notas) cond.push(contiene(sql`n.notas`, c.notas));
  // G:1034: sin valor no es ni «Sí» ni «No».
  if (c.requiereControl) {
    const valor = c.requiereControl === "si" ? "sí" : "no";
    cond.push(sql`lower(n.requierecontroleficacia) = ${valor}`);
  }
  // G:1039-1047: aquí, en cambio, lo vacío es «No».
  if (c.controlDescrito) {
    cond.push(sql`(coalesce(n.controleficacia, '') <> '') = ${c.controlDescrito === "si"}`);
  }
  if (c.cerrada) cond.push(sql`(calculo.fechacierre IS NOT NULL) = ${c.cerrada === "si"}`);
  // Calidad se guarda por su nombre, y el jefe de proyecto, por su usuario de red (G:1057-1072).
  if (c.calidad) {
    cond.push(sql`lower(n.responsablecalidad) IN (SELECT lower(nullif(u.nombre, ''))
      FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${c.calidad})`);
  }
  if (c.jefe) {
    cond.push(sql`lower(n.responsabletelefonica) IN (SELECT lower(nullif(u.usuariored, ''))
      FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${c.jefe})`);
  }
  // constructor.bas:3393-3401.
  if (c.q) {
    cond.push(sql`(${contiene(sql`n.descripcion`, c.q)}
      OR ${contiene(sql`n.causayanalisraiz`, c.q)}
      OR EXISTS (SELECT 1 FROM noconformidades_legacy.tbncaccioncorrectivas a
        LEFT JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccioncorrectiva)
        WHERE a.idnoconformidad = n.idnoconformidad
          AND (${contiene(sql`a.accioncorrectiva`, c.q)} OR ${contiene(sql`t.accionrealizada`, c.q)})))`);
  }
  return sql`${sql.join(cond, sql` AND `)}`;
}

function condicionEstado({ estado }: ConsultaExcel): RawBuilder<SqlBool> {
  if (!estado) return sql`true`;
  return estado === ABIERTAS ? sql`calculo.abierta` : sql`calculo.estado = ${estado}`;
}

/** Solo se ordena por lo que hay aquí. El estado, por el título que se lee. */
const ORDEN: Record<ColumnaNc, RawBuilder<unknown>> = {
  codigo: sql`n.codigonoconformidad`,
  descripcion: sql`n.descripcion`,
  expediente: TEXTO_EXPEDIENTE,
  estado: sql`${JSON.stringify(TITULOS_ESTADO)}::jsonb ->> calculo.estado`,
  apertura: sql`n.fechaapertura`,
  cierre: sql`calculo.fechacierre`,
};

export const dia = (columna: RawBuilder<unknown>) => sql`to_char(${columna}, 'YYYY-MM-DD')`;

/** Como está guardado: la lista del Access tiene la errata «Provedor» (Form_FormNCProyectoGeneral.form.txt:1656). */
export const DETECTADO_POR = sql<string>`coalesce(n.detectadopor, '')`;

/**
 * De qué NC se lee lo que una vinculada enseña de otra: «o» es su original y «f», la fuente, que es la original o, si no
 * está vinculada o la original ya no existe, la propia «n» (modNCVinculada.bas:13). Una original borrada también cuenta.
 */
export const CON_FUENTE = sql`
  LEFT JOIN noconformidades_legacy.tbnoconformidades o ON o.idnoconformidad = n.idncasociada
  JOIN noconformidades_legacy.tbnoconformidades f
    ON f.idnoconformidad = coalesce(o.idnoconformidad, n.idnoconformidad)`;

const desdeNc = (hoy: string) => sql`noconformidades_legacy.tbnoconformidades n
  JOIN ${calculoProyecto(hoy)} ON calculo.id = n.idnoconformidad
  LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente`;

/** El mismo orden en la lista y en el Excel. */
const ordenar = (c: ConsultaExcel) =>
  sql`${ORDEN[c.sort]} ${c.dir === "desc" ? sql`DESC` : sql`ASC`} NULLS LAST, n.idnoconformidad`;

async function buscar(db: Kysely<Database>, c: ConsultaNc): Promise<PaginaNc> {
  const hoy = hoyEnMadrid();
  const desde = desdeNc(hoy);
  const donde = condiciones(c);
  const enEstado = condicionEstado(c);
  const [recuento, filas] = await Promise.all([
    sql<{ total: number; todas: number }>`
      SELECT (count(*) FILTER (WHERE ${enEstado}))::int AS total, count(*)::int AS todas
      FROM ${desde} WHERE ${donde}`.execute(db),
    // La original de una vinculada: modListaNCProyecto.bas:138-153. El estado y el cierre que se ven son los de ella,
    // salvo si la vinculada está borrada (modNCVinculada.bas:70); se filtra y se ordena por los propios (G:1061). Si la
    // borrada es la original, el que tendría sin borrar.
    sql<PaginaNc["items"][number]>`
      SELECT n.idnoconformidad AS id, n.codigonoconformidad AS codigo,
        coalesce(n.descripcion, '') AS descripcion, ${TEXTO_EXPEDIENTE} AS expediente,
        CASE WHEN n.borrado <> 0 THEN calculo.estado ELSE visto.estado END AS estado,
        ${dia(sql`n.fechaapertura`)} AS apertura,
        ${dia(sql`visto.fechacierre`)} AS cierre,
        CASE WHEN n.idncasociada IS NOT NULL THEN
          coalesce(nullif(n.codigonoconformidadasociada, ''), o.codigonoconformidad)
        END AS "vinculadaCon"
      FROM ${desde} ${CON_FUENTE}
      JOIN (SELECT * FROM ${calculoProyecto(hoy, true)}) visto
        ON visto.id = CASE WHEN n.borrado <> 0 THEN n.idnoconformidad ELSE f.idnoconformidad END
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

/**
 * Las diez columnas del Access, en su orden y con sus rótulos (FuncionesGenerales.bas:4199). El expediente es solo el
 * nemotécnico guardado en la NC, aunque esté vacío (FuncionesGenerales.bas:4372). El estado y las fechas de
 * cierre son los calculados, y los suyos también en una vinculada; el Access exporta los guardados.
 */
const LIBRO: LibroXlsx = {
  hoja: "No conformidades de proyecto",
  columnas: [
    { cabecera: "Código NC", tipo: "texto", ancho: 14 },
    { cabecera: "Descripción", tipo: "texto", ancho: 60 },
    { cabecera: "Expediente", tipo: "texto", ancho: 32 },
    { cabecera: "Resp. Calidad", tipo: "texto", ancho: 26 },
    // El código, como el Access (FuncionesGenerales.bas:4374); la pantalla enseña su título.
    { cabecera: "Estado", tipo: "texto", ancho: 34 },
    { cabecera: "F. Apertura", tipo: "fecha", ancho: 13 },
    { cabecera: "F. Prev. Cierre", tipo: "fecha", ancho: 15 },
    { cabecera: "F. Cierre", tipo: "fecha", ancho: 13 },
    { cabecera: "Tipología", tipo: "texto", ancho: 30 },
    { cabecera: "Detectado Por", tipo: "texto", ancho: 16 },
  ],
};

export const { columnas: COLUMNAS_EXCEL, hoja: HOJA_EXCEL } = LIBRO;

/** Los valores de esas columnas; «t» es el tipo de la NC. */
export const VALORES_EXCEL = sql`n.codigonoconformidad AS c0, n.descripcion AS c1,
  n.nemotecnico AS c2, n.responsablecalidad AS c3, calculo.estado AS c4,
  ${dia(sql`n.fechaapertura`)} AS c5, ${dia(sql`calculo.fprevcierre`)} AS c6,
  ${dia(sql`calculo.fechacierre`)} AS c7, t.tipologia AS c8, ${DETECTADO_POR} AS c9`;

/** El nombre del fichero del Access (FuncionesGenerales.bas:4298). */
export const nombreInforme = (tipo: string, extension = "xlsx") =>
  `Informe_${tipo}_${ahoraEnMadrid().replace(/[- ]/g, "_").replaceAll(":", "")}.${extension}`;

/** Todas las que cumplen los filtros, en el orden de la lista. */
export async function idsDeListaProyecto(db: Kysely<Database>, c: ConsultaExcel) {
  const { rows } = await sql<{ id: number }>`SELECT n.idnoconformidad AS id
    FROM ${desdeNc(hoyEnMadrid())}
    WHERE ${condiciones(c)} AND ${condicionEstado(c)} ORDER BY ${ordenar(c)}`.execute(db);
  return rows.map((r) => r.id);
}

/** Todas las que cumplen los filtros, hasta el tope; cada fila lleva cuántas son en total. */
async function filasExcel(db: Kysely<Database>, c: ConsultaExcel, hoy: string) {
  const { rows } = await sql<Record<string, string | null> & { total: number }>`
    SELECT ${VALORES_EXCEL}, (count(*) OVER ())::int AS total
    FROM ${desdeNc(hoy)}
    LEFT JOIN noconformidades_legacy.tbtiposncproyectos t ON t.idtipo = n.idtipo
    WHERE ${condiciones(c)} AND ${condicionEstado(c)}
    ORDER BY ${ordenar(c)}
    LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db);
  return rows;
}

/** Los valores de las listas del Access, de las mismas tablas. */
async function leerOpciones(db: Kysely<Database>): Promise<Omit<OpcionesNc, "inicial">> {
  type Opcion = { id: number; nombre: string };
  const [codigos, expedientes, juridicas, tipos, calidad, jefes] = await Promise.all([
    // constructor.bas:1675-1678.
    sql<{ v: string }>`SELECT codigonoconformidad AS v FROM noconformidades_legacy.tbnoconformidades
      WHERE borrado = 0 ORDER BY fechaapertura DESC NULLS LAST, idnoconformidad`.execute(db),
    // Los del selector de expedientes (constructor.bas:2595-2620).
    sql<Opcion & { titulo: string }>`
      SELECT e.idexpediente AS id, ${TEXTO_EXPEDIENTE} AS nombre, coalesce(e.titulo, '') AS titulo
      FROM expedientes_legacy.tbexpedientes e ORDER BY nombre, id`.execute(db),
    // constructor.bas:3336-3356: sin repetir por mayúsculas.
    sql<{ v: string }>`SELECT min(juridica) AS v FROM noconformidades_legacy.tbnoconformidades
      WHERE juridica <> '' GROUP BY lower(juridica) ORDER BY v`.execute(db),
    // constructor.bas:1439-1441.
    sql<Opcion>`SELECT idtipo AS id, coalesce(tipologia, '') AS nombre
      FROM noconformidades_legacy.tbtiposncproyectos ORDER BY nombre, id`.execute(db),
    sql<Opcion>`SELECT u.id, u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.correousuario IN (${CORREOS_CALIDAD})
      ORDER BY u.nombre, u.id`.execute(db),
    // Los responsables de expedientes, los que ya lo son en alguna NC (constructor.bas:5015-5052) y los de Calidad
    // (Entorno.cls:1501-1512).
    sql<Opcion>`SELECT u.id, u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.usuariored <> '' AND (
        u.id IN (SELECT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r)
        OR lower(u.usuariored) IN (SELECT lower(n.responsabletelefonica)
          FROM noconformidades_legacy.tbnoconformidades n)
        OR u.correousuario IN (${CORREOS_CALIDAD}))
      ORDER BY u.nombre, u.id`.execute(db),
  ]);
  return {
    codigos: codigos.rows.map((r) => r.v),
    expedientes: expedientes.rows,
    juridicas: juridicas.rows.map((r) => r.v),
    tipos: tipos.rows,
    calidad: calidad.rows,
    jefes: jefes.rows,
  };
}

/** Qué parámetro no vale, nunca lo que se ha escrito en él. */
export const noValidos = (error: ZodError) => {
  const cuales = new Set(error.issues.map((i) => i.path.join(".") || "consulta"));
  return `Parámetros no válidos: ${[...cuales].join(", ")}.`;
};

export function registrarNcProyecto(app: FastifyInstance, db: Kysely<Database> | undefined): void {
  if (!db) {
    for (const url of [RUTA, RUTA_OPCIONES, RUTA_EXCEL]) {
      app.get(url, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    }
    return;
  }

  app.get(RUTA, async (request, reply): Promise<PaginaNc> => {
    const consulta = consultaNcSchema.safeParse(request.query);
    if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
    return buscar(db, consulta.data);
  });

  // Todos los usuarios, como en el Access (Form_FormNCProyectoGestion.cls:107-144 y 924-933).
  app.get(RUTA_EXCEL, async (request, reply) => {
    const consulta = consultaExcelSchema.safeParse(request.query);
    if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
    const hoy = hoyEnMadrid();
    const filas = await filasExcel(db, consulta.data, hoy);
    const total = filas[0]?.total ?? 0;
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "no conformidades") });
    }
    app.observability.audit({
      action: "nc_proyecto.export_xlsx",
      outcome: "success",
      resource: { type: "nc_proyecto_export", id: hoy },
      message: "Project records exported to Excel",
      details: { row_count: total },
    });
    return responderXlsx(reply, filas, nombreInforme("GENERAL"), LIBRO);
  });

  app.get(RUTA_OPCIONES, async ({ identidad }): Promise<OpcionesNc> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return {
      ...(await leerOpciones(db)),
      // Form_Form0BDOpcionesParteProyectos.cls:131-134.
      inicial: {
        estado: ABIERTAS,
        ...(identidad.rol === "tecnico" && { jefe: Number(identidad.usuarioId) }),
      },
    };
  });
}
