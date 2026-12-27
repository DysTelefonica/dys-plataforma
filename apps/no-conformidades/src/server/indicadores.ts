import {
  errorDeTope,
  type HojaXlsx,
  type LibroXlsx,
  MAX_FILAS_EXPORTACION,
  responderXlsx,
} from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import {
  type ConsultaIndicadores,
  consultaExcelIndicadorSchema,
  consultaIndicadoresSchema,
  INDICADORES,
  type Indicador,
  type Indicadores,
  type Periodo,
  TITULOS_INDICADOR,
} from "../shared/indicadores.js";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { esDeCalidad } from "./identidad.js";
import {
  COLUMNAS_EXCEL,
  dia,
  HOJA_EXCEL,
  nombreInforme,
  noValidos,
  VALORES_EXCEL,
} from "./nc-proyecto.js";

/*
 * Los indicadores de las no conformidades de proyecto y su Excel, de solo lectura. Las citas `fichero:línea` son del
 * código del Access; «R» es IndicadorRepositorio.bas; «I», GenerarInformeExcel.bas, y «F», FuncionesGenerales.bas.
 */

const RUTA = "/api/indicadores";
const RUTA_EXCEL = "/api/indicadores/:clave/excel";
const SIN_BASE = "Los indicadores no están disponibles: esta instalación no tiene base de datos.";
const SOLO_CALIDAD = "Los indicadores solo los ven Calidad y los administradores.";
const SIN_DATOS = "No hay datos.";

type Dias = Pick<Periodo, "desde" | "hasta">;

/** IndicadorServicio.cls:26-36; sin año o sin semestre, los de `hoy` (Form_FormIndicadores.cls:106-111). */
export function periodoDe(consulta: ConsultaIndicadores, hoy: string): Periodo {
  const [ano, mes] = hoy.split("-").map(Number);
  const { anio = Number(ano), semestre = Number(mes) <= 6 ? 1 : 2 } = consulta;
  const [inicio, fin] = semestre === 1 ? ["01-01", "06-30"] : ["07-01", "12-31"];
  return { anio, semestre, desde: `${anio}-${inicio}`, hasta: `${anio}-${fin}` };
}

/** I:120-147. */
const CRITERIOS: Record<Indicador, string> = {
  ABIERTAS:
    "NC no borradas cuya fecha de apertura está dentro del periodo (NC nacidas en el periodo).",
  DURANTE:
    "NC no borradas que han estado abiertas en algún momento del periodo, aunque se hayan cerrado después: fecha de apertura igual o anterior al fin del periodo y sin fecha de cierre o con fecha de cierre igual o posterior al inicio del periodo.",
  REPLAN:
    "NC no borradas con al menos una replanificación que aumenta la fecha máxima global de sus tareas (aumento de fecha general) y cuya fecha de reprogramación está dentro del periodo. Cada NC cuenta una sola vez, aunque tenga varias replanificaciones en el periodo.",
  RIESGO: "NC no borradas cuya última decisión de riesgo asociado está dentro del periodo.",
};
/** I:151-160. */
const CRITERIO_DETALLE =
  "una fila por cada replanificación que aumenta la fecha máxima global de las tareas de la NC (aumento de fecha general) y cuya fecha de reprogramación está dentro del periodo, de las NC de la hoja 1: cada fila es una replanificación que hace contar a su NC en el indicador. Las replanificaciones de fuera del periodo no se listan.";

export function descripcionIndicador(
  clave: Indicador,
  { desde, hasta }: Dias,
  criterio = CRITERIOS[clave],
): string {
  const [del, al] = [desde, hasta].map((d) => d.split("-").reverse().join("/"));
  return `Indicador: ${TITULOS_INDICADOR[clave]}. Periodo: del ${del} al ${al}. Criterio: ${criterio}`;
}

/** Hasta el final del último día. El Access compara con su medianoche y pierde lo de ese día que lleve hora. */
const hastaElFin = (fecha: RawBuilder<unknown>, { hasta }: Dias) =>
  sql<SqlBool>`${fecha} < ${hasta}::date + 1`;
const dentro = (fecha: RawBuilder<unknown>, dias: Dias) =>
  sql<SqlBool>`(${fecha} >= ${dias.desde}::date AND ${hastaElFin(fecha, dias)})`;

const REPLANIFICACIONES = sql`noconformidades_legacy.tbreplanificacionesproyecto`;
/** Las replanificaciones «r» que hacen contar a su NC. */
const cuenta = (dias: Dias) =>
  sql<SqlBool>`(r.esaumentomaxglobal = -1 AND ${dentro(sql`r.fechareprogramacion`, dias)})`;

/**
 * R:11-83, sobre las NC «n» sin borrar. Cada una sale una vez. El cierre es el calculado: el Access guarda ese mismo
 * cálculo al abrir cada NC (NCProyectoOperaciones.cls:1512-1524), y el guardado puede estar atrasado.
 */
