/**
 * Phase 5B (`GR-115`): Calidad executes the publication of an edition.
 * Reproduces the legacy publication writes (single atomic web transaction):
 * - `Funciones Generales.bas:5285-5496` (`Publicar`)
 * - `Edicion.cls:2507-2660` (reverse rows and action closing in closing mode)
 * - `Edicion.cls:2368-2410` (`CerrarRiesgos`: calculated risk state)
 * - `Edicion.cls:3747-3797` (`Cerrar`: risks not retired/accepted become `Cerrado`)
 * - `Edicion.cls:3022-3132` (`Registrar`: published edition fields)
 * - `Funciones Generales.bas:4009-4602` (next edition copy + suppliers sync)
 * - `Proyecto.cls:3705-3727` (`Cerrar`)
 * - `PublicacionLog.cls:67-131` (publication log row)
 * - `Variables Globales.bas:517-534` (persistence cleanup)
 *
 * Pending for Phase 6B: publication email delivery (`correos_legacy` and `@dys/correos` are not touched here).
 */

import { Readable } from "node:stream";
import { ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyBaseLogger } from "fastify";
import type { Kysely, Selectable } from "kysely";
import type {
  InformePublicabilidad,
  PublicarEdicionResponse,
} from "../shared/anexos-publicacion.js";
import { type CarpetaAnexos, claveAnexoSegura } from "./almacen-anexos.js";
import { mapearErrorAlmacen } from "./anexos-escritura.js";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";
import { fechaHoraIso, fechaIso } from "./publicabilidad.js";
import {
  evaluarPublicabilidadEnBd,
  listarSuministradoresElegibles,
} from "./publicacion-escritura.js";
import {
  construirInformePublicacionHtml,
  type DatosInformePublicacion,
  type PlanInformePublicacion,
} from "./publicacion-informe.js";
import {
  calcularEstadoRiesgoPublicacion,
  calcularFechaMaxProximaPublicacionSiguiente,
  construirNombreArchivoInformePublicacion,
  debeCopiarPriorizacion,
  type EstadoRiesgoCalculadoTexto,
  esModoCierre,
  fechaMaximaProximaPublicacionEdicion,
  MENSAJE_EDICION_NO_PUBLICABLE,
  mesesAvisoEntreEdiciones,
  motivoEdicionNoRegistrable,
  priorizacionesHeredadas,
  resolverUltimaEdicionPublicada,
  tieneAlgunaFechaAccion,
  validarMarcaUltimaEdicion,
} from "./publicacion-publicar-logica.js";
import {
  cargarContextoAutorizado,
  type EdicionRow,
  ERROR_EDICION_NO_ACTIVA,
  type ProyectoRow,
  parsearFechaLocal,
} from "./riesgos-escritura.js";

type RiesgoRow = Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>;
type PlanPmRow = Selectable<Database["gestion_riesgos_legacy.tbriesgosplanmitigacionppal"]>;
type AccionPmRow = Selectable<Database["gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle"]>;
type PlanPcRow = Selectable<Database["gestion_riesgos_legacy.tbriesgosplancontingenciappal"]>;
type AccionPcRow = Selectable<Database["gestion_riesgos_legacy.tbriesgosplancontingenciadetalle"]>;

export const ERROR_INFORME_NO_GUARDADO =
  "No se ha podido guardar el informe de publicación. No se ha cambiado nada.";

export type ResultadoPublicar =
  | { estado: 200; datos: PublicarEdicionResponse }
  | {
      estado: 400 | 403 | 404 | 409 | 413 | 502 | 503;
      error: string;
      errores?: string[];
      informePublicabilidad?: InformePublicabilidad;
    };

type DatosEdicion = {
  riesgos: RiesgoRow[];
  planesPm: PlanPmRow[];
  accionesPm: AccionPmRow[];
  planesPc: PlanPcRow[];
  accionesPc: AccionPcRow[];
};

