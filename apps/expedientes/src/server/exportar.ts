import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import type { FastifyInstance, FastifyReply } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { Consulta } from "../shared/busqueda.js";
import { ESTADO_TEXTO } from "../shared/estados.js";
import { filtrosExpedientesSchema } from "../shared/expedientes.js";
import type { Database } from "./db.js";
import { DESDE_BANDEJA, dia, errorDeConsulta, filtrarYOrdenar, plegar } from "./expedientes.js";
import { hoyEnMadrid } from "./fechas.js";
import { NOMBRE_CALIDAD, NOMBRE_SEGURIDAD, nombreVisible, PERSONAS } from "./nombres-personas.js";

/** Tope de filas de una exportación; por encima, 400 y se pide acotar la búsqueda. */
export const MAX_FILAS_EXPORTACION = 10_000;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const FORMATO_FECHA = "dd/mm/yyyy";
const FORMATO_EUROS = '#,##0.00 "€"';

type Tipo = "texto" | "numero" | "fecha" | "euros";
type Columna = {
  cabecera: string;
  expr: RawBuilder<unknown>;
  tipo: Tipo;
  ancho?: number;
  /** Lo que se escribe en la celda cuando no es el valor tal cual de la BD. */
  convertir?: (valor: string | number | null) => string | number | null;
};

/** Lo que `responderXlsx` necesita de una columna para escribir el libro. */
export type ColumnaXlsx = Pick<Columna, "cabecera" | "tipo" | "ancho" | "convertir">;
export type LibroXlsx = { hoja: string; columnas: ColumnaXlsx[] };

const e = (columna: string): RawBuilder<unknown> => sql.ref(`e.${columna}`);
const fecha = (cabecera: string, columna: string): Columna => ({
  cabecera,
  expr: dia(e(columna)),
  tipo: "fecha",
  ancho: 13,
});

/** La bandeja más las tablas de catálogos y personas de cabecera (todas 1:0..1, sin multiplicar filas). */
export const DESDE_EXPEDIENTE_ENTIDADES = sql`${DESDE_BANDEJA}
  LEFT JOIN expedientes_legacy.tbgradosclasificacion g
    ON g.idgradoclasificacion = e.idgradoclasificacion
  LEFT JOIN expedientes_legacy.tboficinasprograma f
    ON f.idoficinaprograma = e.idoficinaprograma
  LEFT JOIN expedientes_legacy.tbejercitos j
    ON j.idejercito = e.idejercito
  LEFT JOIN ${PERSONAS} uc ON uc.id = e.idresponsablecalidad
  LEFT JOIN ${PERSONAS} us ON us.id = e.idresponsableseguridad`;

const unir = (origen: RawBuilder<unknown>, separador = "|"): RawBuilder<unknown> => sql`(
  SELECT string_agg(t.v, ${sql.lit(separador)} ORDER BY t.ord)
  FROM (SELECT o.v, o.ord, bool_or(o.v <> '') OVER (ORDER BY o.ord) AS iniciada
        FROM (${origen}) o) t
  WHERE t.iniciada)`;

const cadenaDeVinculo = (
  vinculo: string,
  idVinculo: string,
  tablaCatalogo: string,
  idCatalogo: string,
  valor: string,
): RawBuilder<unknown> =>
  unir(sql`SELECT d.v, d.ord FROM (
    SELECT DISTINCT ON (x.${sql.id(idCatalogo)})
           coalesce(c.${sql.id(valor)}, '') AS v, x.${sql.id(idVinculo)} AS ord
    FROM ${sql.table(`expedientes_legacy.${vinculo}`)} x
    JOIN ${sql.table(`expedientes_legacy.${tablaCatalogo}`)} c
      ON c.${sql.id(idCatalogo)} = x.${sql.id(idCatalogo)}
    WHERE x.idexpediente = e.idexpediente
    ORDER BY x.${sql.id(idCatalogo)}, x.${sql.id(idVinculo)}) d`);

