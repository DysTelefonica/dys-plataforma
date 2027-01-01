import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type {
  DetalleEstado,
  EnvioRac,
  HistorialSolicitud,
  RechazoCalidad,
} from "../shared/historial.js";
import { numero } from "../shared/solicitudes.js";
import { MAS_RECIENTES } from "./adjuntos.js";
import type { Database } from "./db.js";
import { leerCambios } from "./rechazo.js";
import {
  DESARROLLO_TECNICO,
  ID_NO_VALIDO,
  MODIFICACION,
  NO_ENCONTRADA,
  RECHAZADA,
} from "./solicitud.js";
import { APROBADA, SIN_BD } from "./solicitudes.js";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
export const VALIDACION = 5;
export const REVISION = 6;

type Estado = {
  id: number;
  nombre: string;
  descripcion: string | null;
  esFinal: boolean;
  orden: number;
};
type Transicion = { anterior: number; nuevo: number; fecha: string; usuario: string | null };

export type DatosHistorial = {
  fechaCreacion: string;
  idEstado: number;
  /** In catalog order. */
  estados: Estado[];
  /** Oldest first. */
  transiciones: Transicion[];
  /** Rejections by Calidad, active or not. */
  numRechazos: number;
  /** Last round with the RAC; null if there is none. */
  ultimaVueltaRac: number | null;
  rechazos: (Omit<RechazoCalidad, "cambios"> & { cambiosTecnico: string | null })[];
  enviosRac: EnvioRac[];
  /** Newest first. */
  adjuntos: { id: number; etapa: string | null }[];
};

/** Clock time in Madrid, in the format of the stored dates, whatever the time zone of the server. */
export const ahoraEnMadrid = (instante = new Date()): string =>
  instante.toLocaleString("sv-SE", { timeZone: "Europe/Madrid" }).replace(" ", "T");

/** `DateDiff("n")` of VBA: minute changes on the clock, not elapsed time. */
const minutoDe = (fecha: string) => Math.floor(Date.parse(`${fecha}Z`) / 60_000);
const minutosEntre = (desde: string, hasta: string) => minutoDe(hasta) - minutoDe(desde);

function cambiosDe(cambiosTecnico: string | null) {
  const { hayCambios, cambios } = leerCambios(cambiosTecnico);
  return hayCambios || cambios.ilegible ? cambios : null;
}

/**
 * «Abrir Word» (`WorkflowServicio.cls:470` and `:4315` at 26be0a2): only by the name of the state, never by its number
 * or by an old name such as «Cierre». Like the Access database, it ignores case but not accents.
 */
const documentoDe = (estado: string, adjuntos: DatosHistorial["adjuntos"]) =>
  adjuntos.find((a) => a.etapa?.toLowerCase() === estado.toLowerCase())?.id ?? null;

/** Same rules as `SolicitudServicio.cls:327` and `WorkflowServicio.cls:378` and `:3190` at 26be0a2. */
export function calcularHistorial(datos: DatosHistorial, ahora: string): HistorialSolicitud {
  const { fechaCreacion, idEstado, estados, transiciones, numRechazos, ultimaVueltaRac } = datos;
  const actual = estados.find((e) => e.id === idEstado);
  const enCurso = !actual?.esFinal;
  const ultimoCambio = transiciones.at(-1)?.fecha ?? fechaCreacion;

  const minutos = new Map<number, number>();
  const sumar = (estado: number, desde: string, hasta: string) =>
    minutos.set(estado, (minutos.get(estado) ?? 0) + minutosEntre(desde, hasta));
  transiciones.forEach((t, i) => {
    sumar(t.anterior, transiciones[i - 1]?.fecha ?? fechaCreacion, t.fecha);
  });
  if (enCurso) sumar(idEstado, ultimoCambio, ahora);

  const detalle = ({ id, nombre }: Estado): DetalleEstado => {
    const entrada = transiciones.findLast((t) => t.nuevo === id);
    const salida = transiciones.findLast((t) => t.anterior === id);
    const conRechazos = id === DESARROLLO_TECNICO || id === MODIFICACION;
    const conRac = id === VALIDACION || id === REVISION;
    const vueltas = conRechazos ? numRechazos : conRac ? ultimaVueltaRac : null;
    return {
      inicio: entrada?.fecha ?? null,
      fin: salida?.fecha ?? null,
      cerradoPor: salida?.usuario ?? null,
      vueltas: vueltas || null,
      idAdjunto: documentoDe(nombre, datos.adjuntos),
    };
  };
  const esAnterior = ({ id, orden }: Estado) =>
    actual !== undefined &&
    orden < actual.orden &&
    id !== RECHAZADA &&
    !(id === APROBADA && idEstado === RECHAZADA);

  const ciclo = minutosEntre(fechaCreacion, enCurso ? ahora : ultimoCambio);
  return {
    tiempoCiclo: { minutos: Math.max(0, ciclo), enCurso },
    estados: estados.map((e) => ({
      id: e.id,
      nombre: e.nombre,
      descripcion: e.descripcion,
      minutos: Math.max(0, minutos.get(e.id) ?? 0),
      detalle: esAnterior(e) ? detalle(e) : null,
    })),
    rechazos: datos.rechazos.map(({ cambiosTecnico, ...rechazo }) => ({
      ...rechazo,
      cambios: cambiosDe(cambiosTecnico),
    })),
    enviosRac: datos.enviosRac,
  };
}