async function cargarDatosEdicion(trx: Kysely<Database>, idEdicion: number): Promise<DatosEdicion> {
  const riesgos = await trx
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .selectAll()
    .where("idedicion", "=", idEdicion)
    .orderBy("idriesgo", "asc")
    .execute();

  const idsRiesgos = riesgos.map((r) => r.idriesgo);
  const [planesPm, planesPc] =
    idsRiesgos.length > 0
      ? await Promise.all([
          trx
            .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
            .selectAll()
            .where("idriesgo", "in", idsRiesgos)
            .orderBy("idmitigacion", "asc")
            .execute(),
          trx
            .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
            .selectAll()
            .where("idriesgo", "in", idsRiesgos)
            .orderBy("idcontingencia", "asc")
            .execute(),
        ])
      : [[], []];

  const idsPm = planesPm.map((p) => p.idmitigacion);
  const idsPc = planesPc.map((p) => p.idcontingencia);
  const [accionesPm, accionesPc] = await Promise.all([
    idsPm.length > 0
      ? trx
          .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .selectAll()
          .where("idmitigacion", "in", idsPm)
          .orderBy("idaccionmitigacion", "asc")
          .execute()
      : Promise.resolve([]),
    idsPc.length > 0
      ? trx
          .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .selectAll()
          .where("idcontingencia", "in", idsPc)
          .orderBy("idaccioncontingencia", "asc")
          .execute()
      : Promise.resolve([]),
  ]);

  return { riesgos, planesPm, accionesPm, planesPc, accionesPc };
}

function accionesDePlanPm(datos: DatosEdicion, idMitigacion: number): AccionPmRow[] {
  return datos.accionesPm.filter((a) => a.idmitigacion === idMitigacion);
}

function accionesDePlanPc(datos: DatosEdicion, idContingencia: number): AccionPcRow[] {
  return datos.accionesPc.filter((a) => a.idcontingencia === idContingencia);
}

function planesDeRiesgoPm(datos: DatosEdicion, idRiesgo: number): PlanPmRow[] {
  return datos.planesPm.filter((p) => p.idriesgo === idRiesgo);
}

function planesDeRiesgoPc(datos: DatosEdicion, idRiesgo: number): PlanPcRow[] {
  return datos.planesPc.filter((p) => p.idriesgo === idRiesgo);
}

function calcularEstadosEdicion(
  datos: DatosEdicion,
  proyecto: ProyectoRow,
  edicion: EdicionRow,
  idUltimaEdicionPublicada: number | null,
  cierreAcciones: { aplicar: boolean; hoyIso: string },
): Map<number, EstadoRiesgoCalculadoTexto> {
  const estados = new Map<number, EstadoRiesgoCalculadoTexto>();
  for (const riesgo of datos.riesgos) {
    const planesPm = planesDeRiesgoPm(datos, riesgo.idriesgo).map((plan) => ({
      acciones: accionesDePlanPm(datos, plan.idmitigacion).map((a) => ({
        fechaInicio: fechaIso(a.fechainicio),
        fechaFinPrevista: fechaIso(a.fechafinprevista),
        fechaFinReal: fechaFinRealEfectiva(a, cierreAcciones),
      })),
    }));
    estados.set(
      riesgo.idriesgo,
      calcularEstadoRiesgoPublicacion({
        mitigacion: riesgo.mitigacion,
        justificacionaceptacionriesgo: riesgo.justificacionaceptacionriesgo,
        fechaaprobacionaceptacionporcalidad: riesgo.fechaaprobacionaceptacionporcalidad,
        fecharechazoaceptacionporcalidad: riesgo.fecharechazoaceptacionporcalidad,
        fecharetirado: riesgo.fecharetirado,
        justificacionretiroriesgo: riesgo.justificacionretiroriesgo,
        fechaaprobacionretiroporcalidad: riesgo.fechaaprobacionretiroporcalidad,
        fecharechazoretiroporcalidad: riesgo.fecharechazoretiroporcalidad,
        fechamaterializado: riesgo.fechamaterializado,
        plazo: riesgo.plazo,
        coste: riesgo.coste,
        calidad: riesgo.calidad,
        impactoglobal: riesgo.impactoglobal,
        valoracion: riesgo.valoracion,
        vulnerabilidad: riesgo.vulnerabilidad,
        fechadetectado: riesgo.fechadetectado,
        entidaddetecta: riesgo.entidaddetecta,
        detectadopor: riesgo.detectadopor,
        descripcion: riesgo.descripcion,
        proyectoFechaCierre: proyecto.fechacierre,
        idEdicion: edicion.idedicion,
        idUltimaEdicionPublicada,
        planesPm,
      }),
    );
  }
  return estados;
}

