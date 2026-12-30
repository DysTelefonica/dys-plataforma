import { ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql } from "kysely";
import { z } from "zod";
import {
  type AnexoEliminadoResponse,
  type AnexoMutadoResponse,
  guardarNotasCalidadBodySchema,
  type InformePublicabilidad,
  type PublicacionContextoResponse,
  type PublicacionMutadaResponse,
  rechazarPublicacionBodySchema,
  type SincronizarSuministradoresResponse,
  type SuministradorPublicacion,
} from "../shared/anexos-publicacion.js";
import { SUPLANTACION } from "../shared/me.js";
import {
  booleanoDeFormulario,
  type CarpetaAnexos,
  claveAnexoSegura,
  ficheroDeFormulario,
  SIN_ALMACEN_ANEXOS,
} from "./almacen-anexos.js";
import {
  borrarFicheroSiNoCompartido,
  guardarFicheroSeguro,
  listarNombresArchivoProyecto,
  mapearErrorAlmacen,
  mapearFilaAnexo,
} from "./anexos-escritura.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { esSi, fechaHoraIso, fechaIso } from "./publicabilidad.js";
import {
  calcularDiferenciaSuministradores,
  clasificarEventoLogPublicacion,
  construirNombreArchivoAnexo,
  evaluarInformePublicabilidad,
  resolverEstadoPropuesta,
  resolverFirmantesEdicion,
  tituloEvidenciaSuministrador,
  tituloEvidenciaUte,
  validarNombreArchivoSubida,
} from "./publicacion-logica.js";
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
export const ERROR_SUPLANTACION_PUBLICACION =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar la publicación ni sus evidencias.";
export const ERROR_SOLO_CALIDAD_PUBLICACION =
  "Solo los perfiles de Calidad y Administrador pueden rechazar propuestas o editar notas de Calidad.";
const ERROR_NO_GUARDADO =
  "No se ha podido guardar el fichero de evidencia. No se ha cambiado nada.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const paramsSuministradorSchema = z.object({
  id: z.coerce.number().int().positive(),
  idRegistro: z.coerce.number().int().positive(),
});

const queryPublicacionSchema = z.object({
  edicionId: z.coerce.number().int().positive().optional(),
});

function obtenerIdentidadEscrituraPublicacion(
  request: FastifyRequest,
  reply: FastifyReply,
  soloCalidad = false,
): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_PUBLICACION, codigo: SUPLANTACION });
    return null;
  }
  if (soloCalidad && !esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: ERROR_SOLO_CALIDAD_PUBLICACION });
    return null;
  }
  return request.identidad;
}

async function listarSuministradoresEdicionDetalle(
  db: Kysely<Database>,
  idEdicion: number,
): Promise<SuministradorPublicacion[]> {
  const filas = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores as pes")
    .leftJoin(
      "expedientes_legacy.tbsuministradores as s",
      "s.idsuministrador",
      "pes.idsuministrador",
    )
    .leftJoin("gestion_riesgos_legacy.tbanexos as a", "a.idanexo", "pes.idanexo")
    .select([
      "pes.id",
      "pes.idedicion",
      "pes.idsuministrador",
      "pes.idanexo",
      "s.nombre",
      "s.cif",
      "a.titulo as anexotitulo",
      "a.nombrearchivo as anexoarchivo",
    ])
    .where("pes.idedicion", "=", idEdicion)
    .orderBy("s.nombre", "asc")
    .orderBy("pes.id", "asc")
    .execute();

  return filas.map((s) => ({
    id: s.id,
    idEdicion: s.idedicion ?? idEdicion,
    idSuministrador: s.idsuministrador,
    nombre: s.nombre?.trim() || `Suministrador #${s.idsuministrador}`,
    cif: s.cif ?? null,
    idAnexo: s.idanexo,
    anexoTitulo: s.anexotitulo ?? null,
    anexoArchivo: s.anexoarchivo ?? null,
  }));
}

