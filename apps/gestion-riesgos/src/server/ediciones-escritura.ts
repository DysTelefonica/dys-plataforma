import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import {
  type ActualizarEdicionBody,
  actualizarEdicionBodySchema,
  type EdicionActualizadaResponse,
  type EdicionEliminadaResponse,
  type EdicionReabiertaResponse,
  marcarUltimaPublicacionBodySchema,
  type UltimaPublicacionResponse,
} from "../shared/ediciones-escritura.js";
import type { Database } from "./db.js";
import {
  calcularFechaMaxProximaPublicacion,
  evaluarEdicionMarcaUltimaPublicacion,
  evaluarEliminacionEdicion,
  evaluarReaperturaEdicion,
  SIN_AUTORIZACION_PROYECTO,
  SOLO_CALIDAD_ELIMINAR_EDICION,
  SOLO_CALIDAD_REABRIR,
  SOLO_VER_COMO_EDICION,
  ULTIMA_MARCA_SOLO_TECNICO,
  validarMetadatosEdicion,
  valorPropuestaUltimaEdicionSql,
} from "./ediciones-escritura-logica.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { esSi, fechaIso, tecnicoAutorizadoEnProyecto } from "./publicabilidad.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const paramsEdicionSchema = z.object({
  id: z.coerce.number().int().positive(),
  idEdicion: z.coerce.number().int().positive(),
});

function primerErrorZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

function parsearFechaLocal(iso: string | null | undefined): Date | null {
  if (!iso?.trim()) return null;
  const trimmed = iso.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const d = new Date(anio, mes - 1, dia);
  return d.getFullYear() === anio && d.getMonth() + 1 === mes && d.getDate() === dia ? d : null;
}

function rechazarSiVerComo(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion?.modo === "ver") {
    reply.code(403).send({ error: SOLO_VER_COMO_EDICION });
    return true;
  }
  return false;
}

async function verificarAutorizacionEnProyecto(
  db: Kysely<Database>,
  identidad: Identidad,
  proyecto: { idexpediente: number | null; cadenanombreautorizados: string | null },
): Promise<boolean> {
  if (esDeCalidad(identidad)) return true;
  const responsables =
    proyecto.idexpediente != null
      ? await db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables")
          .select("idusuario")
          .where("idexpediente", "=", proyecto.idexpediente)
          .execute()
      : [];
  return tecnicoAutorizadoEnProyecto(identidad, {
    responsablesExpedienteIds: responsables.map((r) => r.idusuario),
    cadenaNombreAutorizados: proyecto.cadenanombreautorizados,
  });
}

async function actualizarEdicionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idEdicion: number,
  body: ActualizarEdicionBody,
): Promise<
  | { estado: 200; datos: EdicionActualizadaResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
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

  const autorizado = await verificarAutorizacionEnProyecto(db, identidad, proyecto);
  if (!autorizado) {
    return { estado: 403, error: SIN_AUTORIZACION_PROYECTO };
  }

  const edicion = ediciones.find((e) => e.idedicion === idEdicion);
  if (!edicion) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const esUltimaEdicion = ediciones[0]?.idedicion === edicion.idedicion;
  const esActiva = esUltimaEdicion && edicion.fechapublicacion == null;

  const validacion = validarMetadatosEdicion({
    esActiva,
    elaborado: body.elaborado,
    revisado: body.revisado,
    aprobado: body.aprobado,
    fechaMaxProximaPublicacion: body.fechaMaxProximaPublicacion,
  });
  if (!validacion.ok) {
    return { estado: validacion.codigo ?? 400, error: validacion.errores.join(" ") };
  }

  // Defense in depth for E04-7 if the optional flag is included in the metadata payload.
  if (body.propuestaEsUltimaEdicion !== undefined) {
    const decisionMarca = evaluarEdicionMarcaUltimaPublicacion({
      rol: identidad.rol,
      verComo: identidad.suplantacion?.modo === "ver",
      permitidoEnProyecto: autorizado,
      esActiva,
      hayPropuesta: edicion.fechapreparadaparapublicar != null,
    });
    if (!decisionMarca.permitido) {
      return { estado: decisionMarca.codigo, error: decisionMarca.motivo };
    }
  }

  const ahora = new Date();
  const entregadoFinal =
    body.entregadoACliente === undefined
      ? edicion.entregadoaclienteorac
      : body.entregadoACliente
        ? "Sí"
        : "No";
  const comentariosFinal =
    body.comentarios === undefined ? edicion.comentarios : body.comentarios?.trim() || null;
  const fechaMaxFinal =
    body.fechaMaxProximaPublicacion === undefined
      ? edicion.fechamaxproximapublicacion
      : parsearFechaLocal(body.fechaMaxProximaPublicacion);
  const propuestaFinal =
    body.propuestaEsUltimaEdicion === undefined
      ? edicion.propuestaesultimaedicion
      : valorPropuestaUltimaEdicionSql(body.propuestaEsUltimaEdicion);

  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        elaborado: body.elaborado,
        revisado: body.revisado,
        aprobado: body.aprobado,
        entregadoaclienteorac: entregadoFinal,
        comentarios: comentariosFinal,
        fechamaxproximapublicacion: fechaMaxFinal,
        propuestaesultimaedicion: propuestaFinal,
        fechaultimocambio: ahora,
        usuarioultimocambio: identidad.nombre,
      })
      .where("idedicion", "=", idEdicion)
      .execute();

    if (body.fechaMaxProximaPublicacion !== undefined) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbproyectos")
        .set({ fechamaxproximapublicacion: fechaMaxFinal })
        .where("idproyecto", "=", idProyecto)
        .execute();
    }
  });

  return {
    estado: 200,
    datos: {
      idProyecto,
      idEdicion,
      edicion: edicion.edicion,
      elaborado: body.elaborado,
      revisado: body.revisado,
      aprobado: body.aprobado,
      entregadoACliente: esSi(entregadoFinal),
      comentarios: comentariosFinal,
      fechaMaxProximaPublicacion: fechaIso(fechaMaxFinal),
      propuestaEsUltimaEdicion: propuestaFinal === -1,
    },
  };
}

