import {
  errorDeTope,
  type HojaXlsx,
  type LibroXlsx,
  MAX_FILAS_EXPORTACION,
  responderXlsx,
} from "@dys/excel";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import type {
  AccionArbol,
  ArbolRespuesta,
  HistoricoEstadoRiesgo,
  PlanArbol,
  RiesgoArbol,
} from "../shared/arbol.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { listarTecnicosDropdown } from "./proyectos-escritura.js";
import {
  esAccionVencida,
  esRiesgoRetirado,
  esSi,
  evaluarPublicabilidadEdicion,
  evaluarPublicabilidadPlan,
  fechaHoraIso,
  fechaIso,
  ordenarRiesgos,
  resumirPublicabilidad,
  tecnicoAutorizadoEnProyecto,
} from "./publicabilidad.js";
import {
  cargarCodigosConPlanAsociadoInvalido,
  evaluarPublicabilidadRiesgo,
} from "./publicabilidad-riesgo.js";
import { nombrarAutores } from "./usuario-red.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const queryArbolSchema = z.object({
  edicion: z.coerce.number().int().positive().optional(),
  edicionId: z.coerce.number().int().positive().optional(),
});

const LIBRO_RIESGOS: LibroXlsx = {
  hoja: "Riesgos",
  columnas: [
    { cabecera: "Prioridad", tipo: "numero", ancho: 12 },
    { cabecera: "Código", tipo: "texto", ancho: 12 },
    { cabecera: "Descripción", tipo: "texto", ancho: 44 },
    { cabecera: "Causa raíz", tipo: "texto", ancho: 36 },
    { cabecera: "Estado", tipo: "texto", ancho: 16 },
    { cabecera: "Impacto global", tipo: "texto", ancho: 16 },
    { cabecera: "Vulnerabilidad", tipo: "texto", ancho: 16 },
    { cabecera: "Valoración", tipo: "texto", ancho: 14 },
    { cabecera: "Mitigación", tipo: "texto", ancho: 14 },
    { cabecera: "Contingencia", tipo: "texto", ancho: 16 },
    { cabecera: "Publicable", tipo: "texto", ancho: 14 },
    { cabecera: "Motivo incompleto", tipo: "texto", ancho: 38 },
  ],
};

type ResultadoCarga =
  | { estado: 200; datos: ArbolRespuesta }
  | { estado: 403; error: string }
  | { estado: 404; error: string };

/** Groups rows by a numeric key, keeping their order. */
function agruparPor<T>(filas: readonly T[], clave: (fila: T) => number): Map<number, T[]> {
  const grupos = new Map<number, T[]>();
  for (const fila of filas) {
    const grupo = grupos.get(clave(fila));
    if (grupo) grupo.push(fila);
    else grupos.set(clave(fila), [fila]);
  }
  return grupos;
}