/** Loads all data required to evaluate live `EdicionPublicableSegunCierre` for one edition. */
export async function evaluarPublicabilidadEnBd(
  db: Kysely<Database>,
  proyecto: ProyectoRow,
  edicion: EdicionRow,
): Promise<{
  informe: InformePublicabilidad;
  anexoUte: ReturnType<typeof mapearFilaAnexo> | null;
  suministradores: SuministradorPublicacion[];
}> {
  const [riesgos, anexosEdicion, suministradores] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .where("idedicion", "=", edicion.idedicion)
      .orderBy("priorizacion", "asc")
      .orderBy("codigoriesgo", "asc")
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbanexos")
      .selectAll()
      .where("idedicion", "=", edicion.idedicion)
      .orderBy("fechaanexo", "desc")
      .orderBy("idanexo", "desc")
      .execute(),
    listarSuministradoresEdicionDetalle(db, edicion.idedicion),
  ]);

  const idsRiesgos = riesgos.map((r) => r.idriesgo);
  const [planesPm, planesPc] =
    idsRiesgos.length > 0
      ? await Promise.all([
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
            .select(["idmitigacion", "idriesgo"])
            .where("idriesgo", "in", idsRiesgos)
            .execute(),
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
            .select(["idcontingencia", "idriesgo"])
            .where("idriesgo", "in", idsRiesgos)
            .execute(),
        ])
      : [[], []];

  const idsPm = planesPm.map((p) => p.idmitigacion);
  const idsPc = planesPc.map((p) => p.idcontingencia);

  const [accionesPm, accionesPc] = await Promise.all([
    idsPm.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .select(["idmitigacion"])
          .where("idmitigacion", "in", idsPm)
          .execute()
      : Promise.resolve([]),
    idsPc.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .select(["idcontingencia"])
          .where("idcontingencia", "in", idsPc)
          .execute()
      : Promise.resolve([]),
  ]);

  const cuentaPm = new Map<number, number>();
  for (const a of accionesPm) cuentaPm.set(a.idmitigacion, (cuentaPm.get(a.idmitigacion) ?? 0) + 1);
  const cuentaPc = new Map<number, number>();
  for (const a of accionesPc)
    cuentaPc.set(a.idcontingencia, (cuentaPc.get(a.idcontingencia) ?? 0) + 1);

  const pmPorRiesgo = new Map<number, { totalAcciones: number }[]>();
  for (const p of planesPm) {
    const lista = pmPorRiesgo.get(p.idriesgo) ?? [];
    lista.push({ totalAcciones: cuentaPm.get(p.idmitigacion) ?? 0 });
    pmPorRiesgo.set(p.idriesgo, lista);
  }
  const pcPorRiesgo = new Map<number, { totalAcciones: number }[]>();
  for (const p of planesPc) {
    const lista = pcPorRiesgo.get(p.idriesgo) ?? [];
    lista.push({ totalAcciones: cuentaPc.get(p.idcontingencia) ?? 0 });
    pcPorRiesgo.set(p.idriesgo, lista);
  }

  const anexoUteRow = anexosEdicion.find((a) => esSi(a.evidenciaute)) ?? null;
  const anexoUte = anexoUteRow ? mapearFilaAnexo(anexoUteRow, edicion.edicion, null) : null;

  const informe = evaluarInformePublicabilidad({
    publicada: edicion.fechapublicacion != null,
    modoCierre: edicion.propuestaesultimaedicion === -1,
    enUte: esSi(proyecto.enute),
    tieneEvidenciaUte: anexoUteRow != null,
    suministradores: suministradores.map((s) => ({
      nombre: s.nombre,
      tieneEvidencia: s.idAnexo != null,
    })),
    riesgos: riesgos.map((r) => ({
      idRiesgo: r.idriesgo,
      codigo: r.codigoriesgo,
      descripcion: r.descripcion,
      estado: r.estado,
      fecharetirado: r.fecharetirado,
      fechacerrado: r.fechacerrado,
      entidaddetecta: r.entidaddetecta,
      fechadetectado: r.fechadetectado,
      plazo: r.plazo,
      coste: r.coste,
      calidad: r.calidad,
      impactoglobal: r.impactoglobal,
      vulnerabilidad: r.vulnerabilidad,
      valoracion: r.valoracion,
      mitigacion: r.mitigacion,
      requiereplancontingencia: r.requiereplancontingencia,
      priorizacion: r.priorizacion,
      hayerrorenriesgo: r.hayerrorenriesgo,
      codriesgobiblioteca: r.codriesgobiblioteca,
      riesgopendienteretipificacion: r.riesgopendienteretipificacion,
      fechariesgoretipificado: r.fechariesgoretipificado,
      fechajustificacionaceptacionriesgo: r.fechajustificacionaceptacionriesgo,
      fechaaprobacionaceptacionporcalidad: r.fechaaprobacionaceptacionporcalidad,
      fecharechazoaceptacionporcalidad: r.fecharechazoaceptacionporcalidad,
      fechajustificacionretiroriesgo: r.fechajustificacionretiroriesgo,
      fechaaprobacionretiroporcalidad: r.fechaaprobacionretiroporcalidad,
      fecharechazoretiroporcalidad: r.fecharechazoretiroporcalidad,
      planesPm: pmPorRiesgo.get(r.idriesgo) ?? [],
      planesPc: pcPorRiesgo.get(r.idriesgo) ?? [],
    })),
  });

  return { informe, anexoUte, suministradores };
}