function fechaFinRealEfectiva(
  accion: { fechafinprevista: Date | null; fechafinreal: Date | null },
  cierreAcciones: { aplicar: boolean; hoyIso: string },
): string | null {
  const finReal = fechaIso(accion.fechafinreal);
  if (finReal) return finReal;
  if (cierreAcciones.aplicar && fechaIso(accion.fechafinprevista)) {
    return cierreAcciones.hoyIso;
  }
  return null;
}

function construirPlanesInformePm(
  datos: DatosEdicion,
  idRiesgo: number,
  cierreAcciones: { aplicar: boolean; hoyIso: string },
): PlanInformePublicacion[] {
  return planesDeRiesgoPm(datos, idRiesgo).map((plan) => ({
    codigo: plan.codmitigacion,
    acciones: accionesDePlanPm(datos, plan.idmitigacion).map((a) => ({
      codigo: a.codaccion,
      accion: a.accion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista: fechaIso(a.fechafinprevista),
      fechaFinReal: fechaFinRealEfectiva(a, cierreAcciones),
    })),
  }));
}

function construirPlanesInformePc(
  datos: DatosEdicion,
  idRiesgo: number,
  cierreAcciones: { aplicar: boolean; hoyIso: string },
): PlanInformePublicacion[] {
  return planesDeRiesgoPc(datos, idRiesgo).map((plan) => ({
    codigo: plan.codcontingencia,
    acciones: accionesDePlanPc(datos, plan.idcontingencia).map((a) => ({
      codigo: a.codaccion,
      accion: a.accion,
      fechaInicio: fechaIso(a.fechainicio),
      fechaFinPrevista: fechaIso(a.fechafinprevista),
      fechaFinReal: fechaFinRealEfectiva(a, cierreAcciones),
    })),
  }));
}

function construirDatosInforme(
  datos: DatosEdicion,
  proyecto: ProyectoRow,
  edicion: EdicionRow,
  estadosCalculados: Map<number, EstadoRiesgoCalculadoTexto>,
  modoCierre: boolean,
  hoyIso: string,
  generadoEn: string,
): DatosInformePublicacion {
  return {
    generadoEn,
    proyecto: {
      proyecto: proyecto.proyecto,
      nombreProyecto: proyecto.nombreproyecto,
      codigoDocumento: proyecto.codigodocumento,
      juridica: proyecto.juridica,
      cliente: proyecto.cliente,
      responsableCalidad: proyecto.nombreusuariocalidad,
    },
    edicion: {
      edicion: edicion.edicion,
      fechaEdicion: fechaIso(edicion.fechaedicion),
      fechaPublicacion: hoyIso,
      elaborado: edicion.elaborado,
      revisado: edicion.revisado,
      aprobado: edicion.aprobado,
      comentarios: edicion.comentarios,
      modoCierre,
    },
    publicable: true,
    riesgos: datos.riesgos.map((r) => ({
      idRiesgo: r.idriesgo,
      codigo: r.codigoriesgo,
      descripcion: r.descripcion,
      estado: modoCierre ? (estadosCalculados.get(r.idriesgo) ?? r.estado) : r.estado,
      valoracion: r.valoracion,
      priorizacion: r.priorizacion,
      planesPm: construirPlanesInformePm(datos, r.idriesgo, {
        aplicar: modoCierre,
        hoyIso,
      }),
      planesPc: construirPlanesInformePc(datos, r.idriesgo, {
        aplicar: modoCierre,
        hoyIso,
      }),
    })),
  };
}

