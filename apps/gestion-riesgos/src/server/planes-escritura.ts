import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import { SUPLANTACION } from "../shared/me.js";
import {
  type AccionEliminadaResponse,
  type AccionMutadaResponse,
  type AccionPlanBody,
  type ActualizarPlanBody,
  accionPlanBodySchema,
  actualizarPlanBodySchema,
  type CrearPlanBody,
  crearPlanBodySchema,
  type GuardarPriorizacionBody,
  type GuardarPriorizacionResponse,
  guardarPriorizacionBodySchema,
  type PlanEliminadoResponse,
  type PlanMutadoResponse,
  type PriorizacionRespuesta,
  type TipoPlanRuta,
  tipoPlanRutaSchema,
} from "../shared/planes-escritura.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";
import {
  calcularEstadoAccion,
  calcularEstadoPlan,
  calcularFechasPlan,
  evaluarFichaRiesgoCompleta,
  necesitaReplanificacionAccion,
  siguienteCodigoAccion,
  siguienteCodigoPlan,
  validarAccionPlan,
  validarPriorizacionEdicion,
} from "./planes-logica.js";
import { esRiesgoRetirado, fechaIso, ordenarRiesgos } from "./publicabilidad.js";
import {
  cargarContextoAutorizado,
  ERROR_EDICION_NO_ACTIVA,
  parsearFechaLocal,
  primerErrorZod,
  registrarActualizacionEdicionTrx,
  resolverUsuarioRed,
} from "./riesgos-escritura.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const ERROR_SUPLANTACION_PLAN =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar planes, acciones ni priorizaciones.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const queryPriorizacionSchema = z.object({
  edicion: z.coerce.number().int().positive().optional(),
  edicionId: z.coerce.number().int().positive().optional(),
});

const paramsRiesgoSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
});

const paramsPlanSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
  tipo: tipoPlanRutaSchema,
  planId: z.coerce.number().int().positive(),
});

const paramsAccionSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
  tipo: tipoPlanRutaSchema,
  planId: z.coerce.number().int().positive(),
  accionId: z.coerce.number().int().positive(),
});

/** Rejects impersonation / "Ver como" on write routes BEFORE touching DB. */
function obtenerIdentidadEscritura(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_PLAN, codigo: SUPLANTACION });
    return null;
  }
  return request.identidad;
}

function obtenerFechaBaseProyecto(
  ediciones: readonly { fechaedicion: Date | null }[],
): string | null {
  const fechas = ediciones
    .map((e) => fechaIso(e.fechaedicion))
    .filter((f): f is string => Boolean(f))
    .sort();
  return fechas[0] ?? null;
}

async function recalcularYPersistirPlanTrx(
  trx: Kysely<Database>,
  tipo: TipoPlanRuta,
  idPlan: number,
  fechaActivacionExplicita?: Date | null,
): Promise<{ estado: string; fechaActivacion: string | null; fechaDesactivacion: string | null }> {
  const accionesRows =
    tipo === "mitigacion"
      ? await trx
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .select(["fechainicio", "fechafinprevista", "fechafinreal"])
          .where("idmitigacion", "=", idPlan)
          .execute()
      : await trx
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .select(["fechainicio", "fechafinprevista", "fechafinreal"])
          .where("idcontingencia", "=", idPlan)
          .execute();

  const resumen = accionesRows.map((a) => ({
    fechaInicio: fechaIso(a.fechainicio),
    fechaFinPrevista: fechaIso(a.fechafinprevista),
    fechaFinReal: fechaIso(a.fechafinreal),
  }));

  const estado = calcularEstadoPlan(resumen);
  const fechas = calcularFechasPlan(resumen);
  const fechaActFinal =
    fechas.fechaActivacion != null
      ? parsearFechaLocal(fechas.fechaActivacion)
      : fechaActivacionExplicita !== undefined
        ? fechaActivacionExplicita
        : null;
  const fechaDesactFinal = parsearFechaLocal(fechas.fechaDesactivacion);

  if (tipo === "mitigacion") {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
      .set({
        estado,
        fechadeactivacion: fechaActFinal,
        fechadesactivacion: fechaDesactFinal,
      })
      .where("idmitigacion", "=", idPlan)
      .execute();
  } else {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
      .set({
        estado,
        fechadeactivacion: fechaActFinal,
        fechadesactivacion: fechaDesactFinal,
      })
      .where("idcontingencia", "=", idPlan)
      .execute();
  }

  return {
    estado,
    fechaActivacion: fechaIso(fechaActFinal),
    fechaDesactivacion: fechaIso(fechaDesactFinal),
  };
}