/** Contratistas principales del expediente, como `GetCadenaJerarquica` del legacy. */
export const CADENA_CONTRATISTAS = sql`nullif(${unir(
  sql`SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v,
             row_number() OVER (ORDER BY ${plegar(sql`s.nemotecnico`)} NULLS FIRST,
                                ${plegar(sql`s.nombre`)} NULLS FIRST,
                                x.idexpedientesuministrador) AS ord
      FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
      WHERE x.idexpediente = e.idexpediente
        AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'`,
)}, '')`;

/**
 * «Jefe Proyecto» como `InformeVivo_LeerJPs` (`modInformeVivo.bas:221-274`): todos los responsables (el Access
 * se salta a quien no encuentra; aquí sale con su id, para que se vea), por `idexpedienteresponsable`, unidos con «|» y con su rol: « (JP)» si `EsJefeProyecto`
 * es «Sí», « (Preventa)» si `esPreventa` lo es (ambos si los dos) y « (Técnico)» si ninguno
 * (`InformeVivo_ResponsableConRol`, `:265-274`). Sin más filtro: el AGEDYS genérico no lo vacía.
 */
const CADENA_JPS = sql`nullif(${unir(
  sql`SELECT ${nombreVisible("r.idusuario", "u")} || CASE
        WHEN lower(coalesce(r.esjefeproyecto, '')) = 'sí' OR lower(coalesce(r.espreventa, '')) = 'sí'
        THEN (CASE WHEN lower(coalesce(r.esjefeproyecto, '')) = 'sí' THEN ' (JP)' ELSE '' END)
          || (CASE WHEN lower(coalesce(r.espreventa, '')) = 'sí' THEN ' (Preventa)' ELSE '' END)
        ELSE ' (Técnico)' END AS v,
      r.idexpedienteresponsable AS ord
    FROM expedientes_legacy.tbexpedientesresponsables r
    LEFT JOIN ${PERSONAS} u ON u.id = r.idusuario
    WHERE r.idexpediente = e.idexpediente`,
)}, '')`;

/** Enlace E2E vivo (`FechaBaja` nula), como `ExpedienteCompleto.getPropiedad` (`ExpedienteCompleto.cls:572-610`). */
const ENLACE_E2E_VIVO = sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
  WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL)`;

const CADENA_COMERCIALES = sql`nullif(${cadenaDeVinculo(
  "tbexpedientescomerciales",
  "idcomercialexpediente",
  "tbcomerciales",
  "idcomercial",
  "comercial",
)}, '')`;

const CADENA_RACS = sql`nullif(${cadenaDeVinculo(
  "tbexpedientesracs",
  "idracexpediente",
  "tbracs",
  "idrac",
  "rac",
)}, '')`;

const CADENA_HITOS = sql`nullif(${unir(
  sql`SELECT coalesce(h.descripcion, '') || ';' || coalesce(
             to_char(h.fechahito, 'DD/MM/YYYY')
             || CASE WHEN h.fechahito::time <> time '00:00:00'
                     THEN ' ' || extract(hour FROM h.fechahito)::int || to_char(h.fechahito, ':MI:SS')
                     ELSE '' END, '') AS v,
             h.idhitoexpediente AS ord
      FROM expedientes_legacy.tbexpedienteshitos h
      WHERE h.idexpediente = e.idexpediente`,
)}, '')`;

/**
 * Las columnas del «Informe completo» del legacy, con su orden y sus cabeceras: el diccionario
 * `Entorno.ColCamposInformeCompleto` (access2web-blueprint, expedientes/src/classes/Entorno.cls),
 * que es lo que escribe `Helper_ExpedientesExportExcel.GenerarConsultaExpedientes`. Las cadenas
 * (contratistas, jefes de proyecto, comerciales, RAC, hitos…) y los nombres se derivan directamente
 * de las tablas normalizadas y `expedientes.usuarios`.
 */