/** Loads the 4-level risk tree for a project edition using 4 batched queries (no legacy cache tables). */
async function cargarArbol(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  edicionSolicitada?: number,
  edicionIdSolicitada?: number,
): Promise<ResultadoCarga> {
  // Batch 1: project header, editions list, and expediente responsibles (for Técnico authorization).
  const [proyecto, ediciones] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .orderBy("edicion", "desc")
      .orderBy("idedicion", "desc")
      .execute(),
  ]);

  if (!proyecto) {
    return { estado: 404, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }

  if (!esDeCalidad(identidad)) {
    const responsables =
      proyecto.idexpediente != null
        ? await db
            .selectFrom("expedientes_legacy.tbexpedientesresponsables")
            .select("idusuario")
            .where("idexpediente", "=", proyecto.idexpediente)
            .execute()
        : [];
    const autorizado = tecnicoAutorizadoEnProyecto(identidad, {
      responsablesExpedienteIds: responsables.map((r) => r.idusuario),
      cadenaNombreAutorizados: proyecto.cadenanombreautorizados,
    });
    if (!autorizado) {
      return {
        estado: 403,
        error: "No tiene permisos para consultar esta gestión de riesgo.",
      };
    }
  }

  const edicionActiva =
    edicionIdSolicitada != null
      ? ediciones.find((e) => e.idedicion === edicionIdSolicitada)
      : edicionSolicitada != null
        ? ediciones.find((e) => e.edicion === edicionSolicitada)
        : ediciones[0];

  if (!edicionActiva) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const idsEdicionesHastaActual = ediciones
    .filter((e) => e.edicion <= edicionActiva.edicion)
    .map((e) => e.idedicion);
  const edicionPorId = new Map(ediciones.map((e) => [e.idedicion, e.edicion]));

  // Batch 2: all risks up to the selected edition (for both current tree & history), edition suppliers, anexos, changes flag, and signatories.
  const [todosLosRiesgos, suministradoresEdicion, anexosProyecto, cambioConAnterior, firmantes] =
    await Promise.all([
      idsEdicionesHastaActual.length > 0
        ? db
            .selectFrom("gestion_riesgos_legacy.tbriesgos")
            .selectAll()
            .where("idedicion", "in", idsEdicionesHastaActual)
            .execute()
        : Promise.resolve([]),
      db
        .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
        .select(["id", "idsuministrador", "idanexo"])
        .where("idedicion", "=", edicionActiva.idedicion)
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbanexos")
        .select([
          "idanexo",
          "idproyecto",
          "idedicion",
          "idriesgo",
          "evidenciaute",
          "evidenciasuministrador",
          "idaccionmitigacion",
          "idaccioncontingencia",
        ])
        .where((eb) =>
          eb.or([eb("idproyecto", "=", idProyecto), eb("idedicion", "=", edicionActiva.idedicion)]),
        )
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbcambios")
        .select("idcambio")
        .where("idproyecto", "=", idProyecto)
        .where("edicionfinal", "=", edicionActiva.edicion)
        .limit(1)
        .executeTakeFirst(),
      listarTecnicosDropdown(db),
    ]);

  const riesgosEdicion = todosLosRiesgos.filter((r) => r.idedicion === edicionActiva.idedicion);
  const idsRiesgo = riesgosEdicion.map((r) => r.idriesgo);

  // Batch 3: PM and PC plans for the selected edition's risks.
  const [planesPm, planesPc] =
    idsRiesgo.length > 0
      ? await Promise.all([
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
            .selectAll()
            .where("idriesgo", "in", idsRiesgo)
            .orderBy("codmitigacion", "asc")
            .orderBy("idmitigacion", "asc")
            .execute(),
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
            .selectAll()
            .where("idriesgo", "in", idsRiesgo)
            .orderBy("codcontingencia", "asc")
            .orderBy("idcontingencia", "asc")
            .execute(),
        ])
      : [[], []];

  const idsPm = planesPm.map((p) => p.idmitigacion);
  const idsPc = planesPc.map((p) => p.idcontingencia);

  // Batch 4: PM and PC actions for those plans, and materializations with an invalid plan.
  const [accionesPm, accionesPc, codigosConPlanInvalido] = await Promise.all([
    idsPm.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .selectAll()
          .where("idmitigacion", "in", idsPm)
          .orderBy("codaccion", "asc")
          .orderBy("idaccionmitigacion", "asc")
          .execute()
      : Promise.resolve([]),
    idsPc.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .selectAll()
          .where("idcontingencia", "in", idsPc)
          .orderBy("codaccion", "asc")
          .orderBy("idaccioncontingencia", "asc")
          .execute()
      : Promise.resolve([]),
    cargarCodigosConPlanAsociadoInvalido(db, idProyecto),
  ]);

  // Index anexos and edition evidence flags.
  let tieneEvidenciaUte = false;
  let tieneEvidenciaSuministrador = false;
  let anexosEdicion = 0;
  const anexosPorRiesgo = new Map<number, number>();
  const anexosPorAccionPm = new Map<number, number>();
  const anexosPorAccionPc = new Map<number, number>();

  for (const a of anexosProyecto) {
    if (a.idedicion === edicionActiva.idedicion) {
      anexosEdicion += 1;
      if (esSi(a.evidenciaute)) tieneEvidenciaUte = true;
      if (esSi(a.evidenciasuministrador)) tieneEvidenciaSuministrador = true;
    }
    if (a.idriesgo != null) {
      anexosPorRiesgo.set(a.idriesgo, (anexosPorRiesgo.get(a.idriesgo) ?? 0) + 1);
    }
    if (a.idaccionmitigacion != null) {
      anexosPorAccionPm.set(
        a.idaccionmitigacion,
        (anexosPorAccionPm.get(a.idaccionmitigacion) ?? 0) + 1,
      );
    }
    if (a.idaccioncontingencia != null) {
      anexosPorAccionPc.set(
        a.idaccioncontingencia,
        (anexosPorAccionPc.get(a.idaccioncontingencia) ?? 0) + 1,
      );
    }
  }

  // Index historical states per risk code up to the selected edition.
  const historicoPorCodigo = new Map<string, HistoricoEstadoRiesgo[]>();
  for (const r of todosLosRiesgos) {
    const edNum = edicionPorId.get(r.idedicion);
    if (edNum == null) continue;
    const lista = historicoPorCodigo.get(r.codigoriesgo) ?? [];
    lista.push({
      edicion: edNum,
      fecha: fechaIso(r.fechaestado) ?? fechaIso(r.fechadetectado),
      estado: r.estado ?? "Sin estado",
      valoracion: r.valoracion,
    });
    historicoPorCodigo.set(r.codigoriesgo, lista);
  }
  for (const lista of historicoPorCodigo.values()) {
    lista.sort((a, b) => a.edicion - b.edicion);
  }

  // Index actions by plan ID.
  const accionesPorPm = new Map<number, AccionArbol[]>();
  for (const a of accionesPm) {
    const fechaFinPrevista = fechaIso(a.fechafinprevista);
    const fechaFinReal = fechaIso(a.fechafinreal);
    const item: AccionArbol = {
      id: `PMA|${a.idaccionmitigacion}`,
      idAccion: a.idaccionmitigacion,
      tipoPlan: "PM",
      codigo: a.codaccion ?? `AM-${a.idaccionmitigacion}`,
      descripcion: a.accion ?? "",
      responsable: a.responsableaccion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista,
      fechaFinReal,
      esUltimaAccion: esSi(a.esultimaaccion),
      estado: a.estado,
      vencida: esAccionVencida({ fechaFinPrevista, fechaFinReal }),
      incompleto: false,
      anexos: anexosPorAccionPm.get(a.idaccionmitigacion) ?? 0,
    };
    const lista = accionesPorPm.get(a.idmitigacion) ?? [];
    lista.push(item);
    accionesPorPm.set(a.idmitigacion, lista);
  }

  const accionesPorPc = new Map<number, AccionArbol[]>();
  for (const a of accionesPc) {
    const fechaFinPrevista = fechaIso(a.fechafinprevista);
    const fechaFinReal = fechaIso(a.fechafinreal);
    const item: AccionArbol = {
      id: `PCA|${a.idaccioncontingencia}`,
      idAccion: a.idaccioncontingencia,
      tipoPlan: "PC",
      codigo: a.codaccion ?? `AC-${a.idaccioncontingencia}`,
      descripcion: a.accion ?? "",
      responsable: a.responsableaccion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista,
      fechaFinReal,
      esUltimaAccion: esSi(a.esultimaaccion),
      estado: a.estado,
      vencida: esAccionVencida({ fechaFinPrevista, fechaFinReal }),
      incompleto: false,
      anexos: anexosPorAccionPc.get(a.idaccioncontingencia) ?? 0,
    };
    const lista = accionesPorPc.get(a.idcontingencia) ?? [];
    lista.push(item);
    accionesPorPc.set(a.idcontingencia, lista);
  }

  const publicada = edicionActiva.fechapublicacion != null;
  const esUltimaEdicion = ediciones[0]?.idedicion === edicionActiva.idedicion;
  const esPrimeraEdicion = ediciones[ediciones.length - 1]?.idedicion === edicionActiva.idedicion;
  const esActiva = esUltimaEdicion && !publicada;
  const propuestaEsUltimaEdicion = edicionActiva.propuestaesultimaedicion === -1;
  const enUte = esSi(proyecto.enute);
  const pubEdicion = evaluarPublicabilidadEdicion({
    publicada,
    enUte,
    tieneEvidenciaUte,
    tieneSuministradores: suministradoresEdicion.length > 0,
    tieneEvidenciaSuministrador,
  });

  // Index plans by risk ID.
  const planesPmPorRiesgo = new Map<number, typeof planesPm>();
  for (const p of planesPm) {
    const lista = planesPmPorRiesgo.get(p.idriesgo) ?? [];
    lista.push(p);
    planesPmPorRiesgo.set(p.idriesgo, lista);
  }
  const planesPcPorRiesgo = new Map<number, typeof planesPc>();
  for (const p of planesPc) {
    const lista = planesPcPorRiesgo.get(p.idriesgo) ?? [];
    lista.push(p);
    planesPcPorRiesgo.set(p.idriesgo, lista);
  }

  const filasPorPm = agruparPor(accionesPm, (a) => a.idmitigacion);
  const filasPorPc = agruparPor(accionesPc, (a) => a.idcontingencia);

  const riesgosSinOrden: RiesgoArbol[] = riesgosEdicion.map((r) => {
    const retirado = esRiesgoRetirado(r);
    const retiradoSinVisar =
      r.fechajustificacionretiroriesgo != null &&
      r.fechaaprobacionretiroporcalidad == null &&
      r.fecharechazoretiroporcalidad == null;
    const pubRiesgo = evaluarPublicabilidadRiesgo({
      edicionActiva: esActiva,
      esUltimaEdicion: propuestaEsUltimaEdicion,
      requiereBiblioteca: esSi(proyecto.requiereriesgodebiblioteca),
      riesgo: r,
      planesMitigacion: (planesPmPorRiesgo.get(r.idriesgo) ?? []).map(
        (p) => filasPorPm.get(p.idmitigacion) ?? [],
      ),
      planesContingencia: (planesPcPorRiesgo.get(r.idriesgo) ?? []).map(
        (p) => filasPorPc.get(p.idcontingencia) ?? [],
      ),
      planAsociadoInvalido: codigosConPlanInvalido.has(r.codigoriesgo),
    });

    const planes: PlanArbol[] = [
      ...(planesPmPorRiesgo.get(r.idriesgo) ?? []).map((p): PlanArbol => {
        const acciones = accionesPorPm.get(p.idmitigacion) ?? [];
        const pubPlan = evaluarPublicabilidadPlan({
          publicada,
          tipo: "PM",
          estadoRiesgo: r.estado,
          riesgoRetirado: retirado,
          totalAcciones: acciones.length,
          esUltimaEdicion: propuestaEsUltimaEdicion,
        });
        return {
          id: `PM|${p.idmitigacion}`,
          idPlan: p.idmitigacion,
          tipo: "PM",
          codigo: p.codmitigacion ?? `PM-${p.idmitigacion}`,
          disparador: p.disparadordelplan ?? "",
          estado: p.estado,
          fechaActivacion: fechaIso(p.fechadeactivacion),
          fechaDesactivacion: fechaIso(p.fechadesactivacion),
          incompleto: pubPlan.incompleto,
          motivoIncompleto: pubPlan.motivo,
          anexos: acciones.reduce((acc, a) => acc + a.anexos, 0),
          acciones,
        };
      }),
      ...(planesPcPorRiesgo.get(r.idriesgo) ?? []).map((p): PlanArbol => {
        const acciones = accionesPorPc.get(p.idcontingencia) ?? [];
        const pubPlan = evaluarPublicabilidadPlan({
          publicada,
          tipo: "PC",
          estadoRiesgo: r.estado,
          riesgoRetirado: retirado,
          totalAcciones: acciones.length,
          esUltimaEdicion: propuestaEsUltimaEdicion,
        });
        return {
          id: `PC|${p.idcontingencia}`,
          idPlan: p.idcontingencia,
          tipo: "PC",
          codigo: p.codcontingencia ?? `PC-${p.idcontingencia}`,
          disparador: p.disparadordelplan ?? "",
          estado: p.estado,
          fechaActivacion: fechaIso(p.fechadeactivacion),
          fechaDesactivacion: fechaIso(p.fechadesactivacion),
          incompleto: pubPlan.incompleto,
          motivoIncompleto: pubPlan.motivo,
          anexos: acciones.reduce((acc, a) => acc + a.anexos, 0),
          acciones,
        };
      }),
    ];

    return {
      id: `R|${r.idriesgo}`,
      idRiesgo: r.idriesgo,
      codigo: r.codigoriesgo,
      codigoUnico: r.codigounico,
      descripcion: r.descripcion ?? "",
      causaRaiz: r.causaraiz,
      estado: r.estado ?? "Sin estado",
      fechaEstado: fechaIso(r.fechaestado),
      priorizacion: r.priorizacion,
      impactoGlobal: r.impactoglobal,
      vulnerabilidad: r.vulnerabilidad,
      valoracion: r.valoracion,
      plazo: r.plazo,
      calidad: r.calidad,
      coste: r.coste,
      mitigacion: r.mitigacion,
      contingencia: r.contingencia,
      requierePlanContingencia: esSi(r.requiereplancontingencia),
      fechaDetectado: fechaIso(r.fechadetectado),
      detectadoPor: r.detectadopor,
      entidadDetecta: r.entidaddetecta,
      origen: r.origen,
      codigoBiblioteca: r.codriesgobiblioteca,
      esAlto: r.valoracion === "Alto" || r.valoracion === "Muy Alto",
      esPrincipal: r.idriesgoprincipal != null,
      idRiesgoPrincipal: r.idriesgoprincipal,
      retirado,
      retiradoSinVisar,
      incompleto: pubRiesgo.incompleto,
      motivoIncompleto: pubRiesgo.motivos.join(" ") || null,
      anexos: anexosPorRiesgo.get(r.idriesgo) ?? 0,
      historico: historicoPorCodigo.get(r.codigoriesgo) ?? [],
      planes,
    };
  });

  const riesgos = ordenarRiesgos(riesgosSinOrden, false);
  const publicabilidad = resumirPublicabilidad(pubEdicion.incompleto, riesgos);

  const nombreAutor = await nombrarAutores(db, [edicionActiva.usuarioultimocambio]);
  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        idExpediente: proyecto.idexpediente,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
        nombreParaNodo: proyecto.nombreparanodo,
        codigoDocumento: proyecto.codigodocumento,
        juridica: proyecto.juridica,
        cliente: proyecto.cliente,
        responsableCalidad: proyecto.nombreusuariocalidad,
        enUte,
        cerrado: proyecto.fechacierre != null,
        fechaPrevistaCierre: fechaIso(proyecto.fechaprevistacierre),
        fechaCierre: fechaIso(proyecto.fechacierre),
        fechaFirmaContrato: fechaIso(proyecto.fechafirmacontrato),
      },
      ediciones: ediciones.map((e) => ({
        idEdicion: e.idedicion,
        edicion: e.edicion,
        fechaEdicion: fechaIso(e.fechaedicion),
        fechaPublicacion: fechaIso(e.fechapublicacion),
        publicada: e.fechapublicacion != null,
      })),
      edicion: {
        id: `ED|${edicionActiva.idedicion}`,
        idEdicion: edicionActiva.idedicion,
        edicion: edicionActiva.edicion,
        publicada,
        esActiva,
        esPrimeraEdicion,
        esUltimaEdicion,
        propuestaEsUltimaEdicion,
        fechaPreparadaParaPublicar: fechaIso(edicionActiva.fechapreparadaparapublicar),
        usuarioProponePublicar: edicionActiva.usuarioproponepublicar,
        propuestaRechazadaFecha: fechaIso(edicionActiva.propuestarechazadaporcalidadfecha),
        propuestaRechazadaMotivo: edicionActiva.propuestarechazadaporcalidadmotivo,
        idDocumentoAgedo: edicionActiva.iddocumentoagedo,
        tieneCambiosConEdicionAnterior: cambioConAnterior !== undefined,
        fechaEdicion: fechaIso(edicionActiva.fechaedicion),
        fechaPublicacion: fechaIso(edicionActiva.fechapublicacion),
        fechaMaxProximaPublicacion: fechaIso(
          edicionActiva.fechamaxproximapublicacion ?? proyecto.fechamaxproximapublicacion,
        ),
        elaborado: edicionActiva.elaborado ?? proyecto.elaborado,
        revisado: edicionActiva.revisado ?? proyecto.revisado,
        aprobado: edicionActiva.aprobado ?? proyecto.aprobado,
        entregadoACliente: esSi(edicionActiva.entregadoaclienteorac),
        comentarios: edicionActiva.comentarios,
        nombreArchivoInforme: edicionActiva.nombrearchivoinforme,
        incompleto: pubEdicion.incompleto,
        motivosIncompleto: pubEdicion.motivos,
        anexos: anexosEdicion,
        suministradores: suministradoresEdicion.length,
        fechaUltimoCambio: fechaHoraIso(edicionActiva.fechaultimocambio),
        usuarioUltimoCambio: nombreAutor(edicionActiva.usuarioultimocambio),
      },
      riesgos,
      publicabilidad,
      totalAnexosProyecto: anexosProyecto.length,
      firmantes,
    },
  };
}

