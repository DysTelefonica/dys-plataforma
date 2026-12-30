import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import {
  type CancelarAceptacionBody,
  cancelarAceptacionBodySchema,
  type EstadoRiesgoMutadoResponse,
  type ProponerAceptacionBody,
  type ProponerRetiradaBody,
  proponerAceptacionBodySchema,
  proponerRetiradaBodySchema,
  type VisarEstadoBody,
  visarEstadoBodySchema,
} from "../shared/estados-riesgo.js";
import { SUPLANTACION } from "../shared/me.js";
import type { Database } from "./db.js";
import {
  calcularEstadoRiesgo,
  calcularRequierePlanContingencia,
  diferenciaDiasCalendario,
  estaEnEstadoAceptacion,
  estaEnEstadoRetirada,
  validarCancelacionAceptacion,
  validarCancelacionRetirada,
  validarPropuestaAceptacion,
  validarPropuestaRetirada,
  validarVisadoAceptacion,
  validarVisadoRetirada,
} from "./estados-riesgo-logica.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  calcularEstadoPlan,
  calcularFechasPlan,
  evaluarFichaRiesgoCompleta,
  type FechasAccionResumen,
} from "./planes-logica.js";
import { fechaIso } from "./publicabilidad.js";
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
export const ERROR_SUPLANTACION_ESTADO =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar estados de aceptación ni retirada.";
export const ERROR_SOLO_CALIDAD_VISADO =
  "Solo los perfiles de Calidad y Administrador pueden visar (aprobar, rechazar o deshacer) la aceptación o retirada de un riesgo.";

const paramsRiesgoSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
});

type RiesgoRow = Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>;

/** Rejects impersonation / "Ver como" on write routes BEFORE touching DB. */
function obtenerIdentidadEscritura(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_ESTADO, codigo: SUPLANTACION });
    return null;
  }
  return request.identidad;
}