function respuestaEdicionMutada(edicion: EdicionRow): PublicacionMutadaResponse {
  const publicada = edicion.fechapublicacion != null;
  const fechaPreparada = fechaIso(edicion.fechapreparadaparapublicar);
  const fechaRechazo = fechaIso(edicion.propuestarechazadaporcalidadfecha);
  return {
    idEdicion: edicion.idedicion,
    edicion: edicion.edicion,
    estadoPropuesta: resolverEstadoPropuesta({
      publicada,
      fechaPreparadaParaPublicar: fechaPreparada,
      propuestaRechazadaFecha: fechaRechazo,
    }),
    fechaPreparadaParaPublicar: fechaPreparada,
    usuarioProponePublicar: edicion.usuarioproponepublicar,
    propuestaRechazadaFecha: fechaRechazo,
    propuestaRechazadaMotivo: edicion.propuestarechazadaporcalidadmotivo,
    usuarioCalidadRechazaPropuesta: edicion.usuariocalidadrechazapropuesta,
    notasCalidadParaPublicar: edicion.notascalidadparapublicar,
    propuestaEsUltimaEdicion: edicion.propuestaesultimaedicion === -1,
  };
}

async function cargarContextoPublicacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  edicionIdSolicitada: number | undefined,
  almacenDisponible: boolean,
): Promise<
  { estado: 200; datos: PublicacionContextoResponse } | { estado: 403 | 404; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  const edicion =
    edicionIdSolicitada != null
      ? ediciones.find((e) => e.idedicion === edicionIdSolicitada)
      : ultimaEdicion;

  if (!edicion) {
    return { estado: 404, error: "No se ha encontrado la edición indicada en este proyecto." };
  }

  const [pubEval, logRows, correoRows] = await Promise.all([
    evaluarPublicabilidadEnBd(db, proyecto, edicion),
    db
      .selectFrom("gestion_riesgos_legacy.tblogpublicaciones")
      .selectAll()
      .where("idedicion", "=", edicion.idedicion)
      .orderBy("fecharegistro", "desc")
      .orderBy("id", "desc")
      .execute(),
    // Strictly reads `tbproyectoedicionescorreorevision` — NEVER queries `correos_legacy`.
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectoedicionescorreorevision")
      .selectAll()
      .where("idedicion", "=", edicion.idedicion)
      .orderBy("fechacorreorevision", "desc")
      .orderBy("idenviocorreotecnico", "desc")
      .execute(),
  ]);

  const publicada = edicion.fechapublicacion != null;
  const esEstaActiva = esEdicionActiva && ultimaEdicion?.idedicion === edicion.idedicion;
  const enUte = esSi(proyecto.enute);
  const firmantes = resolverFirmantesEdicion({
    publicada,
    edicion: {
      elaborado: edicion.elaborado,
      revisado: edicion.revisado,
      aprobado: edicion.aprobado,
    },
    proyecto: {
      elaborado: proyecto.elaborado,
      revisado: proyecto.revisado,
      aprobado: proyecto.aprobado,
    },
  });

  const fechaPreparada = fechaIso(edicion.fechapreparadaparapublicar);
  const fechaRechazo = fechaIso(edicion.propuestarechazadaporcalidadfecha);
  const pendientesSum = pubEval.suministradores.filter((s) => s.idAnexo == null).length;

  return {
    estado: 200,
    datos: {
      proyecto: {
        idProyecto: proyecto.idproyecto,
        proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
        codigoDocumento: proyecto.codigodocumento,
        juridica: proyecto.juridica,
        cliente: proyecto.cliente,
        responsableCalidad: proyecto.nombreusuariocalidad,
        enUte,
        cerrado: proyecto.fechacierre != null,
        fechaPrevistaCierre: fechaIso(proyecto.fechaprevistacierre),
        fechaCierre: fechaIso(proyecto.fechacierre),
        correoRac: proyecto.correorac,
      },
      ediciones: ediciones.map((e) => ({
        idEdicion: e.idedicion,
        edicion: e.edicion,
        fechaEdicion: fechaIso(e.fechaedicion),
        fechaPublicacion: fechaIso(e.fechapublicacion),
        publicada: e.fechapublicacion != null,
      })),
      edicion: {
        idEdicion: edicion.idedicion,
        edicion: edicion.edicion,
        publicada,
        esEdicionActiva: esEstaActiva,
        estadoPropuesta: resolverEstadoPropuesta({
          publicada,
          fechaPreparadaParaPublicar: fechaPreparada,
          propuestaRechazadaFecha: fechaRechazo,
        }),
        fechaEdicion: fechaIso(edicion.fechaedicion),
        fechaPublicacion: fechaIso(edicion.fechapublicacion),
        fechaMaxProximaPublicacion: fechaIso(
          edicion.fechamaxproximapublicacion ?? proyecto.fechamaxproximapublicacion,
        ),
        elaborado: firmantes.elaborado,
        revisado: firmantes.revisado,
        aprobado: firmantes.aprobado,
        entregadoACliente: esSi(edicion.entregadoaclienteorac),
        comentarios: edicion.comentarios,
        nombreArchivoInforme: edicion.nombrearchivoinforme,
        propuestaEsUltimaEdicion: edicion.propuestaesultimaedicion === -1,
        fechaPreparadaParaPublicar: fechaPreparada,
        usuarioProponePublicar: edicion.usuarioproponepublicar,
        propuestaRechazadaFecha: fechaRechazo,
        propuestaRechazadaMotivo: edicion.propuestarechazadaporcalidadmotivo,
        usuarioCalidadRechazaPropuesta: edicion.usuariocalidadrechazapropuesta,
        notasCalidadParaPublicar: edicion.notascalidadparapublicar,
        fechaUltimoCambio: fechaHoraIso(edicion.fechaultimocambio),
        usuarioUltimoCambio: edicion.usuarioultimocambio,
      },
      evidenciaUte: {
        requerida: enUte,
        cumplida: !enUte || pubEval.anexoUte != null,
        anexo: pubEval.anexoUte,
      },
      suministradores: {
        requerida: pubEval.suministradores.length > 0,
        cumplida: pendientesSum === 0,
        total: pubEval.suministradores.length,
        pendientes: pendientesSum,
        elementos: pubEval.suministradores,
      },
      informePublicabilidad: pubEval.informe,
      historialPublicaciones: logRows.map((l) => ({
        id: l.id,
        idEdicion: l.idedicion,
        tipoEvento: clasificarEventoLogPublicacion(l),
        fechaPreparadaParaPublicar: fechaIso(l.fechapreparadaparapublicar),
        usuarioPreparadaParaPublicar: l.usuariofechapreparadaparapublicar,
        fechaQuitarPropuesta: fechaIso(l.fechapreparadaparapublicarquitar),
        usuarioQuitarPropuesta: l.usuariofechapreparadaparapublicarquitar,
        fechaPublicacion: fechaIso(l.fechapublicacion),
        usuarioPublicacion: l.usuariofechapublicacion,
        fechaRechazoCalidad: fechaIso(l.propuestarechazadaporcalidadfecha),
        motivoRechazoCalidad: l.propuestarechazadaporcalidadmotivo,
        fechaRegistro: fechaHoraIso(l.fecharegistro),
      })),
      historialCorreosRevision: correoRows.map((c) => ({
        id: c.idenviocorreotecnico,
        idEdicion: c.idedicion,
        fechaCorreoRevision: fechaHoraIso(c.fechacorreorevision),
        usuarioCalidad: c.usuariocalidad,
        idCorreo: c.idcorreo,
      })),
      almacenDisponible,
    },
  };
}

