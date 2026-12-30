import type { FastifyInstance } from "fastify";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import type { AccionArbol, HistoricoEstadoRiesgo, PlanArbol } from "../shared/arbol.js";
import {
  type AmbitoAnexoItem,
  type AnexoItem,
  type AnexosRespuesta,
  ambitoAnexoSchema,
  type CambiosRespuesta,
} from "../shared/biblioteca.js";
import type { FichaRiesgoRespuesta } from "../shared/ficha-riesgo.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  esAccionVencida,
  esRiesgoRetirado,
  esSi,
  evaluarPublicabilidadPlan,
  evaluarPublicabilidadRiesgo,
  fechaHoraIso,
  fechaIso,
  tecnicoAutorizadoEnProyecto,
} from "./publicabilidad.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const paramsRiesgoSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
});

const queryAnexosSchema = z.object({
  edicionId: z.coerce.number().int().positive().optional(),
  riesgoId: z.coerce.number().int().positive().optional(),
  ambito: ambitoAnexoSchema.optional().default("todos"),
});

type ProyectoRow = Selectable<Database["gestion_riesgos_legacy.tbproyectos"]>;

type ResultadoAcceso =
  | { estado: 200; proyecto: ProyectoRow }
  | { estado: 403; error: string }
  | { estado: 404; error: string };