export function registrarRutasArbol(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/gestiones/:id/arbol", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsSchema.safeParse(request.params);
    const query = queryArbolSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }
    const res = await cargarArbol(
      db,
      request.identidad,
      params.data.id,
      query.data.edicion,
      query.data.edicionId,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.get("/api/gestiones/:id/excel", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsSchema.safeParse(request.params);
    const query = queryArbolSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }
    const res = await cargarArbol(
      db,
      request.identidad,
      params.data.id,
      query.data.edicion,
      query.data.edicionId,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });

    const { proyecto, edicion, riesgos } = res.datos;
    if (riesgos.length > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(riesgos.length, "riesgos") });
    }

    const filasRiesgos = riesgos.map((r) => ({
      c0: r.priorizacion,
      c1: r.codigo,
      c2: r.descripcion,
      c3: r.causaRaiz,
      c4: r.estado,
      c5: r.impactoGlobal,
      c6: r.vulnerabilidad,
      c7: r.valoracion,
      c8: r.mitigacion,
      c9: r.contingencia,
      c10: r.incompleto ? "Pendiente" : "Listo",
      c11: r.motivoIncompleto,
    }));

    const filasPlanes: Record<string, string | number | null>[] = [];
    for (const r of riesgos) {
      for (const p of r.planes) {
        if (p.acciones.length === 0) {
          filasPlanes.push({
            c0: r.codigo,
            c1: p.tipo,
            c2: p.codigo,
            c3: p.disparador,
            c4: p.estado,
            c5: null,
            c6: null,
            c7: null,
            c8: null,
            c9: null,
            c10: null,
          });
        } else {
          for (const a of p.acciones) {
            filasPlanes.push({
              c0: r.codigo,
              c1: p.tipo,
              c2: p.codigo,
              c3: p.disparador,
              c4: p.estado,
              c5: a.codigo,
              c6: a.descripcion,
              c7: a.responsable,
              c8: a.fechaInicio,
              c9: a.fechaFinPrevista,
              c10: a.fechaFinReal,
            });
          }
        }
      }
    }

    const hojaPlanes: HojaXlsx = {
      hoja: "Planes y acciones",
      columnas: [
        { cabecera: "Riesgo", tipo: "texto", ancho: 12 },
        { cabecera: "Tipo", tipo: "texto", ancho: 8 },
        { cabecera: "Código plan", tipo: "texto", ancho: 14 },
        { cabecera: "Disparador / plan", tipo: "texto", ancho: 36 },
        { cabecera: "Estado plan", tipo: "texto", ancho: 14 },
        { cabecera: "Código acción", tipo: "texto", ancho: 14 },
        { cabecera: "Acción", tipo: "texto", ancho: 40 },
        { cabecera: "Responsable", tipo: "texto", ancho: 22 },
        { cabecera: "Inicio", tipo: "fecha", ancho: 14 },
        { cabecera: "Fin prevista", tipo: "fecha", ancho: 14 },
        { cabecera: "Fin real", tipo: "fecha", ancho: 14 },
      ],
      filas: filasPlanes,
    };

    const slug = proyecto.proyecto.replace(/[^a-zA-Z0-9_-]/g, "_");
    const nombreArchivo = `arbol-riesgos-${slug}-ed${edicion.edicion}.xlsx`;
    return responderXlsx(
      reply,
      filasRiesgos,
      nombreArchivo,
      {
        ...LIBRO_RIESGOS,
        previas: [`${proyecto.proyecto} — ${proyecto.nombreProyecto} (Edición ${edicion.edicion})`],
      },
      hojaPlanes,
    );
  });
}