async function guardarInforme(
  carpeta: CarpetaAnexos,
  nombreArchivo: string,
  html: string,
): Promise<void> {
  const clave = claveAnexoSegura(nombreArchivo);
  await carpeta.almacen.guardar(clave, Readable.from([Buffer.from(html, "utf8")]), {
    sobrescribir: true,
    maxBytes: carpeta.maxBytes,
  });
}

async function borrarInformeSiExiste(
  carpeta: CarpetaAnexos,
  log: FastifyBaseLogger,
  nombreArchivo: string,
): Promise<void> {
  try {
    await carpeta.almacen.borrar(claveAnexoSegura(nombreArchivo));
  } catch (error) {
    log.error({ err: error }, "Publication report file could not be removed after rollback");
  }
}

/**
 * Executes the atomic publication of the project's active edition.
 * All reads, guards and writes happen inside one transaction. The report file is removed if the transaction does
 * not commit, so a failed publication leaves neither database changes nor an orphan report.
 */
export async function publicarEdicionDb(
  db: Kysely<Database>,
  carpeta: CarpetaAnexos,
  log: FastifyBaseLogger,
  identidad: Identidad,
  idProyecto: number,
  marcaCargada: boolean,
): Promise<ResultadoPublicar> {
  let archivoGuardado: string | null = null;
  let resultado: ResultadoPublicar;

  try {
    resultado = await db.transaction().execute(async (trx): Promise<ResultadoPublicar> => {
      const ctx = await cargarContextoAutorizado(trx, identidad, idProyecto);
      if (ctx.estado !== 200) return { estado: ctx.estado, error: ctx.error };
      const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;
      if (!esEdicionActiva || !ultimaEdicion) {
        return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
      }

      const marcaActual = esModoCierre(ultimaEdicion.propuestaesultimaedicion);
      const errorMarca = validarMarcaUltimaEdicion({ marcaCargada, marcaActual });
      if (errorMarca) return { estado: 409, error: errorMarca };

      const { informe } = await evaluarPublicabilidadEnBd(trx, proyecto, ultimaEdicion);
      if (!informe.publicable) {
        return {
          estado: 409,
          error: MENSAJE_EDICION_NO_PUBLICABLE,
          errores: informe.errores,
          informePublicabilidad: informe,
        };
      }

      const errorFirmantes = motivoEdicionNoRegistrable({
        fechaEdicion: ultimaEdicion.fechaedicion,
        elaborado: proyecto.elaborado,
        revisado: proyecto.revisado,
        aprobado: proyecto.aprobado,
      });
      if (errorFirmantes) return { estado: 409, error: errorFirmantes };

      const nombreInforme = construirNombreArchivoInformePublicacion({
        codigoDocumento: proyecto.codigodocumento,
        juridica: proyecto.juridica,
        edicion: ultimaEdicion.edicion,
      });
      if (!nombreInforme.ok || !nombreInforme.nombreArchivo) {
        return {
          estado: 409,
          error: nombreInforme.error ?? "No se ha podido determinar el nombre del informe.",
        };
      }
      const nombreArchivo = nombreInforme.nombreArchivo;

      const ahora = new Date();
      const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
      const hoyDate = parsearFechaLocal(hoyIso);

      const configMeses = await trx
        .selectFrom("gestion_riesgos_legacy.tbconfiguracion")
        .select("valor")
        .where("parametro", "=", "JPMesesAvisoEntreEdiciones")
        .executeTakeFirst();
      const meses = mesesAvisoEntreEdiciones(configMeses?.valor ?? null);

      const datos = await cargarDatosEdicion(trx, ultimaEdicion.idedicion);
      const idUltimaPublicada = resolverUltimaEdicionPublicada(ediciones);
      const estadosCalculados = calcularEstadosEdicion(
        datos,
        proyecto,
        ultimaEdicion,
        idUltimaPublicada,
        { aplicar: marcaActual, hoyIso },
      );

      // 0. Closing mode: E04-6 priority inheritance from the previous edition (same risk code).
      if (marcaActual) {
        const edicionAnterior = ediciones.find((e) => e.edicion === ultimaEdicion.edicion - 1);
        if (edicionAnterior) {
          const anteriores = await trx
            .selectFrom("gestion_riesgos_legacy.tbriesgos")
            .select(["codigoriesgo", "priorizacion"])
            .where("idedicion", "=", edicionAnterior.idedicion)
            .where("priorizacion", "is not", null)
            .execute();
          for (const heredada of priorizacionesHeredadas(datos.riesgos, anteriores)) {
            await trx
              .updateTable("gestion_riesgos_legacy.tbriesgos")
              .set({ priorizacion: heredada.priorizacion })
              .where("idriesgo", "=", heredada.idriesgo)
              .execute();
            const enMemoria = datos.riesgos.find((r) => r.idriesgo === heredada.idriesgo);
            if (enMemoria) enMemoria.priorizacion = heredada.priorizacion;
          }
        }
      }

      // 1. Closing mode: copy the edition's actions with at least one date to the reverse tables (PK 1:1).
      if (marcaActual) {
        for (const accion of datos.accionesPm) {
          if (!tieneAlgunaFechaAccion(accion)) continue;
          await trx
            .deleteFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
            .where("idaccionmitigacion", "=", accion.idaccionmitigacion)
            .execute();
          await trx
            .insertInto("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
            .values({
              idaccionmitigacion: accion.idaccionmitigacion,
              idedicion: ultimaEdicion.idedicion,
              fechainicio: accion.fechainicio,
              fechafinprevista: accion.fechafinprevista,
              fechafinreal: accion.fechafinreal,
            })
            .execute();
        }
        for (const accion of datos.accionesPc) {
          if (!tieneAlgunaFechaAccion(accion)) continue;
          await trx
            .deleteFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
            .where("idaccioncontingencia", "=", accion.idaccioncontingencia)
            .execute();
          await trx
            .insertInto("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
            .values({
              idaccioncontingencia: accion.idaccioncontingencia,
              idedicion: ultimaEdicion.idedicion,
              fechainicio: accion.fechainicio,
              fechafinprevista: accion.fechafinprevista,
              fechafinreal: accion.fechafinreal,
            })
            .execute();
        }

        // 2. Closing mode: planned actions without real end date get today's date as real end date.
        if (datos.planesPm.length > 0) {
          await trx
            .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
            .set({ fechafinreal: hoyDate })
            .where(
              "idmitigacion",
              "in",
              datos.planesPm.map((p) => p.idmitigacion),
            )
            .where("fechafinprevista", "is not", null)
            .where("fechafinreal", "is", null)
            .execute();
        }
        if (datos.planesPc.length > 0) {
          await trx
            .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
            .set({ fechafinreal: hoyDate })
            .where(
              "idcontingencia",
              "in",
              datos.planesPc.map((p) => p.idcontingencia),
            )
            .where("fechafinprevista", "is not", null)
            .where("fechafinreal", "is", null)
            .execute();
        }

        // 3. Closing mode: calculated state for every risk except those stored as `Retirado`.
        for (const riesgo of datos.riesgos) {
          if ((riesgo.estado ?? "").trim() === "Retirado") continue;
          await trx
            .updateTable("gestion_riesgos_legacy.tbriesgos")
            .set({
              estado: estadosCalculados.get(riesgo.idriesgo) ?? riesgo.estado,
              fechaestado: hoyIso,
            })
            .where("idriesgo", "=", riesgo.idriesgo)
            .execute();
        }
      }

      // 4. Generate the self-contained report and store it with @dys/almacen-ficheros.
      const informeHtml = construirInformePublicacionHtml(
        construirDatosInforme(
          datos,
          proyecto,
          ultimaEdicion,
          estadosCalculados,
          marcaActual,
          hoyIso,
          fechaHoraIso(ahora) ?? hoyIso,
        ),
      );
      try {
        await guardarInforme(carpeta, nombreArchivo, informeHtml);
        archivoGuardado = nombreArchivo;
      } catch (error) {
        if (error instanceof ErrorAlmacenAnexos) {
          return mapearErrorAlmacen(error, log, ERROR_INFORME_NO_GUARDADO);
        }
        throw error;
      }

      // 5. After the report: closing mode marks non-retired/non-accepted risks as `Cerrado`.
      if (marcaActual) {
        for (const riesgo of datos.riesgos) {
          const estadoCalculado = estadosCalculados.get(riesgo.idriesgo);
          if (estadoCalculado === "Retirado" || estadoCalculado === "Aceptado") continue;
          await trx
            .updateTable("gestion_riesgos_legacy.tbriesgos")
            .set({ estado: "Cerrado", fechaestado: hoyIso })
            .where("idriesgo", "=", riesgo.idriesgo)
            .execute();
        }
      }

      // 6. Published edition fields (Edicion.Registrar from publication).
      const fechaMaximaPublicada = fechaMaximaProximaPublicacionEdicion(hoyIso, meses);
      await trx
        .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
        .set({
          fechaedicion: ultimaEdicion.fechaedicion,
          elaborado: proyecto.elaborado,
          revisado: proyecto.revisado,
          aprobado: proyecto.aprobado,
          fechapublicacion: hoyDate,
          comentarios: ultimaEdicion.comentarios,
          permitidoimprimirexcel: ultimaEdicion.permitidoimprimirexcel,
          fechamaxproximapublicacion: parsearFechaLocal(fechaMaximaPublicada),
          usuariocalidadrechazapropuesta:
            (ultimaEdicion.usuariocalidadrechazapropuesta ?? "") !== ""
              ? ultimaEdicion.usuariocalidadrechazapropuesta
              : null,
          nombrearchivoinforme: nombreArchivo,
          iddocumentoagedo: null,
        })
        .where("idedicion", "=", ultimaEdicion.idedicion)
        .execute();

      let nuevaEdicion: { idEdicion: number; edicion: number } | null = null;

      if (marcaActual) {
        // 7a. Last edition: close the project (Proyecto.Cerrar).
        await trx
          .updateTable("gestion_riesgos_legacy.tbproyectos")
          .set({ fechacierre: hoyDate })
          .where("idproyecto", "=", proyecto.idproyecto)
          .execute();
      } else {
        // 7b. Not last edition: create the next edition by copy.
        const fechaMaxProxima = calcularFechaMaxProximaPublicacionSiguiente({
          hoyIso,
          meses,
          fechaPrevistaCierre: fechaIso(proyecto.fechaprevistacierre),
        });
        const nueva = await trx
          .insertInto("gestion_riesgos_legacy.tbproyectosediciones")
          .values({
            idproyecto: proyecto.idproyecto,
            fechaedicion: hoyDate,
            edicion: ultimaEdicion.edicion + 1,
            elaborado: proyecto.elaborado,
            revisado: proyecto.revisado,
            aprobado: proyecto.aprobado,
            permitidoimprimirexcel: ultimaEdicion.permitidoimprimirexcel,
            propuestaesultimaedicion: 0,
            fechamaxproximapublicacion: parsearFechaLocal(fechaMaxProxima),
          })
          .returning(["idedicion", "edicion"])
          .executeTakeFirstOrThrow();
        const idEdicionNueva = nueva.idedicion;
        nuevaEdicion = { idEdicion: idEdicionNueva, edicion: nueva.edicion };

        const copiarPriorizacion = debeCopiarPriorizacion(proyecto.requiereriesgodebiblioteca);
        for (const riesgo of datos.riesgos) {
          const nuevoRiesgo = await trx
            .insertInto("gestion_riesgos_legacy.tbriesgos")
            .values({
              idedicion: idEdicionNueva,
              codigounico: riesgo.codigounico,
              codigoriesgo: riesgo.codigoriesgo,
              fechadetectado: riesgo.fechadetectado,
              detectadopor: riesgo.detectadopor,
              entidaddetecta: riesgo.entidaddetecta,
              plazo: riesgo.plazo,
              calidad: riesgo.calidad,
              coste: riesgo.coste,
              impactoglobal: riesgo.impactoglobal,
              vulnerabilidad: riesgo.vulnerabilidad,
              valoracion: riesgo.valoracion,
              mitigacion: riesgo.mitigacion,
              contingencia: riesgo.contingencia,
              requiereplancontingencia: riesgo.requiereplancontingencia,
              descripcion: riesgo.descripcion,
              causaraiz: riesgo.causaraiz,
              estado: riesgo.estado,
              fechaestado: riesgo.fechaestado,
              priorizacion: copiarPriorizacion ? riesgo.priorizacion : null,
              fechamaterializado: riesgo.fechamaterializado,
              fecharetirado: riesgo.fecharetirado,
              fechacerrado: riesgo.fechacerrado,
              fechamitigacionaceptar: riesgo.fechamitigacionaceptar,
              justificacionaceptacionriesgo: riesgo.justificacionaceptacionriesgo,
              fechajustificacionaceptacionriesgo: riesgo.fechajustificacionaceptacionriesgo,
              fechaaprobacionaceptacionporcalidad: riesgo.fechaaprobacionaceptacionporcalidad,
              fecharechazoaceptacionporcalidad: riesgo.fecharechazoaceptacionporcalidad,
              justificacionretiroriesgo: riesgo.justificacionretiroriesgo,
              fechajustificacionretiroriesgo: riesgo.fechajustificacionretiroriesgo,
              fechaaprobacionretiroporcalidad: riesgo.fechaaprobacionretiroporcalidad,
              fecharechazoretiroporcalidad: riesgo.fecharechazoretiroporcalidad,
              requiereriesgodebiblioteca: riesgo.requiereriesgodebiblioteca,
              codriesgobiblioteca: riesgo.codriesgobiblioteca,
              riesgopendienteretipificacion: riesgo.riesgopendienteretipificacion,
              fechariesgopararetipificar: riesgo.fechariesgopararetipificar,
              fechariesgoretipificado: riesgo.fechariesgoretipificado,
              origen: riesgo.origen,
              idriesgoprincipal: riesgo.idriesgoprincipal,
            })
            .returning("idriesgo")
            .executeTakeFirstOrThrow();

          for (const plan of planesDeRiesgoPm(datos, riesgo.idriesgo)) {
            const nuevoPlan = await trx
              .insertInto("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
              .values({
                idriesgo: nuevoRiesgo.idriesgo,
                codmitigacion: plan.codmitigacion,
                disparadordelplan: plan.disparadordelplan,
                fechadeactivacion: plan.fechadeactivacion,
                fechadesactivacion: plan.fechadesactivacion,
              })
              .returning("idmitigacion")
              .executeTakeFirstOrThrow();
            for (const accion of accionesDePlanPm(datos, plan.idmitigacion)) {
              await trx
                .insertInto("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
                .values({
                  idmitigacion: nuevoPlan.idmitigacion,
                  codaccion: accion.codaccion,
                  accion: accion.accion,
                  responsableaccion: accion.responsableaccion,
                  fechainicio: accion.fechainicio,
                  fechafinprevista: accion.fechafinprevista,
                  fechafinreal: accion.fechafinreal,
                })
                .execute();
            }
          }

          for (const plan of planesDeRiesgoPc(datos, riesgo.idriesgo)) {
            const nuevoPlan = await trx
              .insertInto("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
              .values({
                idriesgo: nuevoRiesgo.idriesgo,
                codcontingencia: plan.codcontingencia,
                disparadordelplan: plan.disparadordelplan,
                fechadeactivacion: plan.fechadeactivacion,
                fechadesactivacion: plan.fechadesactivacion,
                estado: plan.estado,
              })
              .returning("idcontingencia")
              .executeTakeFirstOrThrow();
            for (const accion of accionesDePlanPc(datos, plan.idcontingencia)) {
              await trx
                .insertInto("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
                .values({
                  idcontingencia: nuevoPlan.idcontingencia,
                  codaccion: accion.codaccion,
                  accion: accion.accion,
                  responsableaccion: accion.responsableaccion,
                  fechainicio: accion.fechainicio,
                  fechafinprevista: accion.fechafinprevista,
                  fechafinreal: accion.fechafinreal,
                })
                .execute();
            }
          }
        }

        // Supplier sync on the new edition (SincronizarSuministradoresEnEdicion).
        const idExpediente =
          proyecto.idexpediente != null && proyecto.idexpediente > 0 ? proyecto.idexpediente : null;
        const elegibles = await listarSuministradoresElegibles(trx, idExpediente);
        for (const idSuministrador of elegibles) {
          await trx
            .insertInto("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
            .values({
              idedicion: idEdicionNueva,
              idsuministrador: idSuministrador,
              idanexo: null,
            })
            .execute();
        }

        // SetFechaMaximaPublicacion: update the project's next publication maximum date.
        await trx
          .updateTable("gestion_riesgos_legacy.tbproyectos")
          .set({ fechamaxproximapublicacion: parsearFechaLocal(fechaMaxProxima) })
          .where("idproyecto", "=", proyecto.idproyecto)
          .execute();
      }

      // 8. Publication log (PublicacionLog.Registrar).
      await trx
        .insertInto("gestion_riesgos_legacy.tblogpublicaciones")
        .values({
          idedicion: ultimaEdicion.idedicion,
          fechapreparadaparapublicar: null,
          usuariofechapreparadaparapublicar: null,
          fechapreparadaparapublicarquitar: null,
          usuariofechapreparadaparapublicarquitar: null,
          fechapublicacion: hoyDate,
          usuariofechapublicacion: identidad.nombre,
          propuestarechazadaporcalidadfecha: null,
          propuestarechazadaporcalidadmotivo: null,
          fecharegistro: ahora,
        })
        .execute();

      // 9. Cleanup of persisted publicability markers (`InvalidarErrorPublicabilidadPersistido`).
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgos")
        .set({ hayerrorenriesgo: null, coloricono: null })
        .where("idedicion", "=", ultimaEdicion.idedicion)
        .execute();
      if (datos.planesPm.length > 0) {
        const idsPm = datos.planesPm.map((p) => p.idmitigacion);
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")
          .set({ nombreicono: null })
          .where("idmitigacion", "in", idsPm)
          .execute();
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
          .set({ nombreicono: null })
          .where("idmitigacion", "in", idsPm)
          .execute();
      }
      if (datos.planesPc.length > 0) {
        const idsPc = datos.planesPc.map((p) => p.idcontingencia);
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
          .set({ nombreicono: null })
          .where("idcontingencia", "in", idsPc)
          .execute();
        await trx
          .updateTable("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")
          .set({ nombreicono: null })
          .where("idcontingencia", "in", idsPc)
          .execute();
      }

      return {
        estado: 200,
        datos: {
          idEdicion: ultimaEdicion.idedicion,
          edicion: ultimaEdicion.edicion,
          fechaPublicacion: hoyIso,
          esUltimaEdicion: marcaActual,
          cerradoProyecto: marcaActual,
          nombreArchivoInforme: nombreArchivo,
          nuevaEdicion,
        },
      };
    });
  } catch (error) {
    if (archivoGuardado) await borrarInformeSiExiste(carpeta, log, archivoGuardado);
    throw error;
  }

  if (resultado.estado !== 200 && archivoGuardado) {
    await borrarInformeSiExiste(carpeta, log, archivoGuardado);
  }
  return resultado;
}