async function crearPlanDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: CrearPlanBody,
): Promise<
  { estado: 201; datos: PlanMutadoResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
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

  const ficha = evaluarFichaRiesgoCompleta(riesgo);
  if (!ficha.completa) {
    const tipoTexto = body.tipo === "mitigacion" ? "mitigación" : "contingencia";
    return {
      estado: 400,
      error: `No se puede dar de alta un plan de ${tipoTexto} porque faltan datos obligatorios en la ficha del riesgo (${ficha.faltantes.join(", ")}).`,
    };
  }

  const [codigosExistentes, usuarioRed] = await Promise.all([
    body.tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select("codmitigacion as codigo")
          .where("idriesgo", "=", idRiesgo)
          .execute()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select("codcontingencia as codigo")
          .where("idriesgo", "=", idRiesgo)
          .execute(),
    resolverUsuarioRed(db, identidad),
  ]);

  const codigo = siguienteCodigoPlan(
    body.tipo,
    codigosExistentes.map((c) => c.codigo),
  );
  const estadoInicial = calcularEstadoPlan([]);
  const fechaActivacionDate = parsearFechaLocal(body.fechaActivacion);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const creado = await db.transaction().execute(async (trx) => {
    let idPlan: number;
    if (body.tipo === "mitigacion") {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
        .values({
          idriesgo: idRiesgo,
          codmitigacion: codigo,
          disparadordelplan: body.disparador.trim(),
          fechadeactivacion: fechaActivacionDate,
          fechadesactivacion: null,
          estado: estadoInicial,
          nombreicono: null,
        })
        .returning("idmitigacion")
        .executeTakeFirstOrThrow();
      idPlan = row.idmitigacion;
    } else {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
        .values({
          idriesgo: idRiesgo,
          codcontingencia: codigo,
          disparadordelplan: body.disparador.trim(),
          fechadeactivacion: fechaActivacionDate,
          fechadesactivacion: null,
          estado: estadoInicial,
          nombreicono: null,
        })
        .returning("idcontingencia")
        .executeTakeFirstOrThrow();
      idPlan = row.idcontingencia;
    }

    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { idPlan, fechaMax };
  });

  return {
    estado: 201,
    datos: {
      idPlan: creado.idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo: body.tipo,
      codigo,
      disparador: body.disparador.trim(),
      estado: estadoInicial,
      fechaActivacion: fechaIso(fechaActivacionDate),
      fechaDesactivacion: null,
      fechaMaxProximaPublicacion: creado.fechaMax,
    },
  };
}