const CONDICIONES: Record<Indicador, (dias: Dias) => RawBuilder<SqlBool>> = {
  ABIERTAS: (dias) => dentro(sql`n.fechaapertura`, dias),
  REPLAN: (dias) => sql`n.idnoconformidad IN (
    SELECT r.idnoconformidad FROM ${REPLANIFICACIONES} r WHERE ${cuenta(dias)})`,
  DURANTE: (dias) => sql`(${hastaElFin(sql`n.fechaapertura`, dias)}
    AND (calculo.fechacierre IS NULL OR calculo.fechacierre >= ${dias.desde}::date))`,
  RIESGO: (dias) => sql`n.idnoconformidad IN (
    SELECT l.idnc FROM gestion_riesgos_legacy.tbriesgosnc l GROUP BY l.idnc
    HAVING ${dentro(sql`max(l.fechadecison)`, dias)})`,
};

const desdeNc = (hoy: string) => sql`noconformidades_legacy.tbnoconformidades n
  JOIN ${calculoProyecto(hoy)} ON calculo.id = n.idnoconformidad`;

async function contar(db: Kysely<Database>, periodo: Periodo, hoy: string): Promise<Indicadores> {
  const recuentos = INDICADORES.map(
    (clave) =>
      sql`(count(*) FILTER (WHERE ${CONDICIONES[clave](periodo)}))::int AS ${sql.ref(clave)}`,
  );
  const { rows } = await sql<Record<Indicador, number>>`
    SELECT ${sql.join(recuentos)} FROM ${desdeNc(hoy)} WHERE n.borrado = 0`.execute(db);
  const indicadores = INDICADORES.map((clave) => ({
    clave,
    titulo: TITULOS_INDICADOR[clave],
    total: rows[0]?.[clave] ?? 0,
  }));
  return { ...periodo, indicadores };
}

type Columnas = LibroXlsx["columnas"];
/** Las diez de la búsqueda; en «Detectado Por», sin la errata con la que se guarda. */
const COLUMNAS: Columnas = COLUMNAS_EXCEL.map((columna) =>
  columna.cabecera === "Detectado Por"
    ? { ...columna, convertir: (v) => (v === "Provedor" ? "Proveedor" : v) }
    : columna,
);
/** ChrW(916), la letra griega. */
const DIAS = "\u0394 días";

/** Las columnas que añaden dos de ellos, y sus valores (F:4332-4350 y 4396-4440). */
const EXTRAS: Partial<
  Record<
    Indicador,
    {
      columnas: Columnas;
      valores: RawBuilder<unknown>;
      desde?: (dias: Dias) => RawBuilder<unknown>;
    }
  >
> = {
  REPLAN: {
    columnas: [
      { cabecera: "Nº Replanif.", tipo: "numero", ancho: 13 },
      { cabecera: "Nº Replanif. con aumento", tipo: "numero", ancho: 25 },
      { cabecera: "MaxGlobalAntes última", tipo: "fecha", ancho: 23 },
      { cabecera: "MaxGlobalDespues última", tipo: "fecha", ancho: 25 },
      { cabecera: DIAS, tipo: "numero", ancho: 9 },
    ],
    valores: sql`, h.todas AS c10, h.conaumento AS c11, ${dia(sql`h.antes`)} AS c12,
      ${dia(sql`h.despues`)} AS c13, h.despues::date - h.antes::date AS c14`,
    // R:95-119: todas las del periodo, aumenten o no el máximo.
    desde: (dias) => sql`CROSS JOIN LATERAL (
      SELECT count(*)::int AS todas,
        (count(*) FILTER (WHERE r.esaumentomaxglobal = -1))::int AS conaumento,
        max(r.maxglobalantesreplanificacion) AS antes,
        max(r.maxglobaldespuesreplanificacion) AS despues
      FROM ${REPLANIFICACIONES} r
      WHERE r.idnoconformidad = n.idnoconformidad
        AND ${dentro(sql`r.fechareprogramacion`, dias)}) h`,
  },
  RIESGO: {
    columnas: [{ cabecera: "Riesgos Asociados", tipo: "texto", ancho: 24 }],
    // constructor.bas:5836-5857.
    valores: sql`, (SELECT string_agg(g.codigoriesgo, '|' ORDER BY l.id)
      FROM gestion_riesgos_legacy.tbriesgosnc l
      JOIN gestion_riesgos_legacy.tbriesgos g USING (idriesgo)
      WHERE l.idnc = n.idnoconformidad AND g.codigoriesgo <> '') AS c10`,
  },
};

type FilaExcel = Record<string, string | number | null>;

