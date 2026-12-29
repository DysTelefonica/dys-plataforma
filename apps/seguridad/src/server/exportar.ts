import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { consultaRegistrosSchema, tieneCriteriosActivos } from "../shared/buscador.js";
import { IDS_TIPOS_CERTIFICADOS } from "../shared/tipos.js";
import {
  construirConsultaConteo,
  construirConsultaExportacion,
  errorDeConsulta,
  SIN_BD,
} from "./buscador.js";
import type { Database } from "./db.js";

const LIBRO_TIPOS: LibroXlsx = {
  hoja: "Tipos de registro",
  columnas: [
    { cabecera: "IDTipoRegistro", tipo: "numero", ancho: 16 },
    { cabecera: "TipoRegistro", tipo: "texto", ancho: 42 },
    { cabecera: "Descripción", tipo: "texto", ancho: 64 },
  ],
};

const LIBRO_REGISTROS: LibroXlsx = {
  hoja: "Registros",
  columnas: [
    { cabecera: "IDRegistro", tipo: "numero", ancho: 14 },
    { cabecera: "IDTipoRegistro", tipo: "numero", ancho: 16 },
    { cabecera: "Tipo", tipo: "texto", ancho: 36 },
    { cabecera: "Asunto", tipo: "texto", ancho: 56 },
    { cabecera: "Fecha", tipo: "fecha", ancho: 14 },
  ],
};

export function fechaHoyArchivo(ahora: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" })
    .format(ahora)
    .replaceAll("-", "");
}

export function registrarExportaciones(
  app: FastifyInstance,
  db?: Kysely<Database>,
  ahora: () => Date = () => new Date(),
): void {
  // SEG-011: Export the 21 certified record types catalogue to Excel.
  app.get("/api/tipos/exportar.xlsx", async (_request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const { rows } = await sql<{ c0: number; c1: string; c2: string }>`
      SELECT
        idtiporegistro::int AS c0,
        tiporegistro AS c1,
        coalesce("descripción", '') AS c2
      FROM seguridad_legacy.tb0tiporegistros
      WHERE idtiporegistro = ANY(${[...IDS_TIPOS_CERTIFICADOS]}::int[])
      ORDER BY idtiporegistro`.execute(db);

    app.observability.audit({
      action: "seguridad.tipos.export_xlsx",
      outcome: "success",
      resource: { type: "tipos_registro_export", id: "catalogo" },
      message: "Seguridad record types catalog exported to Excel",
      details: { row_count: rows.length },
    });

    const hoy = fechaHoyArchivo(ahora());
    return responderXlsx(reply, rows, `tipos-registro-seguridad-${hoy}.xlsx`, LIBRO_TIPOS);
  });

  // SEG-007 & SEG-012: Export filtered unified or type-specific records to Excel.
  app.get("/api/registros/exportar.xlsx", async (request, reply) => {
    const parsed = consultaRegistrosSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const consulta = parsed.data;
    if (!tieneCriteriosActivos(consulta)) {
      return reply.code(400).send({
        error: "Indique al menos un filtro o seleccione un tipo de registro antes de exportar.",
      });
    }

    const { rows: conteo } = await construirConsultaConteo(consulta).execute(db);
    const total = Number(conteo[0]?.total ?? 0);
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "registros") });
    }

    const { rows } = await construirConsultaExportacion(consulta, MAX_FILAS_EXPORTACION).execute(
      db,
    );

    // D106: Audit log with IDs and counts only; never log search terms or personal data.
    app.observability.audit({
      action: "seguridad.registros.export_xlsx",
      outcome: "success",
      resource: {
        type: "registros_export",
        id: consulta.tipo !== undefined ? `tipo-${consulta.tipo}` : "unificado",
      },
      message: "Seguridad records exported to Excel",
      details: {
        tipo_id: consulta.tipo ?? null,
        row_count: rows.length,
      },
    });

    const hoy = fechaHoyArchivo(ahora());
    const prefijo =
      consulta.tipo !== undefined ? `registros-tipo-${consulta.tipo}` : "registros-seguridad";
    return responderXlsx(reply, rows, `${prefijo}-${hoy}.xlsx`, LIBRO_REGISTROS);
  });
}