async function subirEvidenciaUteDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  form: FormData,
): Promise<
  | { estado: 201; datos: AnexoMutadoResponse }
  | {
      estado: 400 | 403 | 404 | 409 | 413 | 502 | 503;
      error: string;
      codigo?: string;
      idAnexoExistente?: number;
    }
> {
  const fichero = ficheroDeFormulario(form, "fichero");
  if (!fichero) {
    return { estado: 400, error: "Debe seleccionar el fichero del acuerdo UTE." };
  }
  if (fichero.size > carpeta.maxBytes) {
    return {
      estado: 413,
      error: `El fichero supera el tamaño máximo permitido (${Math.round(carpeta.maxBytes / 1024 / 1024)} MB).`,
    };
  }
  const archivoVal = validarNombreArchivoSubida(fichero.name);
  if (!archivoVal.ok) {
    return { estado: 400, error: archivoVal.error ?? "El nombre del fichero no es válido." };
  }
  const reemplazar = booleanoDeFormulario(form, "reemplazar");

  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (!esSi(proyecto.enute)) {
    return {
      estado: 409,
      error: "El proyecto no está configurado en UTE; no procede adjuntar evidencia UTE.",
    };
  }

  const [anexosEdicion, nombresExistentes, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbanexos")
      .selectAll()
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .execute(),
    listarNombresArchivoProyecto(
      db,
      idProyecto,
      ediciones.map((e) => e.idedicion),
    ),
    resolverUsuarioRed(db, identidad),
  ]);

  const previaUte = anexosEdicion.find((a) => esSi(a.evidenciaute)) ?? null;
  if (previaUte && !reemplazar) {
    return {
      estado: 409,
      error:
        "Ya existe un anexo de evidencia UTE en esta edición. Confirme si desea reemplazarlo por el nuevo fichero.",
      codigo: "EVIDENCIA_UTE_EXISTENTE",
      idAnexoExistente: previaUte.idanexo,
    };
  }

  const titulo = tituloEvidenciaUte(ultimaEdicion.edicion);
  const nombreArchivo = construirNombreArchivoAnexo({
    ambito: "edicion",
    idProyecto,
    edicion: ultimaEdicion.edicion,
    extension: archivoVal.extension,
    nombresExistentes,
  });

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  let ficheroEscrito = false;

  try {
    await guardarFicheroSeguro(carpeta, nombreArchivo, fichero);
    ficheroEscrito = true;

    const insertado = await db.transaction().execute(async (trx) => {
      if (previaUte) {
        await trx
          .updateTable("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
          .set({ idanexo: null })
          .where("idanexo", "=", previaUte.idanexo)
          .execute();
        await trx
          .deleteFrom("gestion_riesgos_legacy.tbanexos")
          .where("idanexo", "=", previaUte.idanexo)
          .execute();
      }

      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbanexos")
        .values({
          idproyecto: idProyecto,
          idedicion: ultimaEdicion.idedicion,
          idriesgo: null,
          fechaanexo: parsearFechaLocal(hoyIso),
          titulo,
          nombrearchivo: nombreArchivo,
          evidenciaute: "Sí",
          evidenciasuministrador: "No",
          idaccionmitigacion: null,
          idaccioncontingencia: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await registrarActualizacionEdicionTrx(trx, {
        proyecto,
        ediciones,
        edicionActiva: ultimaEdicion,
        usuarioRed,
        ahora,
        hoyIso,
      });

      return row;
    });

    if (previaUte?.nombrearchivo) {
      await borrarFicheroSiNoCompartido(db, carpeta, log, previaUte.nombrearchivo);
    }

    return {
      estado: 201,
      datos: {
        anexo: mapearFilaAnexo(insertado, ultimaEdicion.edicion, null),
        reemplazadoId: previaUte?.idanexo ?? null,
      },
    };
  } catch (error) {
    if (ficheroEscrito) {
      await carpeta.almacen.borrar(claveAnexoSegura(nombreArchivo)).catch(() => undefined);
    }
    if (error instanceof ErrorAlmacenAnexos) {
      return mapearErrorAlmacen(error, log, ERROR_NO_GUARDADO);
    }
    throw error;
  }
}

/** Lists supplier IDs eligible for the project expediente (consortium-proper parent suppliers). */
export async function listarSuministradoresElegibles(
  db: Kysely<Database>,
  idExpediente: number | null,
): Promise<number[]> {
  if (idExpediente == null || idExpediente <= 0) return [];
  const filas = await db
    .selectFrom("expedientes_legacy.tbexpedientessuministradores as hijo")
    .innerJoin(
      "expedientes_legacy.tbexpedientessuministradores as padre",
      "padre.idexpedientesuministrador",
      "hijo.idpadre",
    )
    .innerJoin(
      "expedientes_legacy.tbsuministradores as sp",
      "sp.idsuministrador",
      "padre.idsuministrador",
    )
    .select("hijo.idsuministrador")
    .distinct()
    .where("hijo.idexpediente", "=", idExpediente)
    .where(sql<boolean>`lower(trim(coalesce(sp.consorciopropio, ''))) IN ('sí', 'si', 's')`)
    .execute();
  return filas.map((f) => f.idsuministrador);
}

async function sincronizarSuministradoresDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<
  | { estado: 200; datos: SincronizarSuministradoresResponse }
  | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const idExpediente =
    proyecto.idexpediente != null && proyecto.idexpediente > 0 ? proyecto.idexpediente : null;

  const [existentes, elegibles, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
      .select(["id", "idsuministrador"])
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .execute(),
    listarSuministradoresElegibles(db, idExpediente),
    resolverUsuarioRed(db, identidad),
  ]);

  const diff = calcularDiferenciaSuministradores(
    existentes.map((e) => ({ id: e.id, idSuministrador: e.idsuministrador })),
    elegibles,
  );

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  if (diff.aInsertar.length > 0 || diff.aEliminarIds.length > 0) {
    await db.transaction().execute(async (trx) => {
      if (diff.aEliminarIds.length > 0) {
        await trx
          .deleteFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
          .where("id", "in", diff.aEliminarIds)
          .execute();
      }
      for (const idSum of diff.aInsertar) {
        await trx
          .insertInto("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
          .values({
            idedicion: ultimaEdicion.idedicion,
            idsuministrador: idSum,
            idanexo: null,
          })
          .execute();
      }
      await registrarActualizacionEdicionTrx(trx, {
        proyecto,
        ediciones,
        edicionActiva: ultimaEdicion,
        usuarioRed,
        ahora,
        hoyIso,
      });
    });
  }

  const suministradores = await listarSuministradoresEdicionDetalle(db, ultimaEdicion.idedicion);

  return {
    estado: 200,
    datos: {
      idEdicion: ultimaEdicion.idedicion,
      insertados: diff.aInsertar.length,
      eliminados: diff.aEliminarIds.length,
      suministradores,
    },
  };
}

async function subirEvidenciaSuministradorDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  idRegistro: number,
  form: FormData,
): Promise<
  | { estado: 201; datos: AnexoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409 | 413 | 502 | 503; error: string }