async function actualizarPlanDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  body: ActualizarPlanBody,
): Promise<
  { estado: 200; datos: PlanMutadoResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgo, planExistente, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select([
            "idmitigacion as id",
            "idriesgo",
            "codmitigacion as codigo",
            "fechadeactivacion",
          ])
          .where("idmitigacion", "=", idPlan)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select([
            "idcontingencia as id",
            "idriesgo",
            "codcontingencia as codigo",
            "fechadeactivacion",
          ])
          .where("idcontingencia", "=", idPlan)
          .executeTakeFirst(),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!planExistente || planExistente.idriesgo !== idRiesgo) {
    return { estado: 404, error: "No se ha encontrado el plan solicitado en este riesgo." };
  }

  const ficha = evaluarFichaRiesgoCompleta(riesgo);
  if (!ficha.completa) {
    const tipoTexto = tipo === "mitigacion" ? "mitigación" : "contingencia";
    return {
      estado: 400,
      error: `No se puede editar un plan de ${tipoTexto} porque faltan datos obligatorios en la ficha del riesgo (${ficha.faltantes.join(", ")}).`,
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fechaActivacionSolicitada =
    body.fechaActivacion !== undefined
      ? parsearFechaLocal(body.fechaActivacion)
      : planExistente.fechadeactivacion;

  const resultado = await db.transaction().execute(async (trx) => {
    if (tipo === "mitigacion") {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
        .set({ disparadordelplan: body.disparador.trim() })
        .where("idmitigacion", "=", idPlan)
        .execute();
    } else {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
        .set({ disparadordelplan: body.disparador.trim() })
        .where("idcontingencia", "=", idPlan)
        .execute();
    }

    const calculado = await recalcularYPersistirPlanTrx(
      trx,
      tipo,
      idPlan,
      fechaActivacionSolicitada,
    );

    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { calculado, fechaMax };
  });

  return {
    estado: 200,
    datos: {
      idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo,
      codigo: planExistente.codigo ?? `${tipo === "mitigacion" ? "PM" : "PC"}-${idPlan}`,
      disparador: body.disparador.trim(),
      estado: resultado.calculado.estado,
      fechaActivacion: resultado.calculado.fechaActivacion,
      fechaDesactivacion: resultado.calculado.fechaDesactivacion,
      fechaMaxProximaPublicacion: resultado.fechaMax,
    },
  };
}

async function eliminarPlanDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
): Promise<
  { estado: 200; datos: PlanEliminadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgo, planExistente, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "idedicion"])
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select(["idmitigacion as id", "idriesgo"])
          .where("idmitigacion", "=", idPlan)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select(["idcontingencia as id", "idriesgo"])
          .where("idcontingencia", "=", idPlan)
          .executeTakeFirst(),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!planExistente || planExistente.idriesgo !== idRiesgo) {
    return { estado: 404, error: "No se ha encontrado el plan solicitado en este riesgo." };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const fechaMax = await db.transaction().execute(async (trx) => {
    if (tipo === "mitigacion") {
      const acciones = await trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .select("idaccionmitigacion as id")
        .where("idmitigacion", "=", idPlan)
        .execute();
      const idsAcciones = acciones.map((a) => a.id);
      if (idsAcciones.length > 0) {
        await trx
          .deleteFrom("gestion_riesgos_legacy.tbanexos")
          .where("idaccionmitigacion", "in", idsAcciones)
          .execute();
      }
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .where("idmitigacion", "=", idPlan)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
        .where("idmitigacion", "=", idPlan)
        .execute();
    } else {
      const acciones = await trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .select("idaccioncontingencia as id")
        .where("idcontingencia", "=", idPlan)
        .execute();
      const idsAcciones = acciones.map((a) => a.id);
      if (idsAcciones.length > 0) {
        await trx
          .deleteFrom("gestion_riesgos_legacy.tbanexos")
          .where("idaccioncontingencia", "in", idsAcciones)
          .execute();
      }
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .where("idcontingencia", "=", idPlan)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
        .where("idcontingencia", "=", idPlan)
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
      eliminado: true,
      idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo,
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function crearAccionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  body: AccionPlanBody,
): Promise<
  { estado: 201; datos: AccionMutadaResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgo, planExistente, accionesExistentes, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select(["idmitigacion as id", "idriesgo"])
          .where("idmitigacion", "=", idPlan)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select(["idcontingencia as id", "idriesgo"])
          .where("idcontingencia", "=", idPlan)
          .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .select("codaccion")
          .where("idmitigacion", "=", idPlan)
          .execute()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .select("codaccion")
          .where("idcontingencia", "=", idPlan)
          .execute(),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!planExistente || planExistente.idriesgo !== idRiesgo) {
    return { estado: 404, error: "No se ha encontrado el plan solicitado en este riesgo." };
  }

  const ficha = evaluarFichaRiesgoCompleta(riesgo);
  if (!ficha.completa) {
    return {
      estado: 400,
      error: `No se puede dar de alta una acción porque faltan datos obligatorios en la ficha del riesgo (${ficha.faltantes.join(", ")}).`,
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fechaBaseProyecto = obtenerFechaBaseProyecto(ediciones);
  const fechaMaterializado = fechaIso(riesgo.fechamaterializado);

  const validacion = validarAccionPlan({
    tipo,
    esCreacion: true,
    accion: body.accion,
    responsable: body.responsable,
    responsablesAutorizados,
    fechaInicio: body.fechaInicio,
    fechaFinPrevista: body.fechaFinPrevista,
    fechaFinReal: body.fechaFinReal,
    fechaBaseProyecto,
    fechaMaterializado,
    hoyIso,
  });

  if (!validacion.ok) {
    return { estado: 400, error: validacion.errores.join(" ") };
  }

  const codigo = siguienteCodigoAccion(accionesExistentes.map((a) => a.codaccion));
  const estadoAccion = calcularEstadoAccion({
    fechaInicio: body.fechaInicio,
    fechaFinPrevista: body.fechaFinPrevista,
    fechaFinReal: body.fechaFinReal,
  });
  const necesitaReplan = necesitaReplanificacionAccion(
    { fechaFinPrevista: body.fechaFinPrevista, fechaFinReal: body.fechaFinReal },
    hoyIso,
  );

  const creado = await db.transaction().execute(async (trx) => {
    let idAccion: number;
    if (tipo === "mitigacion") {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .values({
          idmitigacion: idPlan,
          codaccion: codigo,
          accion: body.accion.trim(),
          responsableaccion: body.responsable.trim(),
          fechainicio: parsearFechaLocal(body.fechaInicio),
          fechafinprevista: parsearFechaLocal(body.fechaFinPrevista),
          fechafinreal: parsearFechaLocal(body.fechaFinReal),
          esultimaaccion: null,
          estado: estadoAccion,
          nombreicono: null,
        })
        .returning("idaccionmitigacion")
        .executeTakeFirstOrThrow();
      idAccion = row.idaccionmitigacion;
    } else {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .values({
          idcontingencia: idPlan,
          codaccion: codigo,
          accion: body.accion.trim(),
          responsableaccion: body.responsable.trim(),
          fechainicio: parsearFechaLocal(body.fechaInicio),
          fechafinprevista: parsearFechaLocal(body.fechaFinPrevista),
          fechafinreal: parsearFechaLocal(body.fechaFinReal),
          esultimaaccion: null,
          estado: estadoAccion,
          nombreicono: null,
        })
        .returning("idaccioncontingencia")
        .executeTakeFirstOrThrow();
      idAccion = row.idaccioncontingencia;
    }

    const planCalculado = await recalcularYPersistirPlanTrx(trx, tipo, idPlan);
    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { idAccion, estadoPlan: planCalculado.estado, fechaMax };
  });

  return {
    estado: 201,
    datos: {
      idAccion: creado.idAccion,
      idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo,
      codigo,
      estadoAccion,
      estadoPlan: creado.estadoPlan,
      necesitaReplanificacion: necesitaReplan,
      fechaMaxProximaPublicacion: creado.fechaMax,
    },
  };
}

async function actualizarAccionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  idAccion: number,
  body: AccionPlanBody,
): Promise<
  { estado: 200; datos: AccionMutadaResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgo, planExistente, accionExistente, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select(["idmitigacion as id", "idriesgo"])
          .where("idmitigacion", "=", idPlan)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select(["idcontingencia as id", "idriesgo"])
          .where("idcontingencia", "=", idPlan)
          .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .select([
            "idaccionmitigacion as id",
            "idmitigacion as idPlan",
            "codaccion",
            "responsableaccion",
            "fechainicio",
          ])
          .where("idaccionmitigacion", "=", idAccion)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .select([
            "idaccioncontingencia as id",
            "idcontingencia as idPlan",
            "codaccion",
            "responsableaccion",
            "fechainicio",
          ])
          .where("idaccioncontingencia", "=", idAccion)
          .executeTakeFirst(),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!planExistente || planExistente.idriesgo !== idRiesgo) {
    return { estado: 404, error: "No se ha encontrado el plan solicitado en este riesgo." };
  }
  if (!accionExistente || accionExistente.idPlan !== idPlan) {
    return { estado: 404, error: "No se ha encontrado la acción solicitada en este plan." };
  }

  const ficha = evaluarFichaRiesgoCompleta(riesgo);
  if (!ficha.completa) {
    return {
      estado: 400,
      error: `No se puede editar una acción porque faltan datos obligatorios en la ficha del riesgo (${ficha.faltantes.join(", ")}).`,
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fechaBaseProyecto = obtenerFechaBaseProyecto(ediciones);
  const fechaMaterializado = fechaIso(riesgo.fechamaterializado);

  const validacion = validarAccionPlan({
    tipo,
    esCreacion: false,
    accion: body.accion,
    responsable: body.responsable,
    responsableAnterior: accionExistente.responsableaccion,
    responsablesAutorizados,
    fechaInicio: body.fechaInicio,
    fechaInicioAnterior: fechaIso(accionExistente.fechainicio),
    fechaFinPrevista: body.fechaFinPrevista,
    fechaFinReal: body.fechaFinReal,
    fechaBaseProyecto,
    fechaMaterializado,
    hoyIso,
  });

  if (!validacion.ok) {
    return { estado: 400, error: validacion.errores.join(" ") };
  }

  const estadoAccion = calcularEstadoAccion({
    fechaInicio: body.fechaInicio,
    fechaFinPrevista: body.fechaFinPrevista,
    fechaFinReal: body.fechaFinReal,
  });
  const necesitaReplan = necesitaReplanificacionAccion(
    { fechaFinPrevista: body.fechaFinPrevista, fechaFinReal: body.fechaFinReal },
    hoyIso,
  );

  const actualizado = await db.transaction().execute(async (trx) => {
    if (tipo === "mitigacion") {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .set({
          accion: body.accion.trim(),
          responsableaccion: body.responsable.trim(),
          fechainicio: parsearFechaLocal(body.fechaInicio),
          fechafinprevista: parsearFechaLocal(body.fechaFinPrevista),
          fechafinreal: parsearFechaLocal(body.fechaFinReal),
          estado: estadoAccion,
        })
        .where("idaccionmitigacion", "=", idAccion)
        .execute();
    } else {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .set({
          accion: body.accion.trim(),
          responsableaccion: body.responsable.trim(),
          fechainicio: parsearFechaLocal(body.fechaInicio),
          fechafinprevista: parsearFechaLocal(body.fechaFinPrevista),
          fechafinreal: parsearFechaLocal(body.fechaFinReal),
          estado: estadoAccion,
        })
        .where("idaccioncontingencia", "=", idAccion)
        .execute();
    }

    const planCalculado = await recalcularYPersistirPlanTrx(trx, tipo, idPlan);
    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { estadoPlan: planCalculado.estado, fechaMax };
  });

  return {
    estado: 200,
    datos: {
      idAccion,
      idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo,
      codigo: accionExistente.codaccion ?? `AC-${idAccion}`,
      estadoAccion,
      estadoPlan: actualizado.estadoPlan,
      necesitaReplanificacion: necesitaReplan,
      fechaMaxProximaPublicacion: actualizado.fechaMax,
    },
  };
}

async function eliminarAccionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  tipo: TipoPlanRuta,
  idPlan: number,
  idAccion: number,
): Promise<
  { estado: 200; datos: AccionEliminadaResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgo, planExistente, accionExistente, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "idedicion"])
      .where("idriesgo", "=", idRiesgo)
      .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .select(["idmitigacion as id", "idriesgo"])
          .where("idmitigacion", "=", idPlan)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .select(["idcontingencia as id", "idriesgo"])
          .where("idcontingencia", "=", idPlan)
          .executeTakeFirst(),
    tipo === "mitigacion"
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .select(["idaccionmitigacion as id", "idmitigacion as idPlan"])
          .where("idaccionmitigacion", "=", idAccion)
          .executeTakeFirst()
      : db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .select(["idaccioncontingencia as id", "idcontingencia as idPlan"])
          .where("idaccioncontingencia", "=", idAccion)
          .executeTakeFirst(),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!riesgo || !ediciones.some((e) => e.idedicion === riesgo.idedicion)) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (riesgo.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!planExistente || planExistente.idriesgo !== idRiesgo) {
    return { estado: 404, error: "No se ha encontrado el plan solicitado en este riesgo." };
  }
  if (!accionExistente || accionExistente.idPlan !== idPlan) {
    return { estado: 404, error: "No se ha encontrado la acción solicitada en este plan." };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const eliminado = await db.transaction().execute(async (trx) => {
    if (tipo === "mitigacion") {
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where("idaccionmitigacion", "=", idAccion)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .where("idaccionmitigacion", "=", idAccion)
        .execute();
    } else {
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where("idaccioncontingencia", "=", idAccion)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .where("idaccioncontingencia", "=", idAccion)
        .execute();
    }

    const planCalculado = await recalcularYPersistirPlanTrx(trx, tipo, idPlan);
    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return { estadoPlan: planCalculado.estado, fechaMax };
  });

  return {
    estado: 200,
    datos: {
      eliminado: true,
      idAccion,
      idPlan,
      idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      tipo,
      estadoPlan: eliminado.estadoPlan,
      fechaMaxProximaPublicacion: eliminado.fechaMax,
    },
  };
}

async function cargarPriorizacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  edicionSolicitada?: number,
  edicionIdSolicitada?: number,
): Promise<{ estado: 200; datos: PriorizacionRespuesta } | { estado: 403 | 404; error: string }> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  const edicionSeleccionada =
    edicionIdSolicitada != null
      ? ediciones.find((e) => e.idedicion === edicionIdSolicitada)
      : edicionSolicitada != null
        ? ediciones.find((e) => e.edicion === edicionSolicitada)
        : ediciones[0];

  if (!edicionSeleccionada) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const edicionAnterior = ediciones.find((e) => e.edicion < edicionSeleccionada.edicion) ?? null;

  const [riesgosActuales, riesgosAnteriores] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select([
        "idriesgo",
        "codigoriesgo",
        "descripcion",
        "causaraiz",
        "valoracion",
        "estado",
        "fecharetirado",
        "priorizacion",
      ])
      .where("idedicion", "=", edicionSeleccionada.idedicion)
      .execute(),
    edicionAnterior
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select(["codigoriesgo", "priorizacion"])
          .where("idedicion", "=", edicionAnterior.idedicion)
          .execute()
      : Promise.resolve([]),
  ]);

  const prioAnteriorPorCodigo = new Map<string, number | null>();
  for (const r of riesgosAnteriores) {
    prioAnteriorPorCodigo.set(r.codigoriesgo.trim().toLowerCase(), r.priorizacion);
  }

  const activos = riesgosActuales
    .filter((r) => !esRiesgoRetirado(r))
    .map((r) => ({
      idRiesgo: r.idriesgo,
      codigo: r.codigoriesgo,
      descripcion: r.descripcion?.trim() ?? "",
      causaRaiz: r.causaraiz?.trim() || null,
      valoracion: r.valoracion,
      estado: r.estado?.trim() || "Sin estado",
      priorizacion: r.priorizacion,
      priorizacionEdicionAnterior:
        prioAnteriorPorCodigo.get(r.codigoriesgo.trim().toLowerCase()) ?? null,
    }));

  const ordenados = ordenarRiesgos(activos, false);
  const publicada = edicionSeleccionada.fechapublicacion != null;
  const esEstaEdicionActiva =
    esEdicionActiva &&
    ultimaEdicion != null &&
    edicionSeleccionada.idedicion === ultimaEdicion.idedicion;

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
        cerrado: proyecto.fechacierre != null,
      },
      edicion: {
        idEdicion: edicionSeleccionada.idedicion,
        edicion: edicionSeleccionada.edicion,
        publicada,
        esEdicionActiva: esEstaEdicionActiva,
        propuestaEsUltimaEdicion: Boolean(edicionSeleccionada.propuestaesultimaedicion),
        fechaEdicion: fechaIso(edicionSeleccionada.fechaedicion),
        fechaPublicacion: fechaIso(edicionSeleccionada.fechapublicacion),
      },
      puedeEditar: esEstaEdicionActiva && !identidad.suplantacion,
      totalActivos: ordenados.length,
      riesgos: ordenados,
    },
  };
}