async function marcarUltimaPublicacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idEdicion: number,
  propuestaEsUltimaEdicion: boolean,
): Promise<
  { estado: 200; datos: UltimaPublicacionResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const [proyecto, ediciones] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idproyecto", "idexpediente", "cadenanombreautorizados"])
      .where("idproyecto", "=", idProyecto)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select([
        "idedicion",
        "edicion",
        "fechapublicacion",
        "fechapreparadaparapublicar",
        "propuestaesultimaedicion",
      ])
      .where("idproyecto", "=", idProyecto)
      .orderBy("edicion", "desc")
      .orderBy("idedicion", "desc")
      .execute(),
  ]);

  if (!proyecto) {
    return { estado: 404, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }

  const autorizado = await verificarAutorizacionEnProyecto(db, identidad, proyecto);
  if (!autorizado) {
    return { estado: 403, error: SIN_AUTORIZACION_PROYECTO };
  }

  const edicion = ediciones.find((e) => e.idedicion === idEdicion);
  if (!edicion) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const esActiva =
    ediciones[0]?.idedicion === edicion.idedicion && edicion.fechapublicacion == null;
  const decision = evaluarEdicionMarcaUltimaPublicacion({
    rol: identidad.rol,
    verComo: identidad.suplantacion?.modo === "ver",
    permitidoEnProyecto: autorizado,
    esActiva,
    hayPropuesta: edicion.fechapreparadaparapublicar != null,
  });
  if (!decision.permitido) {
    return { estado: decision.codigo, error: decision.motivo };
  }

  const valorSql = valorPropuestaUltimaEdicionSql(propuestaEsUltimaEdicion);
  await db
    .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
    .set({
      propuestaesultimaedicion: valorSql,
      fechaultimocambio: new Date(),
      usuarioultimocambio: identidad.nombre,
    })
    .where("idedicion", "=", idEdicion)
    .execute();

  return {
    estado: 200,
    datos: {
      idProyecto,
      idEdicion,
      edicion: edicion.edicion,
      propuestaEsUltimaEdicion,
    },
  };
}

/**
 * GR-062: Reopens the latest published edition inside a single PostgreSQL transaction
 * (`Proyecto.cls:1514-1567`, `Edicion.cls:3975-4120`, `Edicion.cls:2687-2836`, SANEAMIENTO `corr. b1dbf7b9`).
 * Restores `fechafinreal` from `*detallereversa`, deletes consumed `*detallereversa` rows, clears publication
 * columns (setting `iddocumentoagedo = NULL` without touching `agedo20_legacy.tbdocumentos`), and clears
 * `tbproyectos.fechacierre`.
 */
async function reabrirEdicionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idEdicion: number,
): Promise<
  { estado: 200; datos: EdicionReabiertaResponse } | { estado: 403 | 404 | 409; error: string }
