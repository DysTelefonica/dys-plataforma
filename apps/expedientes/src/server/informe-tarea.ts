import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  ErrorEstadoLegacy,
  estadoCalculado,
  estadoTitulo,
  nemotecnicoCalculado,
} from "../shared/expediente-dominio.js";
import {
  diasParaElFin,
  diasParaElHito,
  fechaInforme,
  type InformeTarea,
} from "../shared/informe-tarea.js";
import { type TareaId, tareaIdSchema } from "../shared/tareas.js";
import type { Database } from "./db.js";
import { dia } from "./expedientes.js";
import { DESDE_EXPEDIENTE_ENTIDADES } from "./exportar.js";
import { hoyEnMadrid } from "./fechas.js";
import { condicionTarea, DIAS_AVISO, DIAS_OFERTA_SIN_DECISION } from "./tareas.js";

/** Una fila de la consulta: el expediente (con sus nombres y su padre) y, en el tipo 3, su hito. */
type Fila = {
  id: number;
  codexp: string | null;
  titulo: string | null;
  nemotecnico: string | null;
  ordinal: string | null;
  esam: string | null;
  eslote: string | null;
  esbasado: string | null;
  esexpediente: string | null;
  aplicaestado: string | null;
  garantiameses: string | number | null;
  fechapreoferta: string | null;
  fechaoferta: string | null;
  fechaadjudicacion: string | null;
  fechadesestimada: string | null;
  fechaperdida: string | null;
  fechainiciocontrato: string | null;
  fechafincontrato: string | null;
  fechafirmacontrato: string | null;
  fechacertificacion: string | null;
  fechafingarantia: string | null;
  calidad: string | null;
  seguridad: string | null;
  ejercito: string | null;
  padre_id: number | null;
  padre_nemotecnico: string | null;
  padre_esam: string | null;
  padre_eslote: string | null;
  hito_descripcion: string | null;
  hito_fecha: string | null;
};

type Columna = { cabecera: string; celda: (f: Fila, hoy: string) => string };

const texto = (v: string | null): string => v ?? "";
const fecha = (cabecera: string, campo: keyof Fila): Columna => ({
  cabecera,
  celda: (f) => fechaInforme(f[campo] as string | null),
});

/** `Expediente.ESTADOCalculadoTitulo`; si el cálculo falla, el legacy deja la celda vacía. */
function estado(f: Fila, hoy: string): string {
  try {
    return estadoTitulo(estadoCalculado(f, hoy));
  } catch (error) {
    if (error instanceof ErrorEstadoLegacy) return "";
    throw error;
  }
}

/** Las seis primeras columnas de cada plantilla (`FUNCIONES UTILES.bas:4196-4201` y las análogas). */
const COMUNES: Columna[] = [
  { cabecera: "IDExp", celda: (f) => String(f.id) },
  { cabecera: "CÓDIGO", celda: (f) => texto(f.codexp) },
  {
    cabecera: "NEMOTÉCNICO",
    celda: (f) =>
      nemotecnicoCalculado(f, {
        padre:
          f.padre_id === null
            ? null
            : {
                esam: f.padre_esam,
                eslote: f.padre_eslote,
                nemotecnico: f.padre_nemotecnico,
              },
        ejercito: f.ejercito,
      }),
  },
  { cabecera: "TÍTULO", celda: (f) => texto(f.titulo) },
  { cabecera: "RESP. CALIDAD", celda: (f) => texto(f.calidad) },
  { cabecera: "RESP. SEGURIDAD", celda: (f) => texto(f.seguridad) },
];

const INICIO = fecha("F.INICIO", "fechainiciocontrato");
const FIN = fecha("F.FIN", "fechafincontrato");
const FIN_GARANTIA = fecha("F.FIN GARANTÍA", "fechafingarantia");
const MESES: Columna = {
  cabecera: "MESES GARANTÍA",
  celda: (f) => (f.garantiameses === null ? "" : String(f.garantiameses)),
};
const DIAS_FIN: Columna = {
  cabecera: "Días para el FIN",
  celda: (f, hoy) => diasParaElFin(f, hoy),
};
const ADJUDICACION = fecha("F.ADJUDICACIÓN", "fechaadjudicacion");

/**
 * Las seis plantillas de `FUNCIONES UTILES.bas:4187-4804`, por tipo de tarea. Los textos y el orden
 * de las columnas son los del legacy (sin los espacios sobrantes de sus cabeceras); la cabecera
 * «GARANTIAMESES» del tipo 1 es la del legacy (`:4204-4205`).
 */