async function verificarAccesoProyecto(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<ResultadoAcceso> {
  const proyecto = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectos")
    .selectAll()
    .where("idproyecto", "=", idProyecto)
    .executeTakeFirst();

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

  return { estado: 200, proyecto };
}

function clasificarAmbito(anexo: {
  idaccionmitigacion: number | null;
  idaccioncontingencia: number | null;
  idriesgo: number | null;
  idedicion: number | null;
}): AmbitoAnexoItem {
  if (anexo.idaccionmitigacion != null || anexo.idaccioncontingencia != null) return "accion";
  if (anexo.idriesgo != null) return "riesgo";
  if (anexo.idedicion != null) return "edicion";
  return "proyecto";
}

function mapearAnexo(
  a: Selectable<Database["gestion_riesgos_legacy.tbanexos"]>,
  edicionPorId: ReadonlyMap<number, number>,
  codigoRiesgoPorId: ReadonlyMap<number, string>,
): AnexoItem {
  return {
    idAnexo: a.idanexo,
    idProyecto: a.idproyecto,
    idEdicion: a.idedicion,
    edicion: a.idedicion != null ? (edicionPorId.get(a.idedicion) ?? null) : null,
    idRiesgo: a.idriesgo,
    codigoRiesgo: a.idriesgo != null ? (codigoRiesgoPorId.get(a.idriesgo) ?? null) : null,
    idAccionMitigacion: a.idaccionmitigacion,
    idAccionContingencia: a.idaccioncontingencia,
    ambito: clasificarAmbito(a),
    fechaAnexo: fechaIso(a.fechaanexo),
    titulo: a.titulo?.trim() || a.nombrearchivo?.trim() || `Anexo #${a.idanexo}`,
    nombreArchivo: a.nombrearchivo,
    evidenciaUte: esSi(a.evidenciaute),
    evidenciaSuministrador: esSi(a.evidenciasuministrador),
  };
}

async function cargarFichaRiesgo(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<
  | { estado: 200; datos: FichaRiesgoRespuesta }
  | { estado: 403; error: string }
  | { estado: 404; error: string }
> {
  const acceso = await verificarAccesoProyecto(db, identidad, idProyecto);
  if (acceso.estado !== 200) return acceso;
  const { proyecto } = acceso;

  const [ediciones, riesgo] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .orderBy("edicion", "desc")
      .orderBy("idedicion", "desc")
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
  ]);

  if (!riesgo) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }

  const edicionRiesgo = ediciones.find((e) => e.idedicion === riesgo.idedicion);
  if (!edicionRiesgo) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  const edicionPorId = new Map(ediciones.map((e) => [e.idedicion, e.edicion]));
  const idsEdicionesHastaActual = ediciones
    .filter((e) => e.edicion <= edicionRiesgo.edicion)
    .map((e) => e.idedicion);

  const [historicoRows, planesPm, planesPc, materializacionesRows, ncsRows, anexosRiesgoDirectos] =
    await Promise.all([
      idsEdicionesHastaActual.length > 0
        ? db
            .selectFrom("gestion_riesgos_legacy.tbriesgos")
            .select(["idedicion", "fechaestado", "fechadetectado", "estado", "valoracion"])
            .where("idedicion", "in", idsEdicionesHastaActual)
            .where("codigoriesgo", "=", riesgo.codigoriesgo)
            .execute()
        : Promise.resolve([]),
      db
        .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
        .selectAll()
        .where("idriesgo", "=", idRiesgo)
        .orderBy("codmitigacion", "asc")
        .orderBy("idmitigacion", "asc")
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
        .selectAll()
        .where("idriesgo", "=", idRiesgo)
        .orderBy("codcontingencia", "asc")
        .orderBy("idcontingencia", "asc")
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
        .selectAll()
        .where("idproyecto", "=", idProyecto)
        .where("codigoriesgo", "=", riesgo.codigoriesgo)
        .orderBy("fecha", "desc")
        .orderBy("id", "desc")
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbriesgosnc")
        .selectAll()
        .where("idriesgo", "=", idRiesgo)
        .orderBy("fecharegistro", "desc")
        .orderBy("id", "desc")
        .execute(),
      db
        .selectFrom("gestion_riesgos_legacy.tbanexos")
        .selectAll()
        .where("idriesgo", "=", idRiesgo)
        .orderBy("fechaanexo", "desc")
        .orderBy("idanexo", "desc")
        .execute(),
    ]);

  const idsPm = planesPm.map((p) => p.idmitigacion);
  const idsPc = planesPc.map((p) => p.idcontingencia);

  const [accionesPm, accionesPc] = await Promise.all([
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
  ]);

  const idsAccPm = accionesPm.map((a) => a.idaccionmitigacion);
  const idsAccPc = accionesPc.map((a) => a.idaccioncontingencia);

  const anexosAcciones =
    idsAccPm.length > 0 || idsAccPc.length > 0
      ? await db
          .selectFrom("gestion_riesgos_legacy.tbanexos")
          .selectAll()
          .where((eb) => {
            const conds = [];
            if (idsAccPm.length > 0) conds.push(eb("idaccionmitigacion", "in", idsAccPm));
            if (idsAccPc.length > 0) conds.push(eb("idaccioncontingencia", "in", idsAccPc));
            return eb.or(conds);
          })
          .orderBy("fechaanexo", "desc")
          .orderBy("idanexo", "desc")
          .execute()
      : [];

  const anexosUnicos = new Map<number, Selectable<Database["gestion_riesgos_legacy.tbanexos"]>>();
  for (const a of anexosRiesgoDirectos) anexosUnicos.set(a.idanexo, a);
  for (const a of anexosAcciones) anexosUnicos.set(a.idanexo, a);

  const anexosPorAccPm = new Map<number, number>();
  const anexosPorAccPc = new Map<number, number>();
  for (const a of anexosUnicos.values()) {
    if (a.idaccionmitigacion != null) {
      anexosPorAccPm.set(a.idaccionmitigacion, (anexosPorAccPm.get(a.idaccionmitigacion) ?? 0) + 1);
    }
    if (a.idaccioncontingencia != null) {
      anexosPorAccPc.set(
        a.idaccioncontingencia,
        (anexosPorAccPc.get(a.idaccioncontingencia) ?? 0) + 1,
      );
    }
  }

  const publicada = edicionRiesgo.fechapublicacion != null;
  const retirado = esRiesgoRetirado(riesgo);
  const retiradoSinVisar =
    retirado &&
    riesgo.fechaaprobacionretiroporcalidad == null &&
    riesgo.fecharechazoretiroporcalidad == null;
  const pubRiesgo = evaluarPublicabilidadRiesgo({
    publicada,
    retirado,
    hayErrorEnRiesgo: esSi(riesgo.hayerrorenriesgo),
    impactoGlobal: riesgo.impactoglobal,
    valoracion: riesgo.valoracion,
  });

  const hoyIso = new Date().toISOString().slice(0, 10);

  const mapearAccionPm = (a: (typeof accionesPm)[number]): AccionArbol => {
    const fechaFinPrevista = fechaIso(a.fechafinprevista);
    const fechaFinReal = fechaIso(a.fechafinreal);
    return {
      id: `PMA|${a.idaccionmitigacion}`,
      idAccion: a.idaccionmitigacion,
      tipoPlan: "PM",
      codigo: a.codaccion?.trim() || `AM-${a.idaccionmitigacion}`,
      descripcion: a.accion?.trim() || "",
      responsable: a.responsableaccion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista,
      fechaFinReal,
      esUltimaAccion: esSi(a.esultimaaccion),
      estado: a.estado,
      vencida: esAccionVencida({ fechaFinPrevista, fechaFinReal }, hoyIso),
      incompleto: false,
      anexos: anexosPorAccPm.get(a.idaccionmitigacion) ?? 0,
    };
  };

  const mapearAccionPc = (a: (typeof accionesPc)[number]): AccionArbol => {
    const fechaFinPrevista = fechaIso(a.fechafinprevista);
    const fechaFinReal = fechaIso(a.fechafinreal);
    return {
      id: `PCA|${a.idaccioncontingencia}`,
      idAccion: a.idaccioncontingencia,
      tipoPlan: "PC",
      codigo: a.codaccion?.trim() || `AC-${a.idaccioncontingencia}`,
      descripcion: a.accion?.trim() || "",
      responsable: a.responsableaccion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista,
      fechaFinReal,
      esUltimaAccion: esSi(a.esultimaaccion),
      estado: a.estado,
      vencida: esAccionVencida({ fechaFinPrevista, fechaFinReal }, hoyIso),
      incompleto: false,
      anexos: anexosPorAccPc.get(a.idaccioncontingencia) ?? 0,
    };
  };

  const planes: PlanArbol[] = [
    ...planesPm.map((p) => {
      const acciones = accionesPm
        .filter((a) => a.idmitigacion === p.idmitigacion)
        .map(mapearAccionPm);
      const pub = evaluarPublicabilidadPlan({
        publicada,
        tipo: "PM",
        estadoRiesgo: riesgo.estado,
        riesgoRetirado: retirado,
        totalAcciones: acciones.length,
      });
      return {
        id: `PM|${p.idmitigacion}`,
        idPlan: p.idmitigacion,
        tipo: "PM" as const,
        codigo: p.codmitigacion?.trim() || `PM-${p.idmitigacion}`,
        disparador: p.disparadordelplan?.trim() || "",
        estado: p.estado,
        fechaActivacion: fechaIso(p.fechadeactivacion),
        fechaDesactivacion: fechaIso(p.fechadesactivacion),
        incompleto: pub.incompleto,
        motivoIncompleto: pub.motivo,
        anexos: acciones.reduce((acc, a) => acc + a.anexos, 0),
        acciones,
      };
    }),
    ...planesPc.map((p) => {
      const acciones = accionesPc
        .filter((a) => a.idcontingencia === p.idcontingencia)
        .map(mapearAccionPc);
      const pub = evaluarPublicabilidadPlan({
        publicada,
        tipo: "PC",
        estadoRiesgo: riesgo.estado,
        riesgoRetirado: retirado,
        totalAcciones: acciones.length,
      });
      return {
        id: `PC|${p.idcontingencia}`,
        idPlan: p.idcontingencia,
        tipo: "PC" as const,
        codigo: p.codcontingencia?.trim() || `PC-${p.idcontingencia}`,
        disparador: p.disparadordelplan?.trim() || "",
        estado: p.estado,
        fechaActivacion: fechaIso(p.fechadeactivacion),
        fechaDesactivacion: fechaIso(p.fechadesactivacion),
        incompleto: pub.incompleto,
        motivoIncompleto: pub.motivo,
        anexos: acciones.reduce((acc, a) => acc + a.anexos, 0),
        acciones,
      };
    }),
  ];

  const historico: HistoricoEstadoRiesgo[] = historicoRows
    .map((h) => ({
      edicion: edicionPorId.get(h.idedicion) ?? 0,
      fecha: fechaIso(h.fechaestado) ?? fechaIso(h.fechadetectado),
      estado: h.estado?.trim() || "Sin estado",
      valoracion: h.valoracion,
    }))
    .sort((a, b) => a.edicion - b.edicion);

  const codigoRiesgoPorId = new Map<number, string>([[riesgo.idriesgo, riesgo.codigoriesgo]]);
  const anexos = [...anexosUnicos.values()].map((a) =>
    mapearAnexo(a, edicionPorId, codigoRiesgoPorId),
  );

  const valoracionNorm = (riesgo.valoracion ?? "").trim().toLowerCase();

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
        codigoDocumento: proyecto.codigodocumento,
        cerrado: proyecto.fechacierre != null,
      },
      edicion: {
        idEdicion: edicionRiesgo.idedicion,
        edicion: edicionRiesgo.edicion,
        publicada,
        fechaEdicion: fechaIso(edicionRiesgo.fechaedicion),
        fechaPublicacion: fechaIso(edicionRiesgo.fechapublicacion),
      },
      riesgo: {
        idRiesgo: riesgo.idriesgo,
        idEdicion: riesgo.idedicion,
        codigo: riesgo.codigoriesgo,
        codigoUnico: riesgo.codigounico,
        priorizacion: riesgo.priorizacion,
        origen: riesgo.origen,
        codigoBiblioteca: riesgo.codriesgobiblioteca,
        requiereRiesgoBiblioteca: esSi(riesgo.requiereriesgodebiblioteca),
        descripcion: riesgo.descripcion?.trim() || "",
        causaRaiz: riesgo.causaraiz,
        plazo: riesgo.plazo,
        calidad: riesgo.calidad,
        coste: riesgo.coste,
        impactoGlobal: riesgo.impactoglobal,
        vulnerabilidad: riesgo.vulnerabilidad,
        valoracion: riesgo.valoracion,
        mitigacion: riesgo.mitigacion,
        contingencia: riesgo.contingencia,
        requierePlanContingencia: esSi(riesgo.requiereplancontingencia),
        estado: riesgo.estado?.trim() || "Sin estado",
        fechaEstado: fechaIso(riesgo.fechaestado),
        fechaDetectado: fechaIso(riesgo.fechadetectado),
        detectadoPor: riesgo.detectadopor,
        entidadDetecta: riesgo.entidaddetecta,
        fechaMaterializado: fechaIso(riesgo.fechamaterializado),
        fechaRetirado: fechaIso(riesgo.fecharetirado),
        fechaCerrado: fechaIso(riesgo.fechacerrado),
        fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
        justificacionAceptacion: riesgo.justificacionaceptacionriesgo,
        fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
        fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
        fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
        justificacionRetiro: riesgo.justificacionretiroriesgo,
        fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
        fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
        fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
        esPrincipal: riesgo.idriesgoprincipal != null,
        idRiesgoPrincipal: riesgo.idriesgoprincipal,
        riesgoPendienteRetipificacion: esSi(riesgo.riesgopendienteretipificacion),
        fechaRiesgoParaRetipificar: fechaIso(riesgo.fechariesgopararetipificar),
        fechaRiesgoRetipificado: fechaIso(riesgo.fechariesgoretipificado),
        esAlto: valoracionNorm === "alto" || valoracionNorm === "muy alto",
        retirado,
        retiradoSinVisar,
        incompleto: pubRiesgo.incompleto,
        motivoIncompleto: pubRiesgo.motivo,
      },
      planes,
      materializaciones: materializacionesRows.map((m) => ({
        id: m.id,
        idEdicion: m.idedicion,
        edicion: edicionPorId.get(m.idedicion) ?? null,
        codigoRiesgo: m.codigoriesgo,
        fecha: fechaIso(m.fecha),
        esMaterializacion: esSi(m.esmaterializacion),
        idNc: m.idnc,
        paraNc: esSi(m.paranc),
        paraNcTexto: m.paranc,
        fechaDecision: fechaIso(m.fechadecison),
        estado: m.estado,
        idPlanContingencia: m.idplancontingencia,
      })),
      ncsVinculadas: ncsRows.map((n) => ({
        id: n.id,
        idRiesgo: n.idriesgo,
        idNc: n.idnc,
        fechaRegistro: fechaIso(n.fecharegistro),
        paraNc: esSi(n.paranc),
        fechaDecision: fechaIso(n.fechadecison),
      })),
      anexos,
      historico,
    },
  };
}