> {
  const fichero = ficheroDeFormulario(form, "fichero");
  if (!fichero) {
    return { estado: 400, error: "Debe seleccionar el fichero de evidencia del suministrador." };
  }
  if (fichero.size > carpeta.maxBytes) {
    return {
      estado: 413,
      error: `El fichero supera el tamaño máximo permitido (${Math.round(carpeta.maxBytes / 1024 / 1024)} MB).`,
    };
  }
  const archivoVal = validarNombreArchivoSubida(fichero.name);
  if (!archivoVal.ok) {
    return { estado: 400, error: archivoVal.error ?? "El nombre del fichero no es válido." };
  }

  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const [registro, nombresExistentes, usuarioRed] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores as pes")
      .leftJoin(
        "expedientes_legacy.tbsuministradores as s",
        "s.idsuministrador",
        "pes.idsuministrador",
      )
      .leftJoin("gestion_riesgos_legacy.tbanexos as a", "a.idanexo", "pes.idanexo")
      .select([
        "pes.id",
        "pes.idedicion",
        "pes.idsuministrador",
        "pes.idanexo",
        "s.nombre",
        "a.nombrearchivo as archivoanterior",
      ])
      .where("pes.id", "=", idRegistro)
      .executeTakeFirst(),
    listarNombresArchivoProyecto(
      db,
      idProyecto,
      ediciones.map((e) => e.idedicion),
    ),
    resolverUsuarioRed(db, identidad),
  ]);

  if (!registro || registro.idedicion !== ultimaEdicion.idedicion) {
    return {
      estado: 404,
      error: "No se ha encontrado el suministrador indicado en la edición activa.",
    };
  }

  const nombreSum = registro.nombre?.trim() || `Suministrador #${registro.idsuministrador}`;
  const titulo = tituloEvidenciaSuministrador(ultimaEdicion.edicion, nombreSum);
  const nombreArchivo = construirNombreArchivoAnexo({
    ambito: "edicion",
    idProyecto,
    edicion: ultimaEdicion.edicion,
    extension: archivoVal.extension,
    nombresExistentes,
  });

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  let ficheroEscrito = false;

  try {
    await guardarFicheroSeguro(carpeta, nombreArchivo, fichero);
    ficheroEscrito = true;

    const insertado = await db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto("gestion_riesgos_legacy.tbanexos")
        .values({
          idproyecto: idProyecto,
          idedicion: ultimaEdicion.idedicion,
          idriesgo: null,
          fechaanexo: parsearFechaLocal(hoyIso),
          titulo,
          nombrearchivo: nombreArchivo,
          evidenciaute: "No",
          evidenciasuministrador: "Sí",
          idaccionmitigacion: null,
          idaccioncontingencia: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await trx
        .updateTable("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
        .set({ idanexo: row.idanexo })
        .where("id", "=", idRegistro)
        .execute();

      if (registro.idanexo != null) {
        await trx
          .deleteFrom("gestion_riesgos_legacy.tbanexos")
          .where("idanexo", "=", registro.idanexo)
          .execute();
      }

      await registrarActualizacionEdicionTrx(trx, {
        proyecto,
        ediciones,
        edicionActiva: ultimaEdicion,
        usuarioRed,
        ahora,
        hoyIso,
      });

      return row;
    });

    if (registro.archivoanterior) {
      await borrarFicheroSiNoCompartido(db, carpeta, log, registro.archivoanterior);
    }

    return {
      estado: 201,
      datos: {
        anexo: mapearFilaAnexo(insertado, ultimaEdicion.edicion, null),
        reemplazadoId: registro.idanexo,
      },
    };
  } catch (error) {
    if (ficheroEscrito) {
      await carpeta.almacen.borrar(claveAnexoSegura(nombreArchivo)).catch(() => undefined);
    }
    if (error instanceof ErrorAlmacenAnexos) {
      return mapearErrorAlmacen(error, log, ERROR_NO_GUARDADO);
    }
    throw error;
  }
}

async function eliminarEvidenciaSuministradorDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos | undefined,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  idRegistro: number,
): Promise<
  { estado: 200; datos: AnexoEliminadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const registro = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores as pes")
    .leftJoin("gestion_riesgos_legacy.tbanexos as a", "a.idanexo", "pes.idanexo")
    .select(["pes.id", "pes.idedicion", "pes.idanexo", "a.nombrearchivo"])
    .where("pes.id", "=", idRegistro)
    .executeTakeFirst();

  if (!registro || registro.idedicion !== ultimaEdicion.idedicion) {
    return {
      estado: 404,
      error: "No se ha encontrado el suministrador indicado en la edición activa.",
    };
  }
  if (registro.idanexo == null) {
    return { estado: 404, error: "Este suministrador no tiene ninguna evidencia adjunta." };
  }

  const idAnexoEliminar = registro.idanexo;
  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
      .set({ idanexo: null })
      .where("id", "=", idRegistro)
      .execute();

    await trx
      .deleteFrom("gestion_riesgos_legacy.tbanexos")
      .where("idanexo", "=", idAnexoEliminar)
      .execute();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });
  });

  await borrarFicheroSiNoCompartido(db, carpeta, log, registro.nombrearchivo);

  return {
    estado: 200,
    datos: { eliminado: true, idAnexo: idAnexoEliminar },
  };
}

