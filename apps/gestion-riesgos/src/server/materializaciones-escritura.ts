import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import {
  type DecisionNcContextoResponse,
  type DecisionNcMutadaResponse,
  type EditarMaterializacionBody,
  editarMaterializacionBodySchema,
  type GuardarDecisionNcBody,
  guardarDecisionNcBodySchema,
  type MaterializacionDecisionItem,
  type MaterializacionMutadaResponse,
  type MaterializarRiesgoBody,
  materializarRiesgoBodySchema,
  type NcExistenteOpcion,
} from "../shared/materializaciones.js";
import { SUPLANTACION } from "../shared/me.js";
import type { Database } from "./db.js";
import {
  calcularEstadoRiesgo,
  calcularRequierePlanContingencia,
  estaEnEstadoAceptacion,
  estaEnEstadoRetirada,
} from "./estados-riesgo-logica.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  clasificarDecisionNc,
  normalizarParaNc,
  resolverIdInicialDecision,
  validarDecisionNc,
  validarEdicionMaterializacionVigente,
  validarMaterializacionRiesgo,
  validarQuitarMaterializacion,
} from "./materializaciones-logica.js";
import { evaluarFichaRiesgoCompleta, type FechasAccionResumen } from "./planes-logica.js";
import { esSi, fechaIso } from "./publicabilidad.js";
import {
  cargarContextoAutorizado,
  type EdicionRow,
  ERROR_EDICION_NO_ACTIVA,
  type ProyectoRow,
  parsearFechaLocal,
  primerErrorZod,
  registrarActualizacionEdicionTrx,
  resolverUsuarioRed,
} from "./riesgos-escritura.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const ERROR_SUPLANTACION_MATERIALIZACION =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar materializaciones ni decisiones de no conformidad.";
export const ERROR_SOLO_CALIDAD_DECISION_NC =
  "Solo los perfiles de Calidad y Administrador pueden consultar o registrar la decisión de no conformidad de una materialización.";

const paramsRiesgoSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
});

const paramsMaterializacionSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
  idMat: z.coerce.number().int().positive(),
});

const queryDecisionSchema = z.object({
  idMat: z.coerce.number().int().positive().optional(),
});

type RiesgoRow = Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>;

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? "").trim().toLowerCase();
}

function esRiesgoMaterializado(riesgo: RiesgoRow): boolean {
  return riesgo.fechamaterializado != null || normalizarTexto(riesgo.estado) === "materializado";
}

/** Rejects impersonation / "Ver como" on write routes BEFORE touching DB. */
function obtenerIdentidadEscritura(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_MATERIALIZACION, codigo: SUPLANTACION });
    return null;
  }
  return request.identidad;
}

/** Enforces Calidad/Admin role BEFORE touching DB on read endpoint for NC decision modal. */
function obtenerIdentidadCalidadLectura(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (!esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: ERROR_SOLO_CALIDAD_DECISION_NC });
    return null;
  }
  return request.identidad;
}

/** Enforces non-impersonation AND Calidad/Admin role BEFORE touching DB on NC decision write. */
function obtenerIdentidadCalidadEscritura(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  const identidad = obtenerIdentidadEscritura(request, reply);
  if (!identidad) return null;
  if (!esDeCalidad(identidad)) {
    reply.code(403).send({ error: ERROR_SOLO_CALIDAD_DECISION_NC });
    return null;
  }
  return identidad;
}

type ContextoRiesgoActivo =
  | {
      estado: 200;
      proyecto: ProyectoRow;
      ediciones: EdicionRow[];
      ultimaEdicion: EdicionRow;
      riesgo: RiesgoRow;
    }
  | { estado: 403 | 404 | 409; error: string };