async function guardarPriorizacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  body: GuardarPriorizacionBody,
): Promise<
  | { estado: 200; datos: GuardarPriorizacionResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [riesgosEdicion, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "estado", "fecharetirado", "priorizacion"])
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .execute(),
    resolverUsuarioRed(db, identidad),
  ]);

  const activos = riesgosEdicion.filter((r) => !esRiesgoRetirado(r));
  const priorizacionesActuales = new Map<number, number | null>(
    activos.map((r) => [r.idriesgo, r.priorizacion]),
  );

  const validacion = validarPriorizacionEdicion({
    riesgosActivosIds: activos.map((r) => r.idriesgo),
    propuestas: body.priorizaciones,
    priorizacionesActuales,
  });

  if (!validacion.ok) {
    return {
      estado: 400,
      error: validacion.error ?? "Los datos de priorización no son válidos.",
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const fechaMax = await db.transaction().execute(async (trx) => {
    for (const cambio of validacion.cambios) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgos")
        .set({ priorizacion: cambio.priorizacion })
        .where("idriesgo", "=", cambio.idRiesgo)
        .where("idedicion", "=", ultimaEdicion.idedicion)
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
      idEdicion: ultimaEdicion.idedicion,
      actualizados: validacion.cambios.length,
      totalActivos: activos.length,
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

export function registrarRutasPlanesEscritura(app: FastifyInstance, db?: Kysely<Database>): void {
  app.post("/api/gestiones/:id/riesgos/:riesgoId/planes", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = crearPlanBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await crearPlanDb(db, identidad, params.data.id, params.data.riesgoId, body.data);
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.put("/api/gestiones/:id/riesgos/:riesgoId/planes/:tipo/:planId", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsPlanSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "Los identificadores del proyecto, riesgo o plan no son válidos." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = actualizarPlanBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await actualizarPlanDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      params.data.tipo,
      params.data.planId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete(
    "/api/gestiones/:id/riesgos/:riesgoId/planes/:tipo/:planId",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsPlanSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "Los identificadores del proyecto, riesgo o plan no son válidos." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const res = await eliminarPlanDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
        params.data.tipo,
        params.data.planId,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  app.post(
    "/api/gestiones/:id/riesgos/:riesgoId/planes/:tipo/:planId/acciones",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsPlanSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "Los identificadores del proyecto, riesgo o plan no son válidos." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const body = accionPlanBodySchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: primerErrorZod(body.error) });
      }
      const res = await crearAccionDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
        params.data.tipo,
        params.data.planId,
        body.data,
      );
      if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
      return reply.code(201).send(res.datos);
    },
  );

  app.put(
    "/api/gestiones/:id/riesgos/:riesgoId/planes/:tipo/:planId/acciones/:accionId",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsAccionSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "Los identificadores del plan o de la acción no son válidos." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const body = accionPlanBodySchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: primerErrorZod(body.error) });
      }
      const res = await actualizarAccionDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
        params.data.tipo,
        params.data.planId,
        params.data.accionId,
        body.data,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  app.delete(
    "/api/gestiones/:id/riesgos/:riesgoId/planes/:tipo/:planId/acciones/:accionId",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscritura(request, reply);
      if (!identidad) return;
      const params = paramsAccionSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "Los identificadores del plan o de la acción no son válidos." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const res = await eliminarAccionDb(
        db,
        identidad,
        params.data.id,
        params.data.riesgoId,
        params.data.tipo,
        params.data.planId,
        params.data.accionId,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  app.get("/api/gestiones/:id/priorizacion", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsProyectoSchema.safeParse(request.params);
    const query = queryPriorizacionSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await cargarPriorizacionDb(
      db,
      request.identidad,
      params.data.id,
      query.data.edicion,
      query.data.edicionId,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.put("/api/gestiones/:id/priorizacion", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = guardarPriorizacionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await guardarPriorizacionDb(db, identidad, params.data.id, body.data);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