/**
 * Inside JSON, PostgreSQL writes dates in ISO 8601. Rejections come only from `tbrechazos`, as in the Access.
 * Lists: `RechazoRepositorio.bas:283`, `ValidacionRevisionRepositorio.bas:115` and `WorkflowServicio.cls:741`
 * at 26be0a2. The Access leaves ties undefined; here the last one recorded goes first.
 */
async function leerDatos(db: Kysely<Database>, id: number): Promise<DatosHistorial | undefined> {
  const { rows } = await sql<DatosHistorial>`SELECT
      to_char(s.fechacreacion, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaCreacion",
      s.idestadointerno AS "idEstado",
      (SELECT coalesce(json_agg(json_build_object('id', est.idestado, 'nombre', est.nombreestado,
          'descripcion', est.descripcion,
          'esFinal', est.esestadofinal = -1, 'orden', est.orden) ORDER BY est.orden, est.idestado), '[]')
        FROM condor_legacy.tbestados est) AS estados,
      (SELECT coalesce(json_agg(json_build_object('anterior', l.idestadoanterior,
          'nuevo', l.idestadonuevo, 'fecha', l.fechatransicion, 'usuario', l.usuariotransicion)
          ORDER BY l.fechatransicion, l.idlogestado), '[]')
        FROM condor_legacy.tblogestados l
        WHERE l.idsolicitud = s.idsolicitud AND l.fechatransicion IS NOT NULL) AS transiciones,
      (SELECT count(*)::int FROM condor_legacy.tbrechazos r
        WHERE r.idsolicitud = s.idsolicitud) AS "numRechazos",
      (SELECT max(v.ordinal) FROM condor_legacy.tbvalidacionrevision v
        WHERE v.idsolicitud = s.idsolicitud) AS "ultimaVueltaRac",
      (SELECT coalesce(json_agg(json_build_object('fecha', r.fecharechazo, 'autor', r.usuariorechazo,
          'motivo', r.motivoprincipal, 'comentarios', r.comentarios, 'cambiosTecnico', r.cambiostecnico)
          ORDER BY r.fecharechazo DESC NULLS LAST, r.idrechazo DESC), '[]')
        FROM condor_legacy.tbrechazos r WHERE r.idsolicitud = s.idsolicitud) AS rechazos,
      (SELECT coalesce(json_agg(json_build_object('vuelta', v.ordinal, 'envio', v.fechaenvio,
          'recepcion', v.fecharecepcion, 'usuario', v.usuario,
          'resultado', CASE WHEN upper(v.resultado) IN ('APROBADO', 'COMENTARIOS')
            THEN upper(v.resultado) ELSE 'PENDIENTE' END,
          'observaciones', v.comentarios,
          'idAdjunto', CASE WHEN v.idadjunto > 0 THEN v.idadjunto END)
          ORDER BY v.ordinal DESC NULLS LAST, v.id DESC), '[]')
        FROM condor_legacy.tbvalidacionrevision v
        WHERE v.idsolicitud = s.idsolicitud) AS "enviosRac",
      (SELECT coalesce(json_agg(json_build_object('id', a.idadjunto, 'etapa', a.etapawf)
          ${MAS_RECIENTES}), '[]')
        FROM condor_legacy.tbadjuntos a WHERE a.idsolicitud = s.idsolicitud) AS adjuntos
    FROM condor_legacy.tbsolicitudes s
    JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = s.idexpediente
    WHERE s.idsolicitud = ${id}`.execute(db);
  return rows[0];
}

/** `GET /api/solicitudes/:id/historial`: same access and errors as the summary. */
export function registrarHistorial(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>(
    "/api/solicitudes/:id/historial",
    async ({ params }, reply) => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const datos = await leerDatos(db, id.data);
      if (!datos) return reply.code(404).send({ error: NO_ENCONTRADA });
      return calcularHistorial(datos, ahoraEnMadrid());
    },
  );
}