async function cargarRiesgoEnEdicionActiva(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<ContextoRiesgoActivo> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const riesgo = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .selectAll()
    .where("idriesgo", "=", idRiesgo)
    .executeTakeFirst();

  if (!riesgo) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (!ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  return { estado: 200, proyecto, ediciones, ultimaEdicion, riesgo };
}

async function cargarPlanesPmParaEstado(
  db: Kysely<Database>,
  idRiesgo: number,
): Promise<{ acciones: FechasAccionResumen[] }[]> {
  const planesPm = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
    .select("idmitigacion")
    .where("idriesgo", "=", idRiesgo)
    .execute();

  if (planesPm.length === 0) return [];
  const idsPm = planesPm.map((p) => p.idmitigacion);
  const accionesPm = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
    .select(["idmitigacion", "fechainicio", "fechafinprevista", "fechafinreal"])
    .where("idmitigacion", "in", idsPm)
    .execute();

  return planesPm.map((p) => ({
    acciones: accionesPm
      .filter((a) => a.idmitigacion === p.idmitigacion)
      .map((a) => ({
        fechaInicio: fechaIso(a.fechainicio),
        fechaFinPrevista: fechaIso(a.fechafinprevista),
        fechaFinReal: fechaIso(a.fechafinreal),
      })),
  }));
}

async function materializarRiesgoDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: MaterializarRiesgoBody,
): Promise<
  | { estado: 201; datos: MaterializacionMutadaResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const [filasMat, planesPc, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .select(["id", "fecha", "esmaterializacion"])
      .where("idproyecto", "=", idProyecto)
      .where("codigoriesgo", "=", riesgo.codigoriesgo)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
      .select("idcontingencia")
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute(),
    resolverUsuarioRed(db, identidad),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fecha = body.fecha.trim();
  const idPlanContingencia = body.idPlanContingencia ?? null;

  const enEstadoAceptacion = estaEnEstadoAceptacion({
    mitigacion: riesgo.mitigacion,
    estadoActual: riesgo.estado,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
  });
  const enEstadoRetirada = estaEnEstadoRetirada({
    estadoActual: riesgo.estado,
    fechaRetirado: fechaIso(riesgo.fecharetirado),
    fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
    fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
    fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
  });

  const validacion = validarMaterializacionRiesgo({
    enEstadoAceptacion,
    enEstadoRetirada,
    esMaterializado: esRiesgoMaterializado(riesgo),
    filasExistentes: filasMat.map((f) => ({
      id: f.id,
      fecha: fechaIso(f.fecha),
      esMaterializacion: esSi(f.esmaterializacion),
    })),
    fecha,
    hoyIso,
    idPlanContingencia,
    planesContingenciaValidosIds: planesPc.map((p) => p.idcontingencia),
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const fechaDate = parsearFechaLocal(fecha);

  // Atomic transaction (`1e9449c` #383): update tbriesgos + insert tbriesgosmaterializaciones via IDENTITY + update edition.
  const { idMaterializacion, fechaMax } = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fechamaterializado: fechaDate,
        estado: "Materializado",
        fechaestado: fecha,
        requiereplancontingencia: "Sí",
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

    const insertada = await trx
      .insertInto("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .values({
        idproyecto: idProyecto,
        codigoriesgo: riesgo.codigoriesgo,
        idedicion: ultimaEdicion.idedicion,
        fecha: fechaDate,
        esmaterializacion: "Sí",
        idplancontingencia: idPlanContingencia,
        estado: "Materializado",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const fechaMaxPub = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { idMaterializacion: insertada.id, fechaMax: fechaMaxPub };
  });

  return {
    estado: 201,
    datos: {
      idMaterializacion,
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      codigoRiesgo: riesgo.codigoriesgo,
      estado: "Materializado",
      fechaEstado: fecha,
      fechaMaterializado: fecha,
      esMaterializacion: true,
      idPlanContingencia,
      requierePlanContingencia: true,
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function editarMaterializacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  idMat: number,
  body: EditarMaterializacionBody,
): Promise<
  | { estado: 200; datos: MaterializacionMutadaResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const [filasMat, planesPc, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .select(["id", "fecha", "esmaterializacion"])
      .where("idproyecto", "=", idProyecto)
      .where("codigoriesgo", "=", riesgo.codigoriesgo)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
      .select("idcontingencia")
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute(),
    resolverUsuarioRed(db, identidad),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fecha = body.fecha.trim();
  const idPlanContingencia = body.idPlanContingencia ?? null;

  const validacion = validarEdicionMaterializacionVigente({
    filasExistentes: filasMat.map((f) => ({
      id: f.id,
      fecha: fechaIso(f.fecha),
      esMaterializacion: esSi(f.esmaterializacion),
    })),
    idMatObjetivo: idMat,
    fecha,
    hoyIso,
    idPlanContingencia,
    planesContingenciaValidosIds: planesPc.map((p) => p.idcontingencia),
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const fechaDate = parsearFechaLocal(fecha);
  const actualmenteMaterializado = esRiesgoMaterializado(riesgo);

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .set({
        fecha: fechaDate,
        idplancontingencia: idPlanContingencia,
      })
      .where("id", "=", idMat)
      .where("idproyecto", "=", idProyecto)
      .where("codigoriesgo", "=", riesgo.codigoriesgo)
      .execute();

    // Keep tbriesgos.fechamaterializado aligned when the risk is currently materialized.
    if (actualmenteMaterializado) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgos")
        .set({
          fechamaterializado: fechaDate,
          fechaestado: fecha,
        })
        .where("idriesgo", "=", riesgo.idriesgo)
        .execute();
    }

    return registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });
  });

  return {
    estado: 200,
    datos: {
      idMaterializacion: idMat,
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      codigoRiesgo: riesgo.codigoriesgo,
      estado: riesgo.estado?.trim() || "Materializado",
      fechaEstado: actualmenteMaterializado ? fecha : (fechaIso(riesgo.fechaestado) ?? fecha),
      fechaMaterializado: actualmenteMaterializado ? fecha : fechaIso(riesgo.fechamaterializado),
      esMaterializacion: true,
      idPlanContingencia,
      requierePlanContingencia: esSi(riesgo.requiereplancontingencia),
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function quitarMaterializacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<
  | { estado: 200; datos: MaterializacionMutadaResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const [filasMat, planesPm, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .select(["id", "fecha", "esmaterializacion"])
      .where("idproyecto", "=", idProyecto)
      .where("codigoriesgo", "=", riesgo.codigoriesgo)
      .execute(),
    cargarPlanesPmParaEstado(db, riesgo.idriesgo),
    resolverUsuarioRed(db, identidad),
  ]);

  const validacion = validarQuitarMaterializacion({
    esMaterializado: esRiesgoMaterializado(riesgo),
    filasExistentes: filasMat.map((f) => ({
      id: f.id,
      fecha: fechaIso(f.fecha),
      esMaterializacion: esSi(f.esmaterializacion),
    })),
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const hoyDate = parsearFechaLocal(hoyIso);
  const fichaCompleta = evaluarFichaRiesgoCompleta(riesgo).completa;

  const nuevoEstado = calcularEstadoRiesgo({
    mitigacion: riesgo.mitigacion,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
    fechaRetirado: fechaIso(riesgo.fecharetirado),
    fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
    fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
    fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
    fechaMaterializado: null,
    fechaCerrado: fechaIso(riesgo.fechacerrado),
    fichaCompleta,
    planesPm,
  });

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const { idMaterializacion, fechaMax } = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fechamaterializado: null,
        estado: nuevoEstado,
        fechaestado: hoyIso,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

    const insertada = await trx
      .insertInto("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .values({
        idproyecto: idProyecto,
        codigoriesgo: riesgo.codigoriesgo,
        idedicion: ultimaEdicion.idedicion,
        fecha: hoyDate,
        esmaterializacion: "No",
        idplancontingencia: null,
        estado: nuevoEstado,
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const fechaMaxPub = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { idMaterializacion: insertada.id, fechaMax: fechaMaxPub };
  });

  return {
    estado: 200,
    datos: {
      idMaterializacion,
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      codigoRiesgo: riesgo.codigoriesgo,
      estado: nuevoEstado,
      fechaEstado: hoyIso,
      fechaMaterializado: null,
      esMaterializacion: false,
      idPlanContingencia: null,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function cargarContextoDecisionNcDb(
  db: Kysely<Database>,
  idProyecto: number,
  idRiesgo: number,
  idMatSolicitado?: number,
): Promise<{ estado: 200; datos: DecisionNcContextoResponse } | { estado: 404; error: string }> {
  const [proyecto, ediciones, riesgo] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select(["idedicion", "edicion"])
      .where("idproyecto", "=", idProyecto)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
  ]);

  if (!proyecto) {
    return { estado: 404, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }
  if (!riesgo) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (!ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  const [filasMat, planesPc, ncsRaw] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .where("codigoriesgo", "=", riesgo.codigoriesgo)
      .where("id", "is not", null)
      .orderBy("fecha", "asc")
      .orderBy("id", "asc")
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
      .select(["idcontingencia", "codcontingencia"])
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute(),
    // Strictly READ-ONLY query on noconformidades_legacy.tbnoconformidades (borrado = 0).
    db
      .selectFrom("noconformidades_legacy.tbnoconformidades")
      .select([
        "idnoconformidad",
        "codigonoconformidad",
        "expediente",
        "proyecto",
        "descripcion",
        "fechaapertura",
        "estado",
        "cerrada",
        "idproyecto",
        "idexpediente",
      ])
      .where("borrado", "=", 0)
      .orderBy("fechaapertura", "desc")
      .orderBy("idnoconformidad", "desc")
      .limit(200)
      .execute(),
  ]);

  const idsNcVinculados = Array.from(
    new Set(filasMat.map((m) => m.idnc).filter((id): id is number => id != null)),
  );
  const ncsYaCargadasIds = new Set(ncsRaw.map((n) => n.idnoconformidad));
  const idsFaltantes = idsNcVinculados.filter((id) => !ncsYaCargadasIds.has(id));
  const ncsExtra =
    idsFaltantes.length > 0
      ? await db
          .selectFrom("noconformidades_legacy.tbnoconformidades")
          .select([
            "idnoconformidad",
            "codigonoconformidad",
            "expediente",
            "proyecto",
            "descripcion",
            "fechaapertura",
            "estado",
            "cerrada",
            "idproyecto",
            "idexpediente",
          ])
          .where("idnoconformidad", "in", idsFaltantes)
          .execute()
      : [];

  const todasNcs = [...ncsRaw, ...ncsExtra];
  const codigoNcPorId = new Map(todasNcs.map((n) => [n.idnoconformidad, n.codigonoconformidad]));
  const edicionPorId = new Map(ediciones.map((e) => [e.idedicion, e.edicion]));
  const pcPorId = new Map(
    planesPc.map((p) => [p.idcontingencia, p.codcontingencia?.trim() || `PC-${p.idcontingencia}`]),
  );

  const codigoExpProyecto = normalizarTexto(proyecto.proyecto);
  const ncsDisponibles: NcExistenteOpcion[] = ncsRaw
    .map((n) => {
      const delMismoProyecto =
        (n.idproyecto != null && n.idproyecto === proyecto.idproyecto) ||
        (proyecto.idexpediente != null &&
          proyecto.idexpediente > 0 &&
          n.idexpediente === proyecto.idexpediente) ||
        (codigoExpProyecto.length > 0 && normalizarTexto(n.expediente) === codigoExpProyecto);
      return {
        idNoConformidad: n.idnoconformidad,
        codigo: n.codigonoconformidad,
        expediente: n.expediente,
        proyecto: n.proyecto,
        descripcion: n.descripcion,
        fechaApertura: fechaIso(n.fechaapertura),
        estado: n.estado,
        cerrada: esSi(n.cerrada),
        delMismoProyecto,
      };
    })
    .sort((a, b) => {
      if (a.delMismoProyecto !== b.delMismoProyecto) return a.delMismoProyecto ? -1 : 1;
      const fa = a.fechaApertura ?? "0000-00-00";
      const fb = b.fechaApertura ?? "0000-00-00";
      if (fa !== fb) return fb.localeCompare(fa);
      return b.idNoConformidad - a.idNoConformidad;
    });

  // Persisted materialization rows only (`id IS NOT NULL`, excluding synthetic fallback rows per #385).
  const materializaciones: MaterializacionDecisionItem[] = filasMat.map((m) => {
    const fechaDec = fechaIso(m.fechadecison);
    return {
      id: m.id,
      idEdicion: m.idedicion,
      edicion: edicionPorId.get(m.idedicion) ?? null,
      codigoRiesgo: m.codigoriesgo,
      fecha: fechaIso(m.fecha),
      esMaterializacion: esSi(m.esmaterializacion),
      idPlanContingencia: m.idplancontingencia,
      codigoPlanContingencia:
        m.idplancontingencia != null ? (pcPorId.get(m.idplancontingencia) ?? null) : null,
      estado: m.estado,
      idNc: m.idnc,
      codigoNc: m.idnc != null ? (codigoNcPorId.get(m.idnc) ?? null) : null,
      paraNc: normalizarParaNc(m.paranc),
      fechaDecision: fechaDec,
      estadoDecision: clasificarDecisionNc({
        paraNc: m.paranc,
        idNc: m.idnc,
        fechaDecision: fechaDec,
      }),
    };
  });

  const idInicial = resolverIdInicialDecision(materializaciones, idMatSolicitado);

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
      },
      riesgo: {
        idRiesgo: riesgo.idriesgo,
        codigo: riesgo.codigoriesgo,
        descripcion: riesgo.descripcion?.trim() || "",
        estado: riesgo.estado?.trim() || "Sin estado",
      },
      idInicial,
      materializaciones,
      ncsDisponibles,
    },
  };
}

async function guardarDecisionNcDb(
  db: Kysely<Database>,
  idProyecto: number,
  idRiesgo: number,
  idMat: number,
  body: GuardarDecisionNcBody,
): Promise<
  { estado: 200; datos: DecisionNcMutadaResponse } | { estado: 400 | 404; error: string }
> {
  const [ediciones, riesgo] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("idedicion")
      .where("idproyecto", "=", idProyecto)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "idedicion", "codigoriesgo"])
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado en esta gestión." };
  }

  const fila = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
    .select(["id", "idproyecto", "codigoriesgo", "esmaterializacion"])
    .where("id", "=", idMat)
    .where("idproyecto", "=", idProyecto)
    .where("codigoriesgo", "=", riesgo.codigoriesgo)
    .executeTakeFirst();

  let ncRow: { idnoconformidad: number; codigonoconformidad: string } | undefined;
  if (body.accion === "vincular-nc") {
    // Strictly READ-ONLY validation against noconformidades_legacy.tbnoconformidades.
    ncRow = await db
      .selectFrom("noconformidades_legacy.tbnoconformidades")
      .select(["idnoconformidad", "codigonoconformidad"])
      .where("idnoconformidad", "=", body.idNc)
      .where("borrado", "=", 0)
      .executeTakeFirst();
  }

  const validacion = validarDecisionNc({
    filaObjetivo: fila
      ? { id: fila.id, esMaterializacion: esSi(fila.esmaterializacion) }
      : undefined,
    body,
    ncExiste: Boolean(ncRow),
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const hoyDate = parsearFechaLocal(hoyIso);

  let nuevoIdNc: number | null = null;
  let nuevoParaNc: "Sí" | "No" | null = null;
  let nuevaFechaDecision: Date | null = null;
  let nuevaFechaDecisionIso: string | null = null;

  if (body.accion === "no-nc") {
    nuevoIdNc = null;
    nuevoParaNc = "No";
    nuevaFechaDecision = hoyDate;
    nuevaFechaDecisionIso = hoyIso;
  } else if (body.accion === "vincular-nc") {
    nuevoIdNc = body.idNc;
    nuevoParaNc = "Sí";
    nuevaFechaDecision = hoyDate;
    nuevaFechaDecisionIso = hoyIso;
  } else {
    nuevoIdNc = null;
    nuevoParaNc = null;
    nuevaFechaDecision = null;
    nuevaFechaDecisionIso = null;
  }

  // Writes ONLY to gestion_riesgos_legacy.tbriesgosmaterializaciones (literal legacy column `fechadecison`).
  // NEVER writes to tbriesgosnc or noconformidades_legacy.tbnoconformidades.
  await db
    .updateTable("gestion_riesgos_legacy.tbriesgosmaterializaciones")
    .set({
      idnc: nuevoIdNc,
      paranc: nuevoParaNc,
      fechadecison: nuevaFechaDecision,
    })
    .where("id", "=", idMat)
    .where("idproyecto", "=", idProyecto)
    .where("codigoriesgo", "=", riesgo.codigoriesgo)
    .execute();

  return {
    estado: 200,
    datos: {
      idMaterializacion: idMat,
      idRiesgo: riesgo.idriesgo,
      idNc: nuevoIdNc,
      codigoNc: ncRow?.codigonoconformidad ?? null,
      paraNc: nuevoParaNc,
      fechaDecision: nuevaFechaDecisionIso,
      estadoDecision: clasificarDecisionNc({
        paraNc: nuevoParaNc,
        idNc: nuevoIdNc,
        fechaDecision: nuevaFechaDecisionIso,
      }),
    },
  };
}

export function registrarRutasMaterializaciones(app: FastifyInstance, db?: Kysely<Database>): void {
  // Materialize risk (Calidad/Admin or assigned Técnico)
  app.post("/api/gestiones/:id/riesgos/:riesgoId/materializaciones", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = materializarRiesgoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await materializarRiesgoDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  // Un-materialize / re-enable risk (Calidad/Admin or assigned Técnico)
  app.post(
    "/api/gestiones/:id/riesgos/:riesgoId/materializaciones/quitar",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsRiesgoSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto o de riesgo no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const res = await quitarMaterializacionDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  // Edit current (latest 'Sí') materialization (Calidad/Admin or assigned Técnico)
  app.patch(
    "/api/gestiones/:id/riesgos/:riesgoId/materializaciones/:idMat",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsMaterializacionSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto, riesgo o materialización no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const body = editarMaterializacionBodySchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: primerErrorZod(body.error) });
      }
      const res = await editarMaterializacionDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
        params.data.idMat,
        body.data,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  // Unified Calidad NC decision modal context (Calidad/Admin ONLY — 403 for Técnico BEFORE DB!)
  app.get(
    "/api/gestiones/:id/riesgos/:riesgoId/materializaciones/decision",
    async (request, reply) => {
      const identidad = obtenerIdentidadCalidadLectura(request, reply);
      if (!identidad) return;
      const params = paramsRiesgoSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto o de riesgo no es válido." });
      }
      const query = queryDecisionSchema.safeParse(request.query);
      if (!query.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de materialización inicial no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const res = await cargarContextoDecisionNcDb(
        db,
        params.data.id,
        params.data.riesgoId,
        query.data.idMat,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  // Save Calidad NC decision (Calidad/Admin ONLY — 403 for Técnico & "Ver como" BEFORE DB!)
  app.put(
    "/api/gestiones/:id/riesgos/:riesgoId/materializaciones/:idMat/decision",
    async (request, reply) => {
      const identidad = obtenerIdentidadCalidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsMaterializacionSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto, riesgo o materialización no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const body = guardarDecisionNcBodySchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: primerErrorZod(body.error) });
      }
      const res = await guardarDecisionNcDb(
        db,
        params.data.id,
        params.data.riesgoId,
        params.data.idMat,
        body.data,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );
}