> {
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

  const edicion = ediciones.find((e) => e.idedicion === idEdicion);
  if (!edicion) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const esUltimaEdicion = ediciones[0]?.idedicion === edicion.idedicion;
  const decision = evaluarReaperturaEdicion({
    rol: identidad.rol,
    verComo: identidad.suplantacion?.modo === "ver",
    esPublicada: edicion.fechapublicacion != null,
    esUltimaEdicion,
  });
  if (!decision.permitido) {
    return { estado: decision.codigo, error: decision.motivo };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const edicionPublicadaAnterior = ediciones.find(
    (e) => e.idedicion !== edicion.idedicion && e.fechapublicacion != null,
  );
  const fechaMaxIso = calcularFechaMaxProximaPublicacion({
    fechaRegistroInicialIso: fechaIso(proyecto.fecharegistroinicial),
    fechaUltimaPublicacionAnteriorIso: fechaIso(edicionPublicadaAnterior?.fechapublicacion),
    fechaPrevistaCierreIso: fechaIso(proyecto.fechaprevistacierre),
    fechaUltimoCambioIso: fechaIso(edicion.fechaultimocambio),
    hoyIso,
  });
  const fechaMaxDate = parsearFechaLocal(fechaMaxIso);
  const fechaCierreLimpiada = proyecto.fechacierre != null;

  const resultado = await db.transaction().execute(async (trx) => {
    // 1. Restore PM actions `fechafinreal` from `tbriesgosplanmitigaciondetallereversa` (`Edicion.AbrirAccionesDatos:2712-2765`).
    const [accionesPmConFin, reversasPm] = await Promise.all([
      trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle as d")
        .innerJoin(
          "gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p",
          "p.idmitigacion",
          "d.idmitigacion",
        )
        .innerJoin("gestion_riesgos_legacy.tbriesgos as r", "r.idriesgo", "p.idriesgo")
        .select(["d.idaccionmitigacion", "d.fechafinreal"])
        .where("r.idedicion", "=", idEdicion)
        .where("d.fechafinreal", "is not", null)
        .execute(),
      trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
        .select(["idaccionmitigacion", "fechafinreal"])
        .where("idedicion", "=", idEdicion)
        .execute(),
    ]);

    const reversaPmPorId = new Map(reversasPm.map((r) => [r.idaccionmitigacion, r.fechafinreal]));
    let accionesPmRestauradas = 0;
    for (const accion of accionesPmConFin) {
      if (!reversaPmPorId.has(accion.idaccionmitigacion)) continue;
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
        .set({ fechafinreal: reversaPmPorId.get(accion.idaccionmitigacion) ?? null })
        .where("idaccionmitigacion", "=", accion.idaccionmitigacion)
        .execute();
      accionesPmRestauradas += 1;
    }

    // 2. Restore PC actions `fechafinreal` from `tbriesgosplancontingenciadetallereversa` (`Edicion.AbrirAccionesDatos:2767-2805`).
    const [accionesPcConFin, reversasPc] = await Promise.all([
      trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle as d")
        .innerJoin(
          "gestion_riesgos_legacy.tbriesgosplancontingenciappal as p",
          "p.idcontingencia",
          "d.idcontingencia",
        )
        .innerJoin("gestion_riesgos_legacy.tbriesgos as r", "r.idriesgo", "p.idriesgo")
        .select(["d.idaccioncontingencia", "d.fechafinreal"])
        .where("r.idedicion", "=", idEdicion)
        .where("d.fechafinreal", "is not", null)
        .execute(),
      trx
        .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
        .select(["idaccioncontingencia", "fechafinreal"])
        .where("idedicion", "=", idEdicion)
        .execute(),
    ]);

    const reversaPcPorId = new Map(reversasPc.map((r) => [r.idaccioncontingencia, r.fechafinreal]));
    let accionesPcRestauradas = 0;
    for (const accion of accionesPcConFin) {
      if (!reversaPcPorId.has(accion.idaccioncontingencia)) continue;
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
        .set({ fechafinreal: reversaPcPorId.get(accion.idaccioncontingencia) ?? null })
        .where("idaccioncontingencia", "=", accion.idaccioncontingencia)
        .execute();
      accionesPcRestauradas += 1;
    }

    // 3. Delete consumed reverse rows (`Edicion.AbrirAccionesEliminarReversas:2810-2836`, authorized by corr. b1dbf7b9).
    const delPm = await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
      .where("idedicion", "=", idEdicion)
      .executeTakeFirst();
    const delPc = await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
      .where("idedicion", "=", idEdicion)
      .executeTakeFirst();

    // 4. Clear publication fields on edition (`Edicion.EliminarPublicacion:4029-4031`); NEVER delete from `agedo20_legacy.tbdocumentos`.
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        fechapublicacion: null,
        iddocumentoagedo: null,
        nombrearchivoinforme: null,
        fechamaxproximapublicacion: fechaMaxDate,
        fechaultimocambio: ahora,
        usuarioultimocambio: identidad.nombre,
      })
      .where("idedicion", "=", idEdicion)
      .execute();

    // 5. Clear `tbproyectos.fechacierre` and restore `fechamaxproximapublicacion` (`Proyecto.Abrir:1563-1567`).
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectos")
      .set({
        fechacierre: null,
        fechamaxproximapublicacion: fechaMaxDate,
      })
      .where("idproyecto", "=", idProyecto)
      .execute();

    return {
      reabierta: true as const,
      idProyecto,
      idEdicion,
      edicion: edicion.edicion,
      accionesPmRestauradas,
      accionesPcRestauradas,
      reversasPmEliminadas: Number(delPm.numDeletedRows),
      reversasPcEliminadas: Number(delPc.numDeletedRows),
      fechaCierreLimpiada,
      fechaMaxProximaPublicacion: fechaMaxIso,
    };
  });

  return { estado: 200, datos: resultado };
}