const COLUMNAS: Columna[] = [
  { cabecera: "ID", expr: e("idexpediente"), tipo: "numero", ancho: 8 },
  { cabecera: "IDExpedientePadre", expr: e("idexpedientepadre"), tipo: "numero", ancho: 12 },
  { cabecera: "Contratistas", expr: CADENA_CONTRATISTAS, tipo: "texto", ancho: 24 },
  { cabecera: "Nemotécnico", expr: e("nemotecnico"), tipo: "texto", ancho: 16 },
  { cabecera: "Título", expr: e("titulo"), tipo: "texto", ancho: 60 },
  { cabecera: "ObjetoContrato", expr: e("objetocontrato"), tipo: "texto", ancho: 40 },
  { cabecera: "Importe Licitación", expr: e("importelicitacion"), tipo: "euros", ancho: 18 },
  { cabecera: "Importe Contratación", expr: e("importecontratacion"), tipo: "euros", ancho: 18 },
  { cabecera: "Cod Proyecto", expr: e("codproyecto"), tipo: "texto", ancho: 14 },
  { cabecera: "Nº Exp. Corto", expr: e("codexp"), tipo: "texto", ancho: 14 },
  { cabecera: "Nº Exp. Largo", expr: e("codexplargo"), tipo: "texto", ancho: 18 },
  { cabecera: "CodS4H", expr: e("cods4h"), tipo: "texto", ancho: 12 },
  { cabecera: "Cod. Actividad", expr: e("codigoactividad"), tipo: "texto", ancho: 14 },
  fecha("Fecha Inicio", "fechainiciocontrato"),
  fecha("Fecha Fin", "fechafincontrato"),
  { cabecera: "Garantía (meses)", expr: e("garantiameses"), tipo: "numero", ancho: 12 },
  fecha("Fecha Fin Garantía", "fechafingarantia"),
  { cabecera: "AM", expr: e("esam"), tipo: "texto", ancho: 6 },
  { cabecera: "Lote", expr: e("eslote"), tipo: "texto", ancho: 6 },
  { cabecera: "Basado", expr: e("esbasado"), tipo: "texto", ancho: 8 },
  { cabecera: "Expediente", expr: e("esexpediente"), tipo: "texto", ancho: 11 },
  { cabecera: "Número", expr: e("ordinal"), tipo: "texto", ancho: 9 },
  {
    cabecera: "Clasificación",
    expr: sql`nullif(g.gradoclasificacion, '')`,
    tipo: "texto",
    ancho: 20,
  },
  { cabecera: "OrganoContratación", expr: sql`o.organocontratacion`, tipo: "texto", ancho: 36 },
  {
    cabecera: "Oficina de Programa",
    expr: sql`nullif(f.oficinaprograma, '')`,
    tipo: "texto",
    ancho: 24,
  },
  { cabecera: "Ejército", expr: sql`nullif(j.ejercito, '')`, tipo: "texto", ancho: 18 },
  { cabecera: "AccesoSharepoint", expr: e("accesosharepoint"), tipo: "texto", ancho: 30 },
  { cabecera: "Observaciones", expr: e("observaciones"), tipo: "texto", ancho: 40 },
  { cabecera: "Se Ejecuta en Defensa", expr: e("ambito"), tipo: "texto", ancho: 14 },
  { cabecera: "NPedido", expr: e("npedido"), tipo: "texto", ancho: 14 },
  { cabecera: "Calidad", expr: NOMBRE_CALIDAD, tipo: "texto", ancho: 24 },
  {
    cabecera: "Seguridad",
    // Como el legacy: sin responsable de seguridad (vacío o 0), «N/A».
    expr: sql`coalesce(${NOMBRE_SEGURIDAD}, 'N/A')`,
    tipo: "texto",
    ancho: 24,
  },
  { cabecera: "Para AGEDYS", expr: e("agedysaplica"), tipo: "texto", ancho: 12 },
  { cabecera: "AGEDYS Genérico", expr: e("agedysgenerico"), tipo: "texto", ancho: 14 },
  { cabecera: "Para HPS", expr: e("hpsaplica"), tipo: "texto", ancho: 10 },
  { cabecera: "Tipo", expr: e("tipo"), tipo: "texto", ancho: 18 },
  { cabecera: "CadenaPecal", expr: e("cadenapecal"), tipo: "texto", ancho: 16 },
  { cabecera: "Pecal", expr: e("pecal"), tipo: "texto", ancho: 7 },
  { cabecera: "POSTAGEDO", expr: e("postagedo"), tipo: "texto", ancho: 11 },
  { cabecera: "Aplica Estado", expr: e("aplicaestado"), tipo: "texto", ancho: 13 },
  fecha("F.PreOferta", "fechapreoferta"),
  fecha("F.Oferta", "fechaoferta"),
  fecha("F.Adjudicación", "fechaadjudicacion"),
  fecha("F.Firma", "fechafirmacontrato"),
  fecha("F.Certificación", "fechacertificacion"),
  fecha("F.Perdida", "fechaperdida"),
  fecha("F.Desestimada", "fechadesestimada"),
  {
    // El legacy rotula esta columna con el nombre del campo calculado (ESTADOCalculadoTexto).
    cabecera: "Estado",
    expr: e("estado"),
    tipo: "texto",
    ancho: 14,
    convertir: (v) =>
      typeof v === "string" ? ((ESTADO_TEXTO as Readonly<Record<string, string>>)[v] ?? v) : v,
  },
  { cabecera: "Jefe Proyecto", expr: CADENA_JPS, tipo: "texto", ancho: 24 },
  { cabecera: "Comerciales", expr: CADENA_COMERCIALES, tipo: "texto", ancho: 24 },
  { cabecera: "Racs", expr: CADENA_RACS, tipo: "texto", ancho: 24 },
  { cabecera: "Hitos", expr: CADENA_HITOS, tipo: "texto", ancho: 30 },
  // Como el Access (`ExpedienteCompleto.cls:572-610`): «Sí»/«No» por enlace vivo, y el ordinal
  // solo si lo hay (un valor residual en TbExpedientes tras la baja no se muestra).
  {
    cabecera: "EnlazadoE2E",
    expr: sql`CASE WHEN ${ENLACE_E2E_VIVO} THEN 'Sí' ELSE 'No' END`,
    tipo: "texto",
    ancho: 13,
  },
  {
    cabecera: "OrdinalE2E",
    expr: sql`CASE WHEN ${ENLACE_E2E_VIVO} THEN e.ordinale2e END`,
    tipo: "numero",
    ancho: 12,
  },
];