const PLANTILLAS: Record<TareaId, { titulo: (hoy: string) => string; columnas: Columna[] }> = {
  1: {
    titulo: () => "EXPEDIENTES CON ESTADO DESCONOCIDO", // :4195
    columnas: [
      ...COMUNES,
      INICIO,
      FIN,
      { ...MESES, cabecera: "GARANTIAMESES" },
      { cabecera: "Estado", celda: estado },
    ],
  },
  2: {
    titulo: () => "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR", // :4318
    columnas: [
      ...COMUNES,
      INICIO,
      FIN,
      FIN_GARANTIA,
      MESES,
      fecha("F.CERTIFICACIÓN", "fechacertificacion"),
      DIAS_FIN,
    ],
  },
  3: {
    titulo: () => "HITOS A PUNTO DE FINALIZAR/RECEPCIONAR", // :4436
    columnas: [
      ...COMUNES,
      INICIO,
      FIN,
      FIN_GARANTIA,
      MESES,
      { cabecera: "DESC. HITO", celda: (f) => texto(f.hito_descripcion) },
      fecha("F.HITO", "hito_fecha"),
      { cabecera: "Días para el FIN", celda: (f, hoy) => diasParaElHito(f.hito_fecha, hoy) },
    ],
  },
  4: {
    titulo: () => "EXPEDIENTES ADJUDICADOS SIN DATOS DE CONTRATO", // :4574
    columnas: [...COMUNES, INICIO, FIN, ADJUDICACION],
  },
  5: {
    titulo: () => "EXPEDIENTES ADJUDICADOS DE TSOL SIN DATOS DE CodS4H", // :4655
    columnas: [...COMUNES, INICIO, FIN, ADJUDICACION],
  },
  6: {
    // :4731; `DiasParaOfertasSinDecision` es el 45 de `Variables Globales.bas:323`.
    titulo: () =>
      `EXPEDIENTES EN FASE DE OFERTA SIN RESOLUCIÓN POR MÁS DE ${DIAS_OFERTA_SIN_DECISION} DÍAS`,
    columnas: [...COMUNES, fecha("F.OFERTA", "fechaoferta")],
  },
};

const col = (c: string): RawBuilder<unknown> => sql.ref(`e.${c}`);
const FECHAS = [
  "fechapreoferta",
  "fechaoferta",
  "fechaadjudicacion",
  "fechadesestimada",
  "fechaperdida",
  "fechainiciocontrato",
  "fechafincontrato",
  "fechafirmacontrato",
  "fechacertificacion",
  "fechafingarantia",
];

/**
 * Las filas del tipo, por IDExp. Las del tipo 3 son una por hito de la ventana de aviso: el legacy
 * quiere una fila por hito (`getHTMLTablaExpedientesAPuntoDeRecepcionarHito` lee `ExpedienteHito`),
 * pero su colección guarda expedientes (`constructor.bas:1633-1671`) y la asignación falla (error 13).
 */
async function filasDelTipo(db: Kysely<Database>, tipo: TareaId, hoy: string): Promise<Fila[]> {
  const desde = sql`${hoy}::date`;
  const hitos =
    tipo === 3
      ? sql`JOIN expedientes_legacy.tbexpedienteshitos h
          ON h.idexpediente = e.idexpediente
         AND h.fechahito >= ${desde} AND h.fechahito < ${desde} + ${DIAS_AVISO}::int`
      : sql``;
  const camposHito =
    tipo === 3
      ? sql`h.descripcion AS hito_descripcion, ${dia(sql`h.fechahito`)} AS hito_fecha`
      : sql`NULL::text AS hito_descripcion, NULL::text AS hito_fecha`;
  const ordenHito = tipo === 3 ? sql`, h.fechahito, h.idhitoexpediente` : sql``;
  const { rows } = await sql<Fila>`
    SELECT e.idexpediente AS id, e.codexp, e.titulo, e.nemotecnico, e.ordinal, e.esam, e.eslote,
           e.esbasado, e.esexpediente, e.aplicaestado, e.garantiameses,
           ${sql.join(FECHAS.map((c) => sql`${dia(col(c))} AS ${sql.id(c)}`))},
           nullif(uc.nombre, '') AS calidad, nullif(us.nombre, '') AS seguridad,
           j.ejercito AS ejercito,
           p.idexpediente AS padre_id, p.nemotecnico AS padre_nemotecnico,
           p.esam AS padre_esam, p.eslote AS padre_eslote,
           ${camposHito}
    FROM ${DESDE_EXPEDIENTE_ENTIDADES}
    LEFT JOIN expedientes_legacy.tbexpedientes p ON p.idexpediente = e.idexpedientepadre
    ${hitos}
    WHERE ${condicionTarea(tipo, hoy)}
    ORDER BY e.idexpediente${ordenHito}`.execute(db);
  return rows;
}

export function registrarInformeTarea(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  app.get("/api/tareas/:tipo/informe", async (request, reply): Promise<InformeTarea> => {
    const parsed = tareaIdSchema.safeParse((request.params as { tipo: string }).tipo);
    if (!parsed.success) return reply.code(400).send({ error: "Tipo de tarea no codificada" });
    const tipo = parsed.data;
    const hoy = hoyEnMadrid(ahora());
    const filas = await app.observability.measureBlock("informe_tarea.query", () =>
      filasDelTipo(db, tipo, hoy),
    );
    const { titulo, columnas } = PLANTILLAS[tipo];
    return {
      tipo,
      hoy,
      titulo: titulo(hoy),
      columnas: columnas.map((c) => c.cabecera),
      filas: filas.map((f) => columnas.map((c) => c.celda(f, hoy))),
    };
  });
}