/**
 * GR-063: Deletes the latest active (unpublished) non-first edition inside a single PostgreSQL transaction
 * (`Edicion.cls:2837-2913`, `GestionRiesgosEdicionDeleteDecisionService.cls:18-48`, SANEAMIENTO `corr. b1dbf7b9` #3 & #4).
 * Cleans orphan rows (`tbanexos`, `tbproyectoedicionescorreorevision`, `*detallereversa`), deletes the edition
 * (PG `ON DELETE CASCADE` removes child risks/plans/actions/suppliers/logs), and unpublishes the previous edition
 * without touching `agedo20_legacy.tbdocumentos`.
 */
async function eliminarEdicionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idEdicion: number,
): Promise<
  { estado: 200; datos: EdicionEliminadaResponse } | { estado: 403 | 404 | 409; error: string }
> {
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

  const edicion = ediciones.find((e) => e.idedicion === idEdicion);
  if (!edicion) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const esPrimeraEdicion = ediciones[ediciones.length - 1]?.idedicion === edicion.idedicion;
  const esActiva =
    ediciones[0]?.idedicion === edicion.idedicion && edicion.fechapublicacion == null;
  const decision = evaluarEliminacionEdicion({
    rol: identidad.rol,
    verComo: identidad.suplantacion?.modo === "ver",
    esActiva,
    esPrimeraEdicion,
  });
  if (!decision.permitido) {
    return { estado: decision.codigo, error: decision.motivo };
  }

  const edicionAnterior = ediciones.find((e) => e.idedicion !== edicion.idedicion);
  if (!edicionAnterior) {
    return {
      estado: 409,
      error: "No existe una edición anterior para mantener activa tras la eliminación.",
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const edicionPublicadaPreviaAnterior = ediciones.find(
    (e) =>
      e.idedicion !== edicion.idedicion &&
      e.idedicion !== edicionAnterior.idedicion &&
      e.fechapublicacion != null,
  );
  const fechaMaxIso = calcularFechaMaxProximaPublicacion({
    fechaRegistroInicialIso: fechaIso(proyecto.fecharegistroinicial),
    fechaUltimaPublicacionAnteriorIso: fechaIso(edicionPublicadaPreviaAnterior?.fechapublicacion),
    fechaPrevistaCierreIso: fechaIso(proyecto.fechaprevistacierre),
    fechaUltimoCambioIso: fechaIso(edicionAnterior.fechaultimocambio),
    hoyIso,
  });
  const fechaMaxDate = parsearFechaLocal(fechaMaxIso);

  const resultado = await db.transaction().execute(async (trx) => {
    const riesgosEdicion = await trx
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select("idriesgo")
      .where("idedicion", "=", idEdicion)
      .execute();
    const idsRiesgo = riesgosEdicion.map((r) => r.idriesgo);

    // Clean orphan rows in tables without FK ON DELETE CASCADE (`corr. b1dbf7b9` #4).
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbanexos")
      .where((eb) => {
        const condiciones = [eb("idedicion", "=", idEdicion)];
        if (idsRiesgo.length > 0) condiciones.push(eb("idriesgo", "in", idsRiesgo));
        return eb.or(condiciones);
      })
      .execute();

    await trx
      .deleteFrom("gestion_riesgos_legacy.tbproyectoedicionescorreorevision")
      .where("idedicion", "=", idEdicion)
      .execute();

    await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
      .where("idedicion", "=", idEdicion)
      .execute();

    await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
      .where("idedicion", "=", idEdicion)
      .execute();

    // Delete the edition itself; PG ON DELETE CASCADE removes child risks, plans, actions, suppliers, logs.
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .where("idedicion", "=", idEdicion)
      .execute();

    // Make the previous edition the active edition (`Edicion.Borrar:2882-2905`); NEVER touch `agedo20_legacy.tbdocumentos`.
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        fechapreparadaparapublicar: null,
        usuarioproponepublicar: null,
        fechapublicacion: null,
        iddocumentoagedo: null,
        nombrearchivoinforme: null,
        fechamaxproximapublicacion: fechaMaxDate,
        fechaultimocambio: ahora,
        usuarioultimocambio: identidad.nombre,
      })
      .where("idedicion", "=", edicionAnterior.idedicion)
      .execute();

    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectos")
      .set({
        fechacierre: null,
        fechamaxproximapublicacion: fechaMaxDate,
      })
      .where("idproyecto", "=", idProyecto)
      .execute();

    return {
      eliminada: true as const,
      idProyecto,
      idEdicionEliminada: idEdicion,
      edicionEliminada: edicion.edicion,
      idEdicionActivaSiguiente: edicionAnterior.idedicion,
      edicionActivaSiguiente: edicionAnterior.edicion,
      fechaMaxProximaPublicacion: fechaMaxIso,
    };
  });

  return { estado: 200, datos: resultado };
}