async function cargarAnexosGestion(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  filtros: { edicionId?: number; riesgoId?: number; ambito: z.infer<typeof ambitoAnexoSchema> },
  almacenDisponible: boolean,
): Promise<
  | { estado: 200; datos: AnexosRespuesta }
  | { estado: 403; error: string }
  | { estado: 404; error: string }
> {
  const acceso = await verificarAccesoProyecto(db, identidad, idProyecto);
  if (acceso.estado !== 200) return acceso;
  const { proyecto } = acceso;

  const ediciones = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
    .select(["idedicion", "edicion", "fechapublicacion"])
    .where("idproyecto", "=", idProyecto)
    .orderBy("edicion", "desc")
    .orderBy("idedicion", "desc")
    .execute();

  const edicionPorId = new Map(ediciones.map((e) => [e.idedicion, e.edicion]));
  const idsEdiciones = ediciones.map((e) => e.idedicion);
  const ultimaEdicion = ediciones[0] ?? null;

  const riesgos =
    idsEdiciones.length > 0
      ? await db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select(["idriesgo", "codigoriesgo", "descripcion", "idedicion"])
          .where("idedicion", "in", idsEdiciones)
          .orderBy("codigoriesgo", "asc")
          .execute()
      : [];

  const codigoRiesgoPorId = new Map(riesgos.map((r) => [r.idriesgo, r.codigoriesgo]));
  const idsRiesgos = riesgos.map((r) => r.idriesgo);

  let consulta = db
    .selectFrom("gestion_riesgos_legacy.tbanexos")
    .selectAll()
    .where((eb) => {
      const conds = [eb("idproyecto", "=", idProyecto)];
      if (idsEdiciones.length > 0) conds.push(eb("idedicion", "in", idsEdiciones));
      if (idsRiesgos.length > 0) conds.push(eb("idriesgo", "in", idsRiesgos));
      return eb.or(conds);
    });

  if (filtros.edicionId != null) {
    consulta = consulta.where("idedicion", "=", filtros.edicionId);
  }
  if (filtros.riesgoId != null) {
    consulta = consulta.where("idriesgo", "=", filtros.riesgoId);
  }

  const riesgosEdicionActivaRows = ultimaEdicion
    ? riesgos.filter((r) => r.idedicion === ultimaEdicion.idedicion)
    : [];
  const idsRiesgosActivos = riesgosEdicionActivaRows.map((r) => r.idriesgo);

  const [filas, accionesPmRows, accionesPcRows] = await Promise.all([
    consulta.orderBy("fechaanexo", "desc").orderBy("idanexo", "desc").execute(),
    idsRiesgosActivos.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle as d")
          .innerJoin(
            "gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p",
            "p.idmitigacion",
            "d.idmitigacion",
          )
          .select(["p.idriesgo", "d.idaccionmitigacion as idAccion", "d.codaccion", "d.accion"])
          .where("p.idriesgo", "in", idsRiesgosActivos)
          .orderBy("d.codaccion", "asc")
          .execute()
      : Promise.resolve([]),
    idsRiesgosActivos.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle as d")
          .innerJoin(
            "gestion_riesgos_legacy.tbriesgosplancontingenciappal as p",
            "p.idcontingencia",
            "d.idcontingencia",
          )
          .select(["p.idriesgo", "d.idaccioncontingencia as idAccion", "d.codaccion", "d.accion"])
          .where("p.idriesgo", "in", idsRiesgosActivos)
          .orderBy("d.codaccion", "asc")
          .execute()
      : Promise.resolve([]),
  ]);

  const accionesPorRiesgo = new Map<
    number,
    { tipo: "PM" | "PC"; idAccion: number; codigo: string; descripcion: string }[]
  >();
  for (const a of accionesPmRows) {
    const lista = accionesPorRiesgo.get(a.idriesgo) ?? [];
    lista.push({
      tipo: "PM",
      idAccion: a.idAccion,
      codigo: a.codaccion?.trim() || `AM-${a.idAccion}`,
      descripcion: a.accion?.trim() || "",
    });
    accionesPorRiesgo.set(a.idriesgo, lista);
  }
  for (const a of accionesPcRows) {
    const lista = accionesPorRiesgo.get(a.idriesgo) ?? [];
    lista.push({
      tipo: "PC",
      idAccion: a.idAccion,
      codigo: a.codaccion?.trim() || `AC-${a.idAccion}`,
      descripcion: a.accion?.trim() || "",
    });
    accionesPorRiesgo.set(a.idriesgo, lista);
  }

  const mapeados = filas.map((a) => mapearAnexo(a, edicionPorId, codigoRiesgoPorId));
  const filtrados =
    filtros.ambito === "todos" ? mapeados : mapeados.filter((a) => a.ambito === filtros.ambito);

  const proyectoCerrado = proyecto.fechacierre != null;
  const esActiva =
    ultimaEdicion != null && ultimaEdicion.fechapublicacion == null && !proyectoCerrado;

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
      },
      total: filtrados.length,
      anexos: filtrados,
      edicionActiva: ultimaEdicion
        ? {
            idEdicion: ultimaEdicion.idedicion,
            edicion: ultimaEdicion.edicion,
            publicada: ultimaEdicion.fechapublicacion != null,
          }
        : null,
      proyectoCerrado,
      puedeEditar: esActiva && !identidad.suplantacion,
      almacenDisponible,
      riesgosEdicionActiva: riesgosEdicionActivaRows.map((r) => ({
        idRiesgo: r.idriesgo,
        codigo: r.codigoriesgo,
        descripcion: r.descripcion?.trim() || "",
        acciones: accionesPorRiesgo.get(r.idriesgo) ?? [],
      })),
    },
  };
}