/**
 * Las 13 columnas de `Entorno.ColCamposInformeSimple` (`Entorno.cls:182-215`), en su orden y con los
 * mismos valores que la completa (`InformeExpedientes_ValorCelda`, `modInformeExpedientesHelper.bas:6-33`).
 * El rótulo «Estado» sustituye al `ESTADOCalculadoTexto` del legacy y las fechas son fechas de verdad,
 * no el texto mm/dd/yyyy (docs/defectos-legacy.md).
 */
const CABECERAS_SIMPLE = [
  "Contratistas",
  "Tipo",
  "Título",
  "Nº Exp. Corto",
  "Ejército",
  "Estado",
  "Fecha Inicio",
  "Fecha Fin",
  "Jefe Proyecto",
  "Calidad",
  "Seguridad",
  "EnlazadoE2E",
  "OrdinalE2E",
];
const COLUMNAS_SIMPLE: Columna[] = CABECERAS_SIMPLE.map((cabecera) => {
  const columna = COLUMNAS.find((c) => c.cabecera === cabecera);
  if (!columna) throw new Error(`Falta la columna ${cabecera} del informe completo`);
  return columna;
});

const FORMATO: Record<Tipo, string | undefined> = {
  texto: undefined,
  numero: undefined,
  fecha: FORMATO_FECHA,
  euros: FORMATO_EUROS,
};

/** El valor de la celda: `YYYY-MM-DD` es una fecha de verdad (a medianoche UTC) y no un texto. */
function celda(columna: ColumnaXlsx, bruto: string | number | null): ExcelJS.CellValue {
  const valor = columna.convertir ? columna.convertir(bruto) : bruto;
  if (valor === null || valor === "") return null;
  if (columna.tipo === "fecha") return new Date(`${valor}T00:00:00Z`);
  if (columna.tipo === "numero" || columna.tipo === "euros") {
    const n = Number(valor);
    return Number.isFinite(n) ? n : String(valor);
  }
  return String(valor);
}