export function registrarRutasEdicionesEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
): void {
  app.patch("/api/gestiones/:id/ediciones/:idEdicion", async (request, reply) => {
    if (rechazarSiVerComo(request, reply)) return;
    if (!request.identidad) throw new Error("Falta la identidad");

    // E04-7 defense in depth BEFORE DB queries: Calidad/Admin cannot toggle `propuestaEsUltimaEdicion`.
    const rawBody = request.body as Record<string, unknown> | undefined;
    if (
      rawBody &&
      typeof rawBody === "object" &&
      "propuestaEsUltimaEdicion" in rawBody &&
      rawBody.propuestaEsUltimaEdicion !== undefined &&
      request.identidad.rol !== "tecnico"
    ) {
      return reply.code(403).send({ error: ULTIMA_MARCA_SOLO_TECNICO });
    }

    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsEdicionSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }
    const parsed = actualizarEdicionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: primerErrorZod(parsed.error) });
    }

    const res = await actualizarEdicionDb(
      db,
      request.identidad,
      params.data.id,
      params.data.idEdicion,
      parsed.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.patch(
    "/api/gestiones/:id/ediciones/:idEdicion/ultima-publicacion",
    async (request, reply) => {
      if (rechazarSiVerComo(request, reply)) return;
      if (!request.identidad) throw new Error("Falta la identidad");
      if (request.identidad.rol !== "tecnico") {
        return reply.code(403).send({ error: ULTIMA_MARCA_SOLO_TECNICO });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });

      const params = paramsEdicionSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto o edición no es válido." });
      }
      const parsed = marcarUltimaPublicacionBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: primerErrorZod(parsed.error) });
      }

      const res = await marcarUltimaPublicacionDb(
        db,
        request.identidad,
        params.data.id,
        params.data.idEdicion,
        parsed.data.propuestaEsUltimaEdicion,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  app.post("/api/gestiones/:id/ediciones/:idEdicion/reabrir", async (request, reply) => {
    if (rechazarSiVerComo(request, reply)) return;
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD_REABRIR });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const params = paramsEdicionSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }

    const res = await reabrirEdicionDb(
      db,
      request.identidad,
      params.data.id,
      params.data.idEdicion,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/gestiones/:id/ediciones/:idEdicion", async (request, reply) => {
    if (rechazarSiVerComo(request, reply)) return;
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD_ELIMINAR_EDICION });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const params = paramsEdicionSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o edición no es válido." });
    }

    const res = await eliminarEdicionDb(
      db,
      request.identidad,
      params.data.id,
      params.data.idEdicion,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