/** Las que cuenta el indicador, hasta el tope; cada fila lleva cuántas son en total. El Access no las ordena. */
async function filasExcel(db: Kysely<Database>, clave: Indicador, dias: Dias, hoy: string) {
  const extra = EXTRAS[clave];
  const { rows } = await sql<FilaExcel & { total: number }>`
    SELECT ${VALORES_EXCEL}${extra?.valores ?? sql``}, (count(*) OVER ())::int AS total
    FROM ${desdeNc(hoy)}
    LEFT JOIN noconformidades_legacy.tbtiposncproyectos t ON t.idtipo = n.idtipo
    ${extra?.desde?.(dias) ?? sql``}
    WHERE n.borrado = 0 AND ${CONDICIONES[clave](dias)}
    ORDER BY n.idnoconformidad
    LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db);
  return rows;
}

/**
 * La segunda hoja de REPLAN (F:4486-4580 y R:127-150): cada replanificación que hace contar a su NC. En cuatro columnas el Access
 * pone identificadores y una fecha; aquí va lo que dice su cabecera (D-54). El número es su orden en la NC, como en la
 * ficha.
 */
async function hojaDetalle(db: Kysely<Database>, dias: Dias): Promise<HojaXlsx> {
  const { rows } = await sql<FilaExcel>`
    SELECT n.codigonoconformidad AS c0, r.orden AS c1, ${dia(sql`r.fechareprogramacion`)} AS c2,
      a.naccion AS c3, t.naccion AS c4, t.accionrealizada AS c5,
      ${dia(sql`r.maxglobalantesreplanificacion`)} AS c6,
      ${dia(sql`r.maxglobaldespuesreplanificacion`)} AS c7, 'Sí' AS c8,
      r.maxglobaldespuesreplanificacion::date - r.maxglobalantesreplanificacion::date AS c9,
      r.observaciones AS c10
    FROM (SELECT *, (row_number() OVER (PARTITION BY idnoconformidad
        ORDER BY fechareprogramacion, idreplanificacion))::int AS orden
      FROM ${REPLANIFICACIONES}) r
    JOIN noconformidades_legacy.tbnoconformidades n USING (idnoconformidad)
    JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccionrealizada)
    JOIN noconformidades_legacy.tbncaccioncorrectivas a USING (idaccioncorrectiva)
    WHERE n.borrado = 0 AND ${cuenta(dias)}
    ORDER BY n.codigonoconformidad, r.fechareprogramacion, r.idreplanificacion`.execute(db);
  return {
    hoja: "Detalle Replanificaciones",
    previas: [
      `Detalle de Replanificaciones del indicador: ${TITULOS_INDICADOR.REPLAN}`,
      descripcionIndicador("REPLAN", dias, CRITERIO_DETALLE),
    ],
    columnas: [
      { cabecera: "Código NC", tipo: "texto", ancho: 14 },
      { cabecera: "Nº Replanif.", tipo: "numero", ancho: 13 },
      { cabecera: "Fecha Replanif.", tipo: "fecha", ancho: 16 },
      { cabecera: "Nº AC", tipo: "numero", ancho: 8 },
      { cabecera: "Nº AR", tipo: "numero", ancho: 8 },
      { cabecera: "Tarea", tipo: "texto", ancho: 60 },
      { cabecera: "MaxGlobalAntes", tipo: "fecha", ancho: 17 },
      { cabecera: "MaxGlobalDespues", tipo: "fecha", ancho: 19 },
      { cabecera: "EsAumentoMaxGlobal", tipo: "texto", ancho: 21 },
      { cabecera: DIAS, tipo: "numero", ancho: 9 },
      { cabecera: "Observaciones", tipo: "texto", ancho: 40 },
    ],
    filas: rows,
  };
}

export function registrarIndicadores(app: FastifyInstance, db: Kysely<Database> | undefined): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    // Como «Informe indicador» en el menú de la web y en los del Access, que un técnico no tiene.
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const url of [RUTA, RUTA_EXCEL]) {
        rutas.get(url, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      }
      return;
    }

    rutas.get(RUTA, async ({ query }, reply) => {
      const consulta = consultaIndicadoresSchema.safeParse(query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      const hoy = hoyEnMadrid();
      return contar(db, periodoDe(consulta.data, hoy), hoy);
    });

    rutas.get(RUTA_EXCEL, async ({ query, params }, reply) => {
      const consulta = consultaExcelIndicadorSchema.safeParse(Object.assign({}, query, params));
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      const { clave } = consulta.data;
      const hoy = hoyEnMadrid();
      const periodo = periodoDe(consulta.data, hoy);
      const filas = await filasExcel(db, clave, periodo, hoy);
      const total = filas[0]?.total ?? 0;
      // I:67-74.
      if (total === 0) return reply.code(400).send({ error: SIN_DATOS });
      if (total > MAX_FILAS_EXPORTACION) {
        return reply.code(400).send({ error: errorDeTope(total, "no conformidades") });
      }
      const detalle = clave === "REPLAN" ? [await hojaDetalle(db, periodo)] : [];
      app.observability.audit({
        action: "nc_indicadores.export_xlsx",
        outcome: "success",
        resource: { type: "nc_indicadores_export", id: clave },
        message: "Project indicator exported to Excel",
        details: { row_count: total },
      });
      const libro: LibroXlsx = {
        hoja: HOJA_EXCEL,
        previas: [
          `Informe de Indicador: ${TITULOS_INDICADOR[clave]}`,
          descripcionIndicador(clave, periodo),
        ],
        columnas: [...COLUMNAS, ...(EXTRAS[clave]?.columnas ?? [])],
      };
      return responderXlsx(reply, filas, nombreInforme(clave), libro, ...detalle);
    });
  });
}