async function proponerPublicacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<
  | { estado: 200; datos: PublicacionMutadaResponse }
  | {
      estado: 403 | 404 | 409;
      error: string;
      errores?: string[];
      informePublicabilidad?: InformePublicabilidad;
    }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  // Evaluate live `EdicionPublicableSegunCierre` using stored `propuestaesultimaedicion`.
  const { informe } = await evaluarPublicabilidadEnBd(db, proyecto, ultimaEdicion);
  if (!informe.publicable) {
    return {
      estado: 409,
      error:
        "La edición no cumple todos los requisitos de publicabilidad. Corrija los bloqueos pendientes antes de proponer la publicación.",
      errores: informe.errores,
      informePublicabilidad: informe,
    };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const hoyDate = parsearFechaLocal(hoyIso);

  const actualizada = await db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        fechapreparadaparapublicar: hoyDate,
        propuestarechazadaporcalidadfecha: null,
        propuestarechazadaporcalidadmotivo: null,
        usuarioproponepublicar: identidad.nombre,
        fechaultimocambio: ahora,
        usuarioultimocambio: usuarioRed,
      })
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .returningAll()
      .executeTakeFirstOrThrow();

    await trx
      .insertInto("gestion_riesgos_legacy.tblogpublicaciones")
      .values({
        idedicion: ultimaEdicion.idedicion,
        fechapreparadaparapublicar: hoyDate,
        usuariofechapreparadaparapublicar: identidad.nombre,
        fechapreparadaparapublicarquitar: null,
        usuariofechapreparadaparapublicarquitar: null,
        fechapublicacion: null,
        usuariofechapublicacion: null,
        propuestarechazadaporcalidadfecha: null,
        propuestarechazadaporcalidadmotivo: null,
        fecharegistro: ahora,
      })
      .execute();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return row;
  });

  return { estado: 200, datos: respuestaEdicionMutada(actualizada) };
}

async function quitarPropuestaPublicacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<
  { estado: 200; datos: PublicacionMutadaResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (ultimaEdicion.fechapreparadaparapublicar == null) {
    return {
      estado: 409,
      error: "La edición no tiene actualmente ninguna propuesta de publicación pendiente.",
    };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const hoyDate = parsearFechaLocal(hoyIso);

  const actualizada = await db.transaction().execute(async (trx) => {
    // Preserves `propuestaesultimaedicion` untouched.
    const row = await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        fechapreparadaparapublicar: null,
        usuarioproponepublicar: null,
        fechaultimocambio: ahora,
        usuarioultimocambio: usuarioRed,
      })
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .returningAll()
      .executeTakeFirstOrThrow();

    await trx
      .insertInto("gestion_riesgos_legacy.tblogpublicaciones")
      .values({
        idedicion: ultimaEdicion.idedicion,
        fechapreparadaparapublicar: null,
        usuariofechapreparadaparapublicar: null,
        fechapreparadaparapublicarquitar: hoyDate,
        usuariofechapreparadaparapublicarquitar: identidad.nombre,
        fechapublicacion: null,
        usuariofechapublicacion: null,
        propuestarechazadaporcalidadfecha: null,
        propuestarechazadaporcalidadmotivo: null,
        fecharegistro: ahora,
      })
      .execute();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return row;
  });

  return { estado: 200, datos: respuestaEdicionMutada(actualizada) };
}

async function rechazarPropuestaPublicacionDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  motivo: string,
): Promise<
  { estado: 200; datos: PublicacionMutadaResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }
  if (ultimaEdicion.fechapreparadaparapublicar == null) {
    return {
      estado: 409,
      error: "No existe ninguna propuesta de publicación pendiente para rechazar.",
    };
  }

  const usuarioRed = await resolverUsuarioRed(db, identidad);
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const hoyDate = parsearFechaLocal(hoyIso);

  const actualizada = await db.transaction().execute(async (trx) => {
    // Atomic rejection: clears `fechapreparadaparapublicar`, records rejection & keeps `propuestaesultimaedicion`.
    const row = await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({
        propuestarechazadaporcalidadfecha: hoyDate,
        propuestarechazadaporcalidadmotivo: motivo,
        usuariocalidadrechazapropuesta: identidad.nombre,
        fechapreparadaparapublicar: null,
        fechaultimocambio: ahora,
        usuarioultimocambio: usuarioRed,
      })
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .returningAll()
      .executeTakeFirstOrThrow();

    await trx
      .insertInto("gestion_riesgos_legacy.tblogpublicaciones")
      .values({
        idedicion: ultimaEdicion.idedicion,
        fechapreparadaparapublicar: null,
        usuariofechapreparadaparapublicar: null,
        fechapreparadaparapublicarquitar: null,
        usuariofechapreparadaparapublicarquitar: null,
        fechapublicacion: null,
        usuariofechapublicacion: null,
        propuestarechazadaporcalidadfecha: hoyDate,
        propuestarechazadaporcalidadmotivo: motivo,
        fecharegistro: ahora,
      })
      .execute();

    await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return row;
  });

  return { estado: 200, datos: respuestaEdicionMutada(actualizada) };
}

