import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { Requisito, RequisitosSolicitud } from "../shared/requisitos.js";
import { numero } from "../shared/solicitudes.js";
import { leerPartesCompletas } from "./completitud.js";
import type { Database } from "./db.js";
import { REVISION, VALIDACION } from "./historial.js";
import {
  CON_RECHAZO,
  DESARROLLO_TECNICO,
  desdeSolicitud,
  ID_NO_VALIDO,
  MODIFICACION,
  NO_ENCONTRADA,
} from "./solicitud.js";
import { SIN_BD } from "./solicitudes.js";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const PREREGISTRO = 1;
const REGISTRO = 2;
const FORMALIZACION = 7;

/**
 * Draft of the last round with the RAC that is open or came back with an imported Word
 * (`ValidacionRevisionRepositorio.bas:235`). `[óÓ]`: ignoring case may leave accents out in some databases.
 */
const CON_BORRADOR = sql`coalesce((SELECT v.idadjunto > 0
  FROM condor_legacy.tbvalidacionrevision v
  WHERE v.idsolicitud = s.idsolicitud
    AND (v.fecharecepcion IS NULL OR v.comentarios ~* 'importaci[óÓ]n word')
  ORDER BY v.ordinal DESC NULLS LAST, v.id DESC LIMIT 1), false)`;

/** Only that stage: neither the PDF to sign, which has the name of the state, nor «Documento Final Firmado». */
const CON_CIERRE = sql`EXISTS (SELECT 1 FROM condor_legacy.tbadjuntos a
  WHERE a.idsolicitud = s.idsolicitud AND lower(a.etapawf) = 'cierre')`;

type Situacion = {
  tipo: string;
  estado: number;
  conRechazo: boolean;
  conBorrador: boolean;
  conCierre: boolean;
};
type Partes = Awaited<ReturnType<typeof leerPartesCompletas>>;

const manual = (clave: string, texto: string): Requisito => ({ clave, texto, estado: "manual" });
const calculado = (clave: string, texto: string, cumplido: boolean): Requisito => ({
  clave,
  texto,
  estado: cumplido ? "cumplido" : "pendiente",
});

/** `GenerarChecklistHTML` (`WorkflowServicio.cls:3511` at 26be0a2), the same for every profile. */
function listar(s: Situacion, partes: Partes): Requisito[] {
  switch (s.estado) {
    case PREREGISTRO:
      return [calculado("datos-generales", "Completar pestaña 'Datos Generales'", partes.general)];
    case REGISTRO:
      return [manual("revision-alcance", "Revisión del alcance (Manual)")];
    case DESARROLLO_TECNICO: {
      const texto = "Completar pestañas 'Detalle y Descripción' y 'Motivos'";
      // After a rejection, the Access shows a box instead (`:166`): `avisoEstado` of the summary.
      return s.conRechazo ? [] : [calculado("parte-tecnica", texto, partes.tecnica)];
    }
    case MODIFICACION:
      // The Access joins the three in one, never met (D-CON-49).
      return [
        manual("informacion-jp", "Validar la información indicada por el JP"),
        calculado("aprobacion-suministrador", "Aprobación del suministrador", partes.aprobacion),
        calculado("dictamen-rac", "Dictamen RAC", partes.rac),
      ];
    case VALIDACION:
      return [
        calculado("exportar-borrador", "Exportar borrador", s.conBorrador),
        // Never met here: once registered, the solicitud is already in Revisión.
        calculado("fecha-envio-rac", "Registrar Fecha Envío RAC", false),
      ];
    case REVISION:
      return [calculado("validacion-tecnica", "Validación de Datos Técnicos", partes.tecnica)];
    case FORMALIZACION:
      return [calculado("documento-cierre", "Adjuntar documento de Cierre firmado", s.conCierre)];
    default:
      return [];
  }
}

/** `GET /api/solicitudes/:id/requisitos`: same access and errors as the summary. */
export function registrarRequisitos(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/requisitos",
    async ({ params }, reply): Promise<RequisitosSolicitud> => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const { rows } = await sql<Situacion>`SELECT s.tiposolicitud AS tipo,
          s.idestadointerno AS estado, ${CON_RECHAZO} AS "conRechazo",
          ${CON_BORRADOR} AS "conBorrador", ${CON_CIERRE} AS "conCierre"
        ${desdeSolicitud(id.data)}`.execute(db);
      if (!rows[0]) return reply.code(404).send({ error: NO_ENCONTRADA });
      const partes = await leerPartesCompletas(db, id.data, rows[0].tipo);
      return { requisitos: listar(rows[0], partes) };
    },
  );
}
