import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { consultaSolicitudesSchema } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import {
  construirConsultaExportacion,
  construirConteoListado,
  errorDeConsulta,
  exportarFilas,
  type IdentidadConsulta,
  SIN_BD,
} from "./solicitudes.js";

const LIBRO_SOLICITUDES: LibroXlsx = {
  hoja: "Solicitudes",
  columnas: [
    { cabecera: "Código", tipo: "texto", ancho: 20 },
    { cabecera: "Tipo", tipo: "texto", ancho: 14 },
    { cabecera: "Estado (id)", tipo: "numero", ancho: 12 },
    { cabecera: "Estado", tipo: "texto", ancho: 24 },
    { cabecera: "Cód. expediente", tipo: "texto", ancho: 18 },
    { cabecera: "Nemotécnico", tipo: "texto", ancho: 20 },
    { cabecera: "Asunto", tipo: "texto", ancho: 56 },
    { cabecera: "Suministrador", tipo: "texto", ancho: 28 },
    { cabecera: "Resp. técnico", tipo: "texto", ancho: 24 },
    { cabecera: "Resp. calidad", tipo: "texto", ancho: 24 },
    { cabecera: "Días en estado", tipo: "numero", ancho: 14 },
    { cabecera: "Fecha creación", tipo: "fecha", ancho: 14 },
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
  app.get("/api/solicitudes/exportar.xlsx", async (request, reply) => {
    const parsed = consultaSolicitudesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const identidad = request.identidad;
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");

    const consulta = parsed.data;
    const actual: IdentidadConsulta = { rol: identidad.rol, usuarioId: identidad.usuarioId };
    const { rows: conteo } = await construirConteoListado(consulta, actual).execute(db);
    const total = Number(conteo[0]?.total ?? 0);
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "solicitudes") });
    }

    const { rows } = await construirConsultaExportacion(
      consulta,
      actual,
      MAX_FILAS_EXPORTACION,
    ).execute(db);

    // D106: audit with identifiers and counts only; never log search terms or personal data.
    app.observability.audit({
      action: "condor.solicitudes.export_xlsx",
      outcome: "success",
      resource: { type: "solicitudes_export", id: consulta.bandeja },
      message: "Condor solicitudes exported to Excel",
      details: { bandeja: consulta.bandeja, row_count: rows.length },
    });

    const hoy = fechaHoyArchivo(ahora());
    return responderXlsx(
      reply,
      exportarFilas(rows),
      `solicitudes-condor-${hoy}.xlsx`,
      LIBRO_SOLICITUDES,
    );
  });
}