async function guardarNotasCalidadDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  notas: string | null,
): Promise<
  { estado: 200; datos: PublicacionMutadaResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { ultimaEdicion, esEdicionActiva } = ctx;
  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const actualizada = await db
    .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
    .set({ notascalidadparapublicar: notas })
    .where("idedicion", "=", ultimaEdicion.idedicion)
    .returningAll()
    .executeTakeFirstOrThrow();

  return { estado: 200, datos: respuestaEdicionMutada(actualizada) };
}

export function registrarRutasPublicacion(
  app: FastifyInstance,
  db?: Kysely<Database>,
  carpeta?: CarpetaAnexos,
): void {
  app.get("/api/gestiones/:id/publicacion", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsProyectoSchema.safeParse(request.params);
    const query = queryPublicacionSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de edición no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await cargarContextoPublicacionDb(
      db,
      request.identidad,
      params.data.id,
      query.data.edicionId,
      carpeta !== undefined,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post("/api/gestiones/:id/publicacion/evidencia-ute", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!carpeta) return reply.code(503).send({ error: SIN_ALMACEN_ANEXOS });
    if (!(request.body instanceof FormData)) {
      return reply
        .code(400)
        .send({ error: "Debe enviar la evidencia UTE como formulario multipart/form-data." });
    }
    const res = await subirEvidenciaUteDb(
      db,
      carpeta,
      request.log,
      identidad,
      params.data.id,
      request.body,
    );
    if (res.estado !== 201) {
      return reply.code(res.estado).send({
        error: res.error,
        ...(res.codigo ? { codigo: res.codigo } : {}),
        ...(res.idAnexoExistente != null ? { idAnexoExistente: res.idAnexoExistente } : {}),
      });
    }
    return reply.code(201).send(res.datos);
  });

  app.post("/api/gestiones/:id/publicacion/suministradores/sincronizar", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await sincronizarSuministradoresDb(db, identidad, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post(
    "/api/gestiones/:id/publicacion/suministradores/:idRegistro/evidencia",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
      if (!identidad) return;
      const params = paramsSuministradorSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto o de suministrador no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      if (!carpeta) return reply.code(503).send({ error: SIN_ALMACEN_ANEXOS });
      if (!(request.body instanceof FormData)) {
        return reply.code(400).send({
          error: "Debe enviar la evidencia del suministrador como formulario multipart/form-data.",
        });
      }
      const res = await subirEvidenciaSuministradorDb(
        db,
        carpeta,
        request.log,
        identidad,
        params.data.id,
        params.data.idRegistro,
        request.body,
      );
      if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
      return reply.code(201).send(res.datos);
    },
  );

  app.delete(
    "/api/gestiones/:id/publicacion/suministradores/:idRegistro/evidencia",
    async (request, reply) => {
      const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
      if (!identidad) return;
      const params = paramsSuministradorSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .code(400)
          .send({ error: "El identificador de proyecto o de suministrador no es válido." });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });

      const res = await eliminarEvidenciaSuministradorDb(
        db,
        carpeta,
        request.log,
        identidad,
        params.data.id,
        params.data.idRegistro,
      );
      if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
      return res.datos;
    },
  );

  app.post("/api/gestiones/:id/publicacion/proponer", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await proponerPublicacionDb(db, identidad, params.data.id);
    if (res.estado !== 200) {
      return reply.code(res.estado).send({
        error: res.error,
        ...(res.errores ? { errores: res.errores } : {}),
        ...(res.informePublicabilidad ? { informePublicabilidad: res.informePublicabilidad } : {}),
      });
    }
    return res.datos;
  });

  app.post("/api/gestiones/:id/publicacion/quitar-propuesta", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await quitarPropuestaPublicacionDb(db, identidad, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post("/api/gestiones/:id/publicacion/rechazar", async (request, reply) => {
    // Calidad/Admin ONLY (403 for técnico BEFORE DB queries).
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply, true);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const body = rechazarPublicacionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await rechazarPropuestaPublicacionDb(
      db,
      identidad,
      params.data.id,
      body.data.motivo,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.put("/api/gestiones/:id/publicacion/notas", async (request, reply) => {
    // Calidad/Admin ONLY (403 for técnico BEFORE DB queries).
    const identidad = obtenerIdentidadEscrituraPublicacion(request, reply, true);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const body = guardarNotasCalidadBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });

    const res = await guardarNotasCalidadDb(db, identidad, params.data.id, body.data.notas);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