/** Un informe: su libro y el `SELECT` de sus columnas (alias `c0..cN`, más `id_fila` con el id del expediente). */
export type Informe = {
  libro: LibroXlsx;
  select: RawBuilder<unknown>;
  /** El índice (`c<N>`) de la columna «Estado», para quien la sustituye por el estado calculado. */
  indiceEstado: number;
};

const informeDe = (columnas: Columna[]): Informe => ({
  libro: { hoja: "Expedientes", columnas },
  select: sql.join([
    ...columnas.map((c, i) => sql`${c.expr} AS ${sql.id(`c${i}`)}`),
    sql`e.idexpediente AS id_fila`,
  ]),
  indiceEstado: columnas.findIndex((c) => c.cabecera === "Estado"),
});

/** «Consulta Completa» y «Consulta Simple» del legacy (`FormEleccionTipoConsulta`). */
export const INFORMES: Record<Consulta, Informe> = {
  completa: informeDe(COLUMNAS),
  simple: informeDe(COLUMNAS_SIMPLE),
};

/** El 400 de una exportación por encima del tope. */
export const errorDeTope = (total: number) => {
  const n = (x: number) => x.toLocaleString("es-ES");
  return `La exportación admite como máximo ${n(MAX_FILAS_EXPORTACION)} expedientes y hay ${n(total)} con estos filtros. Acota la búsqueda.`;
};

/**
 * Responde con el libro xlsx de las filas (columnas `c0..cN`, en el orden de `definicion.columnas`;
 * por defecto las del informe completo, que da `INFORMES.completa.select`).
 */
export function responderXlsx(
  reply: FastifyReply,
  rows: Record<string, string | number | null>[],
  nombre: string,
  definicion: LibroXlsx = INFORMES.completa.libro,
) {
  const { columnas } = definicion;
  // El libro se escribe en flujo: la respuesta empieza sin esperar a tenerlo entero en memoria.
  const flujo = new PassThrough();
  const libro = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: flujo, useStyles: true });
  const hoja = libro.addWorksheet(definicion.hoja, { views: [{ state: "frozen", ySplit: 1 }] });
  hoja.columns = columnas.map((c) => ({
    width: c.ancho ?? 16,
    style: FORMATO[c.tipo] ? { numFmt: FORMATO[c.tipo] } : {},
  }));
  hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  const cabecera = hoja.addRow(columnas.map((c) => c.cabecera));
  cabecera.font = { bold: true };
  cabecera.commit();
  for (const fila of rows) {
    hoja.addRow(columnas.map((c, i) => celda(c, fila[`c${i}`] ?? null))).commit();
  }
  hoja.commit();
  libro.commit().catch((error: Error) => flujo.destroy(error));

  return reply
    .header("Content-Type", XLSX)
    .header("Content-Disposition", `attachment; filename="${nombre}"`)
    .send(flujo);
}

export function registrarExportacion(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  app.get("/api/expedientes/exportar.xlsx", async (request, reply) => {
    // Los mismos filtros, búsqueda y orden que la bandeja (y su validación); sin paginación.
    const parsed = filtrosExpedientesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const hoy = hoyEnMadrid(ahora());
    const { donde, orden } = filtrarYOrdenar(parsed.data, hoy);

    const total = Number(
      (await sql<{ n: string }>`SELECT count(*) AS n FROM ${DESDE_BANDEJA} ${donde}`.execute(db))
        .rows[0]?.n ?? 0,
    );
    if (total > MAX_FILAS_EXPORTACION) return reply.code(400).send({ error: errorDeTope(total) });

    const { rows } = await app.observability.measureBlock("export.expedientes_query", () =>
      sql<Record<string, string | number | null>>`
      SELECT ${INFORMES.completa.select}
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      ${donde}
      ${orden}
      LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db),
    );

    app.observability.audit({
      action: "expediente.export_xlsx",
      outcome: "success",
      resource: { type: "expedientes_export", id: hoy },
      message: "Expedientes exported to Excel",
      details: { row_count: rows.length },
    });

    return responderXlsx(reply, rows, `expedientes-${hoy.replaceAll("-", "")}.xlsx`);
  });
}