async function cargarCambiosGestion(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<
  | { estado: 200; datos: CambiosRespuesta }
  | { estado: 403; error: string }
  | { estado: 404; error: string }
> {
  const acceso = await verificarAccesoProyecto(db, identidad, idProyecto);
  if (acceso.estado !== 200) return acceso;
  const { proyecto } = acceso;

  const filas = await db
    .selectFrom("gestion_riesgos_legacy.tbcambios")
    .selectAll()
    .where("idproyecto", "=", idProyecto)
    .orderBy("edicionfinal", "desc")
    .orderBy("fecharegistro", "desc")
    .orderBy("idcambio", "desc")
    .execute();

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
      },
      total: filas.length,
      cambios: filas.map((c) => ({
        idCambio: c.idcambio,
        idProyecto: c.idproyecto,
        edicionInicial: c.edicioninicial,
        edicionFinal: c.edicionfinal,
        riesgo: c.riesgo,
        nombreCampo: c.nombrecampo,
        descripcion: c.descripcion,
        fechaRegistro: fechaHoraIso(c.fecharegistro),
      })),
    },
  };
}

export function registrarRutasFichaRiesgo(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacenDisponible = false,
): void {
  app.get("/api/gestiones/:id/riesgos/:riesgoId", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    const res = await cargarFichaRiesgo(
      db,
      request.identidad,
      params.data.id,
      params.data.riesgoId,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.get("/api/gestiones/:id/anexos", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsProyectoSchema.safeParse(request.params);
    const query = queryAnexosSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply.code(400).send({ error: "Los filtros de consulta de anexos no son válidos." });
    }
    const res = await cargarAnexosGestion(
      db,
      request.identidad,
      params.data.id,
      query.data,
      almacenDisponible,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.get("/api/gestiones/:id/cambios", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const res = await cargarCambiosGestion(db, request.identidad, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
