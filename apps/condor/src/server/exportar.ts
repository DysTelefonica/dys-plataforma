import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Kysely } from "kysely";
import { consultaPeticionesSchema, nombreResultado } from "../shared/peticiones.js";
import { consultaSolicitudesSchema } from "../shared/solicitudes.js";
import type { Database } from "./db.js";
import { errorDePeticiones, listarPeticiones, SIN_BD as SIN_BD_PETICIONES } from "./peticiones.js";
import { errorDeConsulta, listarSolicitudes, SIN_BD } from "./solicitudes.js";

/** Columns of each list on the screen, with its names and order. */
const SOLICITUDES: LibroXlsx = {
  hoja: "Solicitudes",
  columnas: [
    { cabecera: "Código", tipo: "texto", ancho: 22 },
    { cabecera: "Estado", tipo: "texto", ancho: 24 },
    { cabecera: "Tipo", tipo: "texto", ancho: 40 },
    { cabecera: "Nemotécnico", tipo: "texto", ancho: 24 },
    { cabecera: "Responsable técnico", tipo: "texto", ancho: 30 },
    { cabecera: "Responsable de calidad", tipo: "texto", ancho: 30 },
  ],
};
const PETICIONES: LibroXlsx = {
  hoja: "Peticiones",
  columnas: [
    { cabecera: "Expediente", tipo: "texto", ancho: 20 },
    { cabecera: "Nemotécnico", tipo: "texto", ancho: 24 },
    { cabecera: "Sub-suministrador", tipo: "texto", ancho: 30 },
    { cabecera: "Tipo", tipo: "texto", ancho: 14 },
    { cabecera: "Resultado", tipo: "texto", ancho: 14 },
    // «Pendiente» stays as text.
    { cabecera: "ID Solicitud", tipo: "numero", ancho: 14 },
    { cabecera: "Resp. Calidad", tipo: "texto", ancho: 30 },
    { cabecera: "Fecha alta", tipo: "fecha", ancho: 14 },
  ],
};

/** Every page of the list, in one. */
const TODAS = { pagina: 1, porPagina: MAX_FILAS_EXPORTACION };

type Exportacion = {
  que: "solicitudes" | "peticiones";
  libro: LibroXlsx;
  total: number;
  /** Cells of each row, in the order of the columns. */
  filas: (string | number | null)[][];
};

function responder(
  app: FastifyInstance,
  reply: FastifyReply,
  { que, libro, total, filas }: Exportacion,
) {
  if (total > MAX_FILAS_EXPORTACION) {
    // Condor addresses the person as «usted»; the shared text does not.
    const error = errorDeTope(total, que).replace("Acota", "Acote");
    return reply.code(400).send({ error });
  }
  // Only the count: the filters can have names.
  app.observability.audit({
    action: `condor.${que}.export_xlsx`,
    outcome: "success",
    resource: { type: `${que}_export`, id: "lista" },
    message: `Condor ${que} exported to Excel`,
    details: { row_count: filas.length },
  });
  const celdas = filas.map((fila) =>
    Object.fromEntries(
      fila.map((valor, i) => [`c${i}`, typeof valor === "string" ? valor.trim() : valor]),
    ),
  );
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  return responderXlsx(reply, celdas, `${que}-condor-${hoy.replaceAll("-", "")}.xlsx`, libro);
}

/** The two lists in Excel: the same query, permissions and errors as each one, with every page. */
export function registrarExportaciones(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/solicitudes/exportar.xlsx", async ({ identidad, query }, reply) => {
    if (!identidad?.rol) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const consulta = consultaSolicitudesSchema.safeParse(query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const { total, filas } = await listarSolicitudes(db, { ...consulta.data, ...TODAS }, identidad);
    return responder(app, reply, {
      que: "solicitudes",
      libro: SOLICITUDES,
      total,
      filas: filas.map((f) => [
        f.codigo,
        f.estado.trim() || "Desconocido",
        f.tipoNombre,
        f.nemotecnico,
        f.responsableTecnico,
        f.responsableCalidad,
      ]),
    });
  });
  app.get("/api/peticiones/exportar.xlsx", async ({ query }, reply) => {
    const consulta = consultaPeticionesSchema.safeParse(query);
    if (!consulta.success)
      return reply.code(400).send({ error: errorDePeticiones(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD_PETICIONES });
    const { total, filas } = await listarPeticiones(db, { ...consulta.data, ...TODAS });
    return responder(app, reply, {
      que: "peticiones",
      libro: PETICIONES,
      total,
      filas: filas.map((f) => [
        f.codigoExpediente,
        f.nemotecnico,
        f.subsuministrador,
        f.tipo,
        nombreResultado(f.resultado),
        f.idSolicitud || "Pendiente",
        f.responsableCalidad,
        f.fechaCreacion.slice(0, 10),
      ]),
    });
  });
}