/** Rejects impersonation AND non-Calidad users BEFORE touching DB (CAP-8 Calidad visado). */
function obtenerIdentidadCalidadEscritura(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  const identidad = obtenerIdentidadEscritura(request, reply);
  if (!identidad) return null;
  if (!esDeCalidad(identidad)) {
    reply.code(403).send({ error: ERROR_SOLO_CALIDAD_VISADO });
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

  return {
    estado: 200,
    proyecto,
    ediciones,
    ultimaEdicion,
    riesgo,
  };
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

function estadoActualDeFila(
  riesgo: RiesgoRow,
  planesPm: readonly { acciones: readonly FechasAccionResumen[] }[] = [],
) {
  const fichaCompleta = evaluarFichaRiesgoCompleta(riesgo).completa;
  return calcularEstadoRiesgo({
    mitigacion: riesgo.mitigacion,
    estadoActual: riesgo.estado,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
    fechaRetirado: fechaIso(riesgo.fecharetirado),
    fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
    fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
    fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
    fechaMaterializado: fechaIso(riesgo.fechamaterializado),
    fechaCerrado: fechaIso(riesgo.fechacerrado),
    fichaCompleta,
    planesPm,
  });
}

async function proponerAceptacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: ProponerAceptacionBody,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fecha = body.fecha?.trim() || hoyIso;
  const fichaCompleta = evaluarFichaRiesgoCompleta(riesgo).completa;
  const estadoCalculado = estadoActualDeFila(riesgo);

  const validacion = validarPropuestaAceptacion({
    estadoCalculado,
    fichaCompleta,
    justificacion: body.justificacion,
    justificacionAnterior: riesgo.justificacionaceptacionriesgo,
    fecha,
    hoyIso,
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const fechaDate = parsearFechaLocal(fecha);
  const nuevoEstado = "AceptadoSinVisar";
  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        mitigacion: "Aceptar",
        justificacionaceptacionriesgo: body.justificacion.trim(),
        fechajustificacionaceptacionriesgo: fechaDate,
        fechamitigacionaceptar: fechaDate,
        fechaaprobacionaceptacionporcalidad: null,
        fecharechazoaceptacionporcalidad: null,
        diassinrespuestacalidadaceptacion: null,
        estado: nuevoEstado,
        fechaestado: fecha,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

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
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: fecha,
      mitigacion: "Aceptar",
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function cancelarAceptacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: CancelarAceptacionBody,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const enAceptacion = estaEnEstadoAceptacion({
    mitigacion: riesgo.mitigacion,
    estadoActual: riesgo.estado,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
  });

  const validacion = validarCancelacionAceptacion({
    enEstadoAceptacion: enAceptacion,
    nuevaMitigacion: body.nuevaMitigacion,
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const [planesPm, usuarioRed] = await Promise.all([
    cargarPlanesPmParaEstado(db, riesgo.idriesgo),
    resolverUsuarioRed(db, identidad),
  ]);

  const nuevaMitigacion = body.nuevaMitigacion.trim();
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fichaCompleta = evaluarFichaRiesgoCompleta({
    ...riesgo,
    mitigacion: nuevaMitigacion,
  }).completa;

  const nuevoEstado = calcularEstadoRiesgo({
    mitigacion: nuevaMitigacion,
    fechaMitigacionAceptar: null,
    fechaJustificacionAceptacion: null,
    fechaAprobacionAceptacion: null,
    fechaRechazoAceptacion: null,
    fechaRetirado: fechaIso(riesgo.fecharetirado),
    fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
    fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
    fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
    fechaMaterializado: fechaIso(riesgo.fechamaterializado),
    fechaCerrado: fechaIso(riesgo.fechacerrado),
    fichaCompleta,
    planesPm,
  });

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        mitigacion: nuevaMitigacion,
        fechamitigacionaceptar: null,
        justificacionaceptacionriesgo: null,
        fechajustificacionaceptacionriesgo: null,
        fechaaprobacionaceptacionporcalidad: null,
        fecharechazoaceptacionporcalidad: null,
        diassinrespuestacalidadaceptacion: null,
        estado: nuevoEstado,
        fechaestado: hoyIso,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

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
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: hoyIso,
      mitigacion: nuevaMitigacion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function visarAceptacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: VisarEstadoBody,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fecha = body.fecha?.trim() || hoyIso;
  const estadoCalculado = estadoActualDeFila(riesgo);

  const validacion = validarVisadoAceptacion({
    estadoCalculado,
    accion: body.accion,
    fecha,
    hoyIso,
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const fechaDate = parsearFechaLocal(fecha);
  const fechaJustificacion =
    fechaIso(riesgo.fechajustificacionaceptacionriesgo) ??
    fechaIso(riesgo.fechamitigacionaceptar) ??
    hoyIso;

  let nuevoEstado: string;
  let fechaEstadoFinal = fecha;
  let fechaAprob: Date | null = null;
  let fechaRechazo: Date | null = null;
  let diasSinRespuesta: string | null = null;

  if (body.accion === "aprobar") {
    nuevoEstado = "Aceptado";
    fechaAprob = fechaDate;
  } else if (body.accion === "rechazar") {
    nuevoEstado = "AceptadoRechazado";
    fechaRechazo = fechaDate;
    diasSinRespuesta = String(Math.max(0, diferenciaDiasCalendario(fechaJustificacion, hoyIso)));
  } else {
    nuevoEstado = "AceptadoSinVisar";
    fechaEstadoFinal = hoyIso;
  }

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fechaaprobacionaceptacionporcalidad: fechaAprob,
        fecharechazoaceptacionporcalidad: fechaRechazo,
        diassinrespuestacalidadaceptacion: diasSinRespuesta,
        estado: nuevoEstado,
        fechaestado: fechaEstadoFinal,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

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
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: fechaEstadoFinal,
      mitigacion: riesgo.mitigacion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function proponerRetiradaDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: ProponerRetiradaBody,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const enAceptacion = estaEnEstadoAceptacion({
    mitigacion: riesgo.mitigacion,
    estadoActual: riesgo.estado,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
  });
  const estadoCalculado = estadoActualDeFila(riesgo);

  const validacion = validarPropuestaRetirada({
    enEstadoAceptacion: enAceptacion,
    estadoCalculado,
    fechaRetirado: body.fechaRetirado,
    fechaEdicion: fechaIso(ultimaEdicion.fechaedicion),
    justificacion: body.justificacion,
    hoyIso,
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const fecha = body.fechaRetirado.trim();
  const fechaDate = parsearFechaLocal(fecha);
  const nuevoEstado = "RetiradoSinVisar";
  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });
  const estabaMaterializado =
    riesgo.fechamaterializado != null ||
    (riesgo.estado ?? "").trim().toLowerCase() === "materializado";

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        ...(estabaMaterializado ? { fechamaterializado: null } : {}),
        fecharetirado: fechaDate,
        justificacionretiroriesgo: body.justificacion.trim(),
        fechajustificacionretiroriesgo: fechaDate,
        fechaaprobacionretiroporcalidad: null,
        fecharechazoretiroporcalidad: null,
        diassinrespuestacalidadretiro: null,
        estado: nuevoEstado,
        fechaestado: fecha,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

    // Per Form_FormRiesgoRetirado.cls:171-180, proposing retirement on a Materializado risk
    // atomically un-materializes it with an `esmaterializacion = 'No'` history row.
    if (estabaMaterializado) {
      await trx
        .insertInto("gestion_riesgos_legacy.tbriesgosmaterializaciones")
        .values({
          idproyecto: idProyecto,
          codigoriesgo: riesgo.codigoriesgo,
          idedicion: ultimaEdicion.idedicion,
          fecha: fechaDate,
          esmaterializacion: "No",
          idplancontingencia: null,
          estado: nuevoEstado,
        })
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
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: fecha,
      mitigacion: riesgo.mitigacion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function cancelarRetiradaDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const enRetirada = estaEnEstadoRetirada({
    estadoActual: riesgo.estado,
    fechaRetirado: fechaIso(riesgo.fecharetirado),
    fechaJustificacionRetiro: fechaIso(riesgo.fechajustificacionretiroriesgo),
    fechaAprobacionRetiro: fechaIso(riesgo.fechaaprobacionretiroporcalidad),
    fechaRechazoRetiro: fechaIso(riesgo.fecharechazoretiroporcalidad),
  });

  const validacion = validarCancelacionRetirada({ enEstadoRetirada: enRetirada });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const [planesPm, usuarioRed] = await Promise.all([
    cargarPlanesPmParaEstado(db, riesgo.idriesgo),
    resolverUsuarioRed(db, identidad),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fichaCompleta = evaluarFichaRiesgoCompleta(riesgo).completa;

  const nuevoEstado = calcularEstadoRiesgo({
    mitigacion: riesgo.mitigacion,
    fechaMitigacionAceptar: fechaIso(riesgo.fechamitigacionaceptar),
    fechaJustificacionAceptacion: fechaIso(riesgo.fechajustificacionaceptacionriesgo),
    fechaAprobacionAceptacion: fechaIso(riesgo.fechaaprobacionaceptacionporcalidad),
    fechaRechazoAceptacion: fechaIso(riesgo.fecharechazoaceptacionporcalidad),
    fechaRetirado: null,
    fechaJustificacionRetiro: null,
    fechaAprobacionRetiro: null,
    fechaRechazoRetiro: null,
    fechaMaterializado: fechaIso(riesgo.fechamaterializado),
    fechaCerrado: fechaIso(riesgo.fechacerrado),
    fichaCompleta,
    planesPm,
  });

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fecharetirado: null,
        justificacionretiroriesgo: null,
        fechajustificacionretiroriesgo: null,
        fechaaprobacionretiroporcalidad: null,
        fecharechazoretiroporcalidad: null,
        diassinrespuestacalidadretiro: null,
        estado: nuevoEstado,
        fechaestado: hoyIso,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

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
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: hoyIso,
      mitigacion: riesgo.mitigacion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

/**
 * Closes all open PM and PC actions of a retired risk inside the active transaction
 * (`Riesgo.cls:6235, 6795-6857`): populates missing `fechainicio`/`fechafinprevista`,
 * sets `fechafinreal = fechaDate`, marks action `"Finalizada"`, and updates parent plans.
 */
async function cerrarAccionesAbiertasPorRetiradaTrx(
  trx: Kysely<Database>,
  idRiesgo: number,
  fechaDate: Date,
): Promise<number> {
  let cerradas = 0;

  const planesPm = await trx
    .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
    .select("idmitigacion")
    .where("idriesgo", "=", idRiesgo)
    .execute();

  for (const plan of planesPm) {
    const acciones = await trx
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
      .select(["idaccionmitigacion", "fechainicio", "fechafinprevista", "fechafinreal"])
      .where("idmitigacion", "=", plan.idmitigacion)
      .execute();

    let huboCambiosPlan = false;
    const resumen: FechasAccionResumen[] = [];

    for (const acc of acciones) {
      if (acc.fechafinreal == null) {
        const inicioFinal = acc.fechainicio ?? fechaDate;
        const previstaFinal = acc.fechafinprevista ?? fechaDate;
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .set({
            fechainicio: inicioFinal,
            fechafinprevista: previstaFinal,
            fechafinreal: fechaDate,
            estado: "Finalizada",
          })
          .where("idaccionmitigacion", "=", acc.idaccionmitigacion)
          .execute();
        cerradas += 1;
        huboCambiosPlan = true;
        resumen.push({
          fechaInicio: fechaIso(inicioFinal),
          fechaFinPrevista: fechaIso(previstaFinal),
          fechaFinReal: fechaIso(fechaDate),
        });
      } else {
        resumen.push({
          fechaInicio: fechaIso(acc.fechainicio),
          fechaFinPrevista: fechaIso(acc.fechafinprevista),
          fechaFinReal: fechaIso(acc.fechafinreal),
        });
      }
    }

    if (huboCambiosPlan) {
      const estadoPlan = calcularEstadoPlan(resumen);
      const fechasPlan = calcularFechasPlan(resumen);
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
        .set({
          estado: estadoPlan,
          fechadeactivacion: parsearFechaLocal(fechasPlan.fechaActivacion),
          fechadesactivacion: parsearFechaLocal(fechasPlan.fechaDesactivacion),
        })
        .where("idmitigacion", "=", plan.idmitigacion)
        .execute();
    }
  }

  const planesPc = await trx
    .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
    .select("idcontingencia")
    .where("idriesgo", "=", idRiesgo)
    .execute();

  for (const plan of planesPc) {
    const acciones = await trx
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
      .select(["idaccioncontingencia", "fechainicio", "fechafinprevista", "fechafinreal"])
      .where("idcontingencia", "=", plan.idcontingencia)
      .execute();

    let huboCambiosPlan = false;
    const resumen: FechasAccionResumen[] = [];

    for (const acc of acciones) {
      if (acc.fechafinreal == null) {
        const inicioFinal = acc.fechainicio ?? fechaDate;
        const previstaFinal = acc.fechafinprevista ?? fechaDate;
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .set({
            fechainicio: inicioFinal,
            fechafinprevista: previstaFinal,
            fechafinreal: fechaDate,
            estado: "Finalizada",
          })
          .where("idaccioncontingencia", "=", acc.idaccioncontingencia)
          .execute();
        cerradas += 1;
        huboCambiosPlan = true;
        resumen.push({
          fechaInicio: fechaIso(inicioFinal),
          fechaFinPrevista: fechaIso(previstaFinal),
          fechaFinReal: fechaIso(fechaDate),
        });
      } else {
        resumen.push({
          fechaInicio: fechaIso(acc.fechainicio),
          fechaFinPrevista: fechaIso(acc.fechafinprevista),
          fechaFinReal: fechaIso(acc.fechafinreal),
        });
      }
    }

    if (huboCambiosPlan) {
      const estadoPlan = calcularEstadoPlan(resumen);
      const fechasPlan = calcularFechasPlan(resumen);
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
        .set({
          estado: estadoPlan,
          fechadeactivacion: parsearFechaLocal(fechasPlan.fechaActivacion),
          fechadesactivacion: parsearFechaLocal(fechasPlan.fechaDesactivacion),
        })
        .where("idcontingencia", "=", plan.idcontingencia)
        .execute();
    }
  }

  return cerradas;
}

async function visarRetiradaDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: VisarEstadoBody,
): Promise<
  | { estado: 200; datos: EstadoRiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarRiesgoEnEdicionActiva(db, identidad, idProyecto, idRiesgo);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, riesgo } = ctx;

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fecha = body.fecha?.trim() || hoyIso;
  const estadoCalculado = estadoActualDeFila(riesgo);

  const validacion = validarVisadoRetirada({
    estadoCalculado,
    accion: body.accion,
    fecha,
    hoyIso,
  });
  if (!validacion.ok) {
    return { estado: validacion.estadoHttp, error: validacion.error };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const fechaDate = parsearFechaLocal(fecha) ?? ahora;

  let nuevoEstado: string;
  let fechaEstadoFinal = fecha;
  let fechaAprob: Date | null = null;
  let fechaRechazo: Date | null = null;

  if (body.accion === "aprobar") {
    nuevoEstado = "Retirado";
    fechaAprob = fechaDate;
  } else if (body.accion === "rechazar") {
    nuevoEstado = "RetiradoRechazado";
    fechaRechazo = fechaDate;
  } else {
    nuevoEstado = "RetiradoSinVisar";
    fechaEstadoFinal = hoyIso;
  }

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: nuevoEstado,
    valoracion: riesgo.valoracion,
  });

  const { accionesCerradas, fechaMax } = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fechaaprobacionretiroporcalidad: fechaAprob,
        fecharechazoretiroporcalidad: fechaRechazo,
        diassinrespuestacalidadretiro: null,
        estado: nuevoEstado,
        fechaestado: fechaEstadoFinal,
        requiereplancontingencia: requierePlanContingencia,
      })
      .where("idriesgo", "=", riesgo.idriesgo)
      .execute();

    // Approving retirement closes all open PM/PC actions; undoing approval never reopens them (`Riesgo.cls:6254-6328`).
    const cerradas =
      body.accion === "aprobar"
        ? await cerrarAccionesAbiertasPorRetiradaTrx(trx, riesgo.idriesgo, fechaDate)
        : 0;

    const fechaMaxPub = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { accionesCerradas: cerradas, fechaMax: fechaMaxPub };
  });

  return {
    estado: 200,
    datos: {
      idRiesgo: riesgo.idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      estado: nuevoEstado,
      fechaEstado: fechaEstadoFinal,
      mitigacion: riesgo.mitigacion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      ...(body.accion === "aprobar" ? { accionesCerradas } : {}),
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

export function registrarRutasEstadosRiesgoEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
): void {
  // Propose acceptance (Calidad/Admin or assigned Técnico)
  app.post("/api/gestiones/:id/riesgos/:riesgoId/aceptacion", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = proponerAceptacionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await proponerAceptacionDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  // Cancel acceptance / change mitigation strategy (Calidad/Admin or assigned Técnico)
  app.delete("/api/gestiones/:id/riesgos/:riesgoId/aceptacion", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const rawPayload =
      request.body && typeof request.body === "object" && "nuevaMitigacion" in request.body
        ? request.body
        : request.query;
    const body = cancelarAceptacionBodySchema.safeParse(rawPayload);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await cancelarAceptacionDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  // Calidad decision on acceptance (Calidad/Admin ONLY — 403 for Técnico BEFORE DB queries!)
  app.post("/api/gestiones/:id/riesgos/:riesgoId/aceptacion/visar", async (request, reply) => {
    const identidad = obtenerIdentidadCalidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = visarEstadoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await visarAceptacionDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  // Propose retirement (Calidad/Admin or assigned Técnico)
  app.post("/api/gestiones/:id/riesgos/:riesgoId/retirada", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = proponerRetiradaBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await proponerRetiradaDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  // Re-enable / cancel retirement (Calidad/Admin or assigned Técnico)
  app.delete("/api/gestiones/:id/riesgos/:riesgoId/retirada", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await cancelarRetiradaDb(db, identidad, params.data.id, params.data.riesgoId);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  // Calidad decision on retirement (Calidad/Admin ONLY — 403 for Técnico BEFORE DB queries!)
  app.post("/api/gestiones/:id/riesgos/:riesgoId/retirada/visar", async (request, reply) => {
    const identidad = obtenerIdentidadCalidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = visarEstadoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await visarRetiradaDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
