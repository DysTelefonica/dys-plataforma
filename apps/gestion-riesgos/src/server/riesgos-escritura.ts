import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type Selectable, sql } from "kysely";
import { z } from "zod";
import { SUPLANTACION } from "../shared/me.js";
import {
  type ActualizarRiesgoBody,
  actualizarRiesgoBodySchema,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  type CrearRiesgoBody,
  crearRiesgoBodySchema,
  type OpcionesRiesgoRespuesta,
  type RiesgoEliminadoResponse,
  type RiesgoMutadoResponse,
} from "../shared/riesgos-escritura.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { esRiesgoRetirado, esSi, fechaIso, tecnicoAutorizadoEnProyecto } from "./publicabilidad.js";
import {
  calcularCodigoUnico,
  calcularEstadoRetipificacion,
  calcularFechaMaxProximaPublicacion,
  calcularRequierePlanContingencia,
  esCodigoRetipificacion,
  evaluarEliminacionRiesgo,
  limpiarCamposAceptacionSiNoAceptar,
  siguienteCodigoRiesgoEnEdicion,
  validarRiesgo,
} from "./riesgos-logica.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const ERROR_SUPLANTACION_RIESGO =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar riesgos.";
export const ERROR_SIN_PERMISO_RIESGO =
  "No tiene permisos para modificar riesgos en esta gestión de riesgo.";
export const ERROR_EDICION_NO_ACTIVA =
  "La edición seleccionada está publicada o no es la edición activa del proyecto; no se pueden realizar modificaciones.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const paramsRiesgoSchema = z.object({
  id: z.coerce.number().int().positive(),
  riesgoId: z.coerce.number().int().positive(),
});

export type ProyectoRow = Selectable<Database["gestion_riesgos_legacy.tbproyectos"]>;
export type EdicionRow = Selectable<Database["gestion_riesgos_legacy.tbproyectosediciones"]>;

export function primerErrorZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

export function parsearFechaLocal(iso: string | null | undefined): Date | null {
  if (!iso?.trim()) return null;
  const d = new Date(`${iso.trim()}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Rejects any impersonation / "Ver como" session on write routes BEFORE touching DB. */
function obtenerIdentidadEscritura(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_RIESGO, codigo: SUPLANTACION });
    return null;
  }
  return request.identidad;
}

function normalizarMatrizValoracion(
  filas: readonly {
    impacto: string | null;
    vulnerabilidad: string | null;
    valoracion: string | null;
  }[],
): { impacto: string; vulnerabilidad: string; valoracion: string }[] {
  const resultado: { impacto: string; vulnerabilidad: string; valoracion: string }[] = [];
  for (const m of filas) {
    const impacto = m.impacto?.trim();
    const vulnerabilidad = m.vulnerabilidad?.trim();
    const valoracion = m.valoracion?.trim();
    if (impacto && vulnerabilidad && valoracion) {
      resultado.push({ impacto, vulnerabilidad, valoracion });
    }
  }
  return resultado;
}

export type ContextoProyecto =
  | {
      estado: 200;
      proyecto: ProyectoRow;
      ediciones: EdicionRow[];
      ultimaEdicion: EdicionRow | null;
      esEdicionActiva: boolean;
      responsablesAutorizados: string[];
    }
  | { estado: 403 | 404; error: string };

/** Verifies role & project authorization (Calidad/Admin or Técnico assigned via `tbexpedientesresponsables`). */
export async function cargarContextoAutorizado(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<ContextoProyecto> {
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

  const responsablesRows =
    proyecto.idexpediente != null && proyecto.idexpediente > 0
      ? await db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
          .leftJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
          .select(["r.idusuario", "u.nombre"])
          .where("r.idexpediente", "=", proyecto.idexpediente)
          .orderBy("u.nombre", "asc")
          .orderBy("r.idusuario", "asc")
          .execute()
      : [];

  if (!esDeCalidad(identidad)) {
    const autorizado =
      responsablesRows.length > 0
        ? responsablesRows.some((r) => String(r.idusuario) === identidad.usuarioId)
        : tecnicoAutorizadoEnProyecto(identidad, {
            responsablesExpedienteIds: [],
            cadenaNombreAutorizados: proyecto.cadenanombreautorizados,
          });
    if (!autorizado) {
      return { estado: 403, error: ERROR_SIN_PERMISO_RIESGO };
    }
  }

  const nombresResponsables = Array.from(
    new Set(responsablesRows.map((r) => r.nombre?.trim() ?? "").filter((n) => n.length > 0)),
  );
  const responsablesAutorizados =
    nombresResponsables.length > 0
      ? nombresResponsables
      : (proyecto.cadenanombreautorizados ?? "")
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);

  const ultimaEdicion = ediciones[0] ?? null;
  const esEdicionActiva =
    ultimaEdicion != null && ultimaEdicion.fechapublicacion == null && proyecto.fechacierre == null;

  return {
    estado: 200,
    proyecto,
    ediciones,
    ultimaEdicion,
    esEdicionActiva,
    responsablesAutorizados,
  };
}

/** Resolves `usuariored` from `lanzadera_legacy.tbusuariosaplicaciones` for edition update stamping. */
export async function resolverUsuarioRed(
  db: Kysely<Database>,
  identidad: Identidad,
): Promise<string> {
  const idNum = Number(identidad.usuarioId);
  if (Number.isInteger(idNum) && idNum > 0) {
    const row = await db
      .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
      .select(["usuariored", "nombre"])
      .where("id", "=", idNum)
      .executeTakeFirst();
    if (row?.usuariored?.trim()) return row.usuariored.trim();
    if (row?.nombre?.trim()) return row.nombre.trim();
  }
  return identidad.nombre;
}

/** Lists supplier display names assigned to an edition. */
async function listarSuministradoresEdicion(
  db: Kysely<Database>,
  idEdicion: number,
): Promise<string[]> {
  const rows = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores as es")
    .innerJoin(
      "expedientes_legacy.tbsuministradores as s",
      "s.idsuministrador",
      "es.idsuministrador",
    )
    .select(["s.nombre", "s.cif"])
    .where("es.idedicion", "=", idEdicion)
    .orderBy("s.nombre", "asc")
    .execute();

  return Array.from(
    new Set(rows.map((r) => r.nombre?.trim() || r.cif.trim()).filter((n) => n.length > 0)),
  );
}

/**
 * Stamps `tbproyectosediciones.fechaultimocambio` + `usuarioultimocambio` and recalculates
 * `fechamaxproximapublicacion` (`GR-153`) inside an active transaction.
 */
export async function registrarActualizacionEdicionTrx(
  trx: Kysely<Database>,
  params: {
    proyecto: ProyectoRow;
    ediciones: readonly EdicionRow[];
    edicionActiva: EdicionRow;
    usuarioRed: string;
    ahora: Date;
    hoyIso: string;
  },
): Promise<string | null> {
  await trx
    .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
    .set({
      fechaultimocambio: params.ahora,
      usuarioultimocambio: params.usuarioRed,
    })
    .where("idedicion", "=", params.edicionActiva.idedicion)
    .execute();

  const ultimaPublicada =
    params.ediciones.find((e) => e.fechapublicacion != null)?.fechapublicacion ?? null;

  const nuevaFechaIso = calcularFechaMaxProximaPublicacion({
    fechaCierre: fechaIso(params.proyecto.fechacierre),
    fechaRegistroInicial: fechaIso(params.proyecto.fecharegistroinicial),
    fechaUltimaPublicacion: fechaIso(ultimaPublicada),
    fechaPrevistaCierre: fechaIso(params.proyecto.fechaprevistacierre),
    fechaUltimoCambio: params.hoyIso,
    hoyIso: params.hoyIso,
  });

  if (!nuevaFechaIso) {
    return fechaIso(
      params.edicionActiva.fechamaxproximapublicacion ?? params.proyecto.fechamaxproximapublicacion,
    );
  }

  const fechaProyectoActual = fechaIso(params.proyecto.fechamaxproximapublicacion);
  const fechaEdicionActual = fechaIso(params.edicionActiva.fechamaxproximapublicacion);
  const nuevaFechaDate = parsearFechaLocal(nuevaFechaIso);

  if (nuevaFechaIso !== fechaProyectoActual) {
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectos")
      .set({ fechamaxproximapublicacion: nuevaFechaDate })
      .where("idproyecto", "=", params.proyecto.idproyecto)
      .execute();
  }

  if (nuevaFechaIso !== fechaEdicionActual) {
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({ fechamaxproximapublicacion: nuevaFechaDate })
      .where("idedicion", "=", params.edicionActiva.idedicion)
      .execute();
  }

  return nuevaFechaIso;
}

async function cargarOpcionesRiesgo(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<{ estado: 200; datos: OpcionesRiesgoRespuesta } | { estado: 403 | 404; error: string }> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  const idEdicionActiva = ultimaEdicion?.idedicion ?? null;
  const idsEdicionesAnteriores =
    ultimaEdicion != null
      ? ediciones.filter((e) => e.edicion < ultimaEdicion.edicion).map((e) => e.idedicion)
      : [];

  const [
    suministradoresEdicion,
    bibliotecaRows,
    riesgosEdicion,
    riesgosAnteriores,
    ofertasEdicion,
    matrizRows,
    areasRows,
    mitigacionesRows,
  ] = await Promise.all([
    idEdicionActiva != null
      ? listarSuministradoresEdicion(db, idEdicionActiva)
      : Promise.resolve([]),
    db
      .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
      .select(["idriesgotipo", "codigo", "tipo", "familia", "descripcion", "activo"])
      .orderBy("codigo", "asc")
      .orderBy("idriesgotipo", "asc")
      .execute(),
    idEdicionActiva != null
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select([
            "idriesgo",
            "codigoriesgo",
            "codigounico",
            "descripcion",
            "estado",
            "fecharetirado",
            "priorizacion",
            "idriesgoprincipal",
          ])
          .where("idedicion", "=", idEdicionActiva)
          .orderBy("codigoriesgo", "asc")
          .orderBy("idriesgo", "asc")
          .execute()
      : Promise.resolve([]),
    idsEdicionesAnteriores.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select("codigoriesgo")
          .where("idedicion", "in", idsEdicionesAnteriores)
          .execute()
      : Promise.resolve([]),
    idEdicionActiva != null
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
          .select(["idriesgo", "codriesgo"])
          .where("idedicion", "=", idEdicionActiva)
          .execute()
      : Promise.resolve([]),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosvaloracion")
      .select(["impacto", "vulnerabilidad", "valoracion"])
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosareasimpacto")
      .select(["tipo", "indice", "descripcion", "ordinal"])
      .orderBy("tipo", "asc")
      .orderBy("ordinal", "asc")
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbvaloresposiblesmitigacion")
      .select(["valores", "explicacion"])
      .orderBy("valores", "asc")
      .execute(),
  ]);

  const bibliotecaActiva = bibliotecaRows
    .filter((b) => b.codigo?.trim() && (esSi(b.activo) || esCodigoRetipificacion(b.codigo)))
    .map((b) => ({
      idRiesgoTipo: b.idriesgotipo,
      codigo: b.codigo?.trim() ?? "",
      tipo: b.tipo?.trim() || null,
      familia: b.familia?.trim() || null,
      descripcion: b.descripcion?.trim() ?? "",
      activo: esSi(b.activo),
    }));

  const codigosAnteriores = new Set(
    riesgosAnteriores.map((r) => r.codigoriesgo.trim().toLowerCase()),
  );
  const idsExternos = new Set(
    ofertasEdicion.map((o) => o.idriesgo).filter((id): id is number => id != null),
  );
  const codigosExternos = new Set(
    ofertasEdicion
      .map((o) => o.codriesgo?.trim().toLowerCase())
      .filter((c): c is string => Boolean(c)),
  );
  const idsConSecundarios = new Set(
    riesgosEdicion.map((r) => r.idriesgoprincipal).filter((id): id is number => id != null),
  );

  const puedeEditar = esEdicionActiva && !identidad.suplantacion;

  const riesgosEliminablesIds = puedeEditar
    ? riesgosEdicion
        .filter((r) => {
          const codNorm = r.codigoriesgo.trim().toLowerCase();
          const haNacidoEnEstaEdicion = !codigosAnteriores.has(codNorm);
          const provieneDeRiesgoExterno =
            idsExternos.has(r.idriesgo) || codigosExternos.has(codNorm);
          const tieneRiesgosSecundarios = idsConSecundarios.has(r.idriesgo);
          return evaluarEliminacionRiesgo({
            esEdicionActiva,
            usuarioAutorizado: true,
            haNacidoEnEstaEdicion,
            provieneDeRiesgoExterno,
            tieneRiesgosSecundarios,
          }).permitido;
        })
        .map((r) => r.idriesgo)
    : [];

  const noRetirados = riesgosEdicion.filter((r) => !esRiesgoRetirado(r));
  const priorizacionesUsadas = noRetirados
    .map((r) => r.priorizacion)
    .filter((p): p is number => p != null && p > 0)
    .sort((a, b) => a - b);

  const estrategiasMitigacion =
    mitigacionesRows.length > 0
      ? mitigacionesRows.map((m) => ({
          valor: m.valores,
          explicacion: m.explicacion?.trim() || null,
        }))
      : [
          { valor: "Aceptar", explicacion: "Asumir el riesgo sin plan de mitigación" },
          { valor: "Evitar", explicacion: "Eliminar la causa raíz del riesgo" },
          { valor: "Mitigar", explicacion: "Reducir la probabilidad o el impacto" },
          { valor: "Transferir", explicacion: "Trasladar el impacto a un tercero" },
        ];

  const fechaBaseProyecto =
    ediciones
      .map((e) => fechaIso(e.fechaedicion))
      .filter((f): f is string => Boolean(f))
      .sort()[0] ?? null;

  return {
    estado: 200,
    datos: {
      idProyecto: proyecto.idproyecto,
      proyecto: proyecto.proyecto ?? `PRY-${proyecto.idproyecto}`,
      nombreProyecto:
        proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
      idEdicionActiva,
      edicionActiva: ultimaEdicion?.edicion ?? null,
      esEdicionActiva,
      requiereRiesgoDeBiblioteca: esSi(proyecto.requiereriesgodebiblioteca),
      puedeEditar,
      puedeCrearOferta: esDeCalidad(identidad),
      responsablesAutorizados,
      suministradoresEdicion,
      biblioteca: bibliotecaActiva,
      riesgosMismaEdicion: riesgosEdicion.map((r) => ({
        idRiesgo: r.idriesgo,
        codigo: r.codigoriesgo,
        codigoUnico: r.codigounico,
        descripcion: r.descripcion?.trim() ?? "",
      })),
      matrizValoracion: normalizarMatrizValoracion(matrizRows),
      areasImpacto: areasRows.map((a) => ({
        tipo: a.tipo,
        indice: a.indice,
        descripcion: a.descripcion?.trim() || null,
        ordinal: a.ordinal,
      })),
      estrategiasMitigacion,
      totalNoRetirados: noRetirados.length,
      priorizacionesUsadas,
      riesgosEliminablesIds,
      fechaBaseProyecto,
    },
  };
}

async function buscarItemBiblioteca(
  db: Kysely<Database>,
  codigo: string | null | undefined,
): Promise<{ codigo: string; descripcion: string } | null> {
  const limpio = codigo?.trim();
  if (!limpio) return null;
  const row = await db
    .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .select(["codigo", "descripcion"])
    .where(sql<boolean>`lower(codigo) = lower(${limpio})`)
    .executeTakeFirst();
  if (!row?.codigo) return null;
  return { codigo: row.codigo.trim(), descripcion: row.descripcion?.trim() ?? "" };
}

async function crearRiesgoDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  body: CrearRiesgoBody,
): Promise<
  { estado: 201; datos: RiesgoMutadoResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  if (!esEdicionActiva || !ultimaEdicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const idsEdicionesProyecto = ediciones.map((e) => e.idedicion);
  const [
    suministradoresEdicion,
    riesgosEdicion,
    ofertasProyecto,
    matrizRows,
    itemBiblioteca,
    usuarioRed,
  ] = await Promise.all([
    listarSuministradoresEdicion(db, ultimaEdicion.idedicion),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select([
        "idriesgo",
        "codigoriesgo",
        "descripcion",
        "causaraiz",
        "estado",
        "fecharetirado",
        "priorizacion",
        "idriesgoprincipal",
      ])
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .execute(),
    idsEdicionesProyecto.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
          .select(["descripcion", "causaraiz", "trasladar", "idriesgo"])
          .where("idedicion", "in", idsEdicionesProyecto)
          .execute()
      : Promise.resolve([]),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosvaloracion")
      .select(["impacto", "vulnerabilidad", "valoracion"])
      .execute(),
    buscarItemBiblioteca(db, body.codRiesgoBiblioteca),
    resolverUsuarioRed(db, identidad),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const requiereBiblioteca = esSi(proyecto.requiereriesgodebiblioteca);

  const noRetirados = riesgosEdicion.filter((r) => !esRiesgoRetirado(r));
  const padrePorId = new Map<number, number | null>(
    riesgosEdicion.map((r) => [r.idriesgo, r.idriesgoprincipal]),
  );
  const ofertasNoTrasladadas = ofertasProyecto
    .filter((o) => !esSi(o.trasladar) && o.idriesgo == null)
    .map((o) => ({ descripcion: o.descripcion, causaRaiz: o.causaraiz }));

  const validacion = validarRiesgo({
    esCreacion: true,
    esTecnico: !esDeCalidad(identidad),
    requiereRiesgoDeBiblioteca: requiereBiblioteca,
    idRiesgoActual: null,
    descripcion: body.descripcion,
    causaRaiz: body.causaRaiz,
    fechaDetectado: body.fechaDetectado,
    hoyIso,
    entidadDetecta: body.entidadDetecta,
    detectadoPor: body.detectadoPor,
    responsablesAutorizados,
    suministradoresEdicion,
    plazo: body.plazo,
    coste: body.coste,
    calidad: body.calidad,
    vulnerabilidad: body.vulnerabilidad,
    mitigacion: body.mitigacion,
    origen: body.origen,
    codRiesgoBiblioteca: body.codRiesgoBiblioteca,
    itemBiblioteca,
    idRiesgoPrincipal: body.idRiesgoPrincipal,
    riesgosMismaEdicionIds: new Set(riesgosEdicion.map((r) => r.idriesgo)),
    padrePorId,
    riesgosExistentesEdicion: riesgosEdicion.map((r) => ({
      idRiesgo: r.idriesgo,
      descripcion: r.descripcion,
      causaRaiz: r.causaraiz,
    })),
    ofertasNoTrasladadas,
    matrizValoracion: normalizarMatrizValoracion(matrizRows),
    priorizacion: body.priorizacion,
    priorizacionAnterior: null,
    totalNoRetirados: noRetirados.length,
    priorizacionesUsadasPorOtros: noRetirados
      .map((r) => r.priorizacion)
      .filter((p): p is number => p != null),
  });

  if (!validacion.ok || !validacion.impactoGlobal || !validacion.valoracion) {
    return {
      estado: validacion.estadoHttp ?? 400,
      error: validacion.errores.join(" "),
    };
  }

  const estadoInicial = "Abierto";
  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: estadoInicial,
    valoracion: validacion.valoracion,
  });
  const contingenciaFinal =
    body.contingencia?.trim() || (requierePlanContingencia === "Sí" ? "Pendiente" : "No requerida");

  const retip = calcularEstadoRetipificacion({
    requiereBiblioteca,
    codigoAnterior: null,
    codigoNuevo: esCodigoRetipificacion(body.codRiesgoBiblioteca)
      ? CODIGO_BIBLIOTECA_RETIPIFICAR
      : (itemBiblioteca?.codigo ?? body.codRiesgoBiblioteca),
    hoyIso,
  });

  const codigoRiesgo = siguienteCodigoRiesgoEnEdicion(riesgosEdicion.map((r) => r.codigoriesgo));
  const codigoUnico = calcularCodigoUnico(proyecto.idproyecto, codigoRiesgo);
  const fechaDetectadoDate = parsearFechaLocal(body.fechaDetectado);

  const creado = await db.transaction().execute(async (trx) => {
    const insertado = await trx
      .insertInto("gestion_riesgos_legacy.tbriesgos")
      .values({
        idedicion: ultimaEdicion.idedicion,
        codigounico: codigoUnico,
        codigoriesgo: codigoRiesgo,
        fechadetectado: fechaDetectadoDate,
        detectadopor: body.detectadoPor.trim(),
        entidaddetecta: body.entidadDetecta,
        plazo: body.plazo,
        calidad: body.calidad,
        coste: body.coste,
        impactoglobal: validacion.impactoGlobal,
        vulnerabilidad: body.vulnerabilidad,
        valoracion: validacion.valoracion,
        mitigacion: body.mitigacion.trim(),
        contingencia: contingenciaFinal,
        requiereplancontingencia: requierePlanContingencia,
        descripcion: validacion.descripcionResuelta,
        causaraiz: body.causaRaiz?.trim() || null,
        estado: estadoInicial,
        fechaestado: hoyIso,
        priorizacion: body.priorizacion ?? null,
        fechamaterializado: null,
        fecharetirado: null,
        fechacerrado: null,
        fechamitigacionaceptar: null,
        justificacionaceptacionriesgo: null,
        fechajustificacionaceptacionriesgo: null,
        fechaaprobacionaceptacionporcalidad: null,
        fecharechazoaceptacionporcalidad: null,
        justificacionretiroriesgo: null,
        fechajustificacionretiroriesgo: null,
        fechaaprobacionretiroporcalidad: null,
        fecharechazoretiroporcalidad: null,
        requiereriesgodebiblioteca: requiereBiblioteca ? "Sí" : "No",
        codriesgobiblioteca: retip.codRiesgoBiblioteca,
        riesgopendienteretipificacion: retip.riesgoPendienteRetipificacion,
        fechariesgopararetipificar: parsearFechaLocal(retip.fechaRiesgoParaRetipificar),
        fechariesgoretipificado: parsearFechaLocal(retip.fechaRiesgoRetipificado),
        origen: body.origen,
        hayerrorenriesgo: "No",
        idriesgoprincipal: body.idRiesgoPrincipal ?? null,
      })
      .returning("idriesgo")
      .executeTakeFirstOrThrow();

    const fechaMax = await registrarActualizacionEdicionTrx(trx, {
      proyecto,
      ediciones,
      edicionActiva: ultimaEdicion,
      usuarioRed,
      ahora,
      hoyIso,
    });

    return {
      idRiesgo: insertado.idriesgo,
      fechaMaxProximaPublicacion: fechaMax,
    };
  });

  return {
    estado: 201,
    datos: {
      idRiesgo: creado.idRiesgo,
      idEdicion: ultimaEdicion.idedicion,
      codigoRiesgo,
      codigoUnico,
      impactoGlobal: validacion.impactoGlobal,
      valoracion: validacion.valoracion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      riesgoPendienteRetipificacion: retip.riesgoPendienteRetipificacion === "Sí",
      fechaMaxProximaPublicacion: creado.fechaMaxProximaPublicacion,
    },
  };
}

async function actualizarRiesgoDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
  body: ActualizarRiesgoBody,
): Promise<
  { estado: 200; datos: RiesgoMutadoResponse } | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .selectAll()
    .where("idriesgo", "=", idRiesgo)
    .executeTakeFirst();

  if (!existente) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }

  const edicionDelRiesgo = ediciones.find((e) => e.idedicion === existente.idedicion);
  if (!edicionDelRiesgo) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  if (!esEdicionActiva || !ultimaEdicion || existente.idedicion !== ultimaEdicion.idedicion) {
    return { estado: 409, error: ERROR_EDICION_NO_ACTIVA };
  }

  const idsEdicionesProyecto = ediciones.map((e) => e.idedicion);
  const [
    suministradoresEdicion,
    riesgosEdicion,
    ofertasProyecto,
    matrizRows,
    itemBiblioteca,
    usuarioRed,
  ] = await Promise.all([
    listarSuministradoresEdicion(db, ultimaEdicion.idedicion),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select([
        "idriesgo",
        "codigoriesgo",
        "descripcion",
        "causaraiz",
        "estado",
        "fecharetirado",
        "priorizacion",
        "idriesgoprincipal",
      ])
      .where("idedicion", "=", ultimaEdicion.idedicion)
      .execute(),
    idsEdicionesProyecto.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
          .select(["descripcion", "causaraiz", "trasladar", "idriesgo"])
          .where("idedicion", "in", idsEdicionesProyecto)
          .execute()
      : Promise.resolve([]),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosvaloracion")
      .select(["impacto", "vulnerabilidad", "valoracion"])
      .execute(),
    buscarItemBiblioteca(db, body.codRiesgoBiblioteca),
    resolverUsuarioRed(db, identidad),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const requiereBiblioteca = esSi(proyecto.requiereriesgodebiblioteca);

  const noRetirados = riesgosEdicion.filter((r) => !esRiesgoRetirado(r));
  const padrePorId = new Map<number, number | null>(
    riesgosEdicion.map((r) => [r.idriesgo, r.idriesgoprincipal]),
  );
  const ofertasNoTrasladadas = ofertasProyecto
    .filter((o) => !esSi(o.trasladar) && o.idriesgo == null)
    .map((o) => ({ descripcion: o.descripcion, causaRaiz: o.causaraiz }));

  const validacion = validarRiesgo({
    esCreacion: false,
    esTecnico: !esDeCalidad(identidad),
    requiereRiesgoDeBiblioteca: requiereBiblioteca,
    idRiesgoActual: existente.idriesgo,
    descripcion: body.descripcion,
    causaRaiz: body.causaRaiz,
    fechaDetectado: body.fechaDetectado,
    hoyIso,
    entidadDetecta: body.entidadDetecta,
    detectadoPor: body.detectadoPor,
    entidadDetectaAnterior: existente.entidaddetecta,
    detectadoPorAnterior: existente.detectadopor,
    responsablesAutorizados,
    suministradoresEdicion,
    plazo: body.plazo,
    coste: body.coste,
    calidad: body.calidad,
    vulnerabilidad: body.vulnerabilidad,
    mitigacion: body.mitigacion,
    origen: body.origen,
    codRiesgoBiblioteca: body.codRiesgoBiblioteca,
    itemBiblioteca,
    idRiesgoPrincipal: body.idRiesgoPrincipal,
    riesgosMismaEdicionIds: new Set(riesgosEdicion.map((r) => r.idriesgo)),
    padrePorId,
    riesgosExistentesEdicion: riesgosEdicion.map((r) => ({
      idRiesgo: r.idriesgo,
      descripcion: r.descripcion,
      causaRaiz: r.causaraiz,
    })),
    ofertasNoTrasladadas,
    matrizValoracion: normalizarMatrizValoracion(matrizRows),
    priorizacion: body.priorizacion,
    priorizacionAnterior: existente.priorizacion,
    totalNoRetirados: noRetirados.length,
    priorizacionesUsadasPorOtros: noRetirados
      .filter((r) => r.idriesgo !== existente.idriesgo)
      .map((r) => r.priorizacion)
      .filter((p): p is number => p != null),
  });

  if (!validacion.ok || !validacion.impactoGlobal || !validacion.valoracion) {
    return {
      estado: validacion.estadoHttp ?? 400,
      error: validacion.errores.join(" "),
    };
  }

  const aceptacion = limpiarCamposAceptacionSiNoAceptar(body.mitigacion, {
    fechamitigacionaceptar: existente.fechamitigacionaceptar,
    justificacionaceptacionriesgo: existente.justificacionaceptacionriesgo,
    fechajustificacionaceptacionriesgo: existente.fechajustificacionaceptacionriesgo,
    fechaaprobacionaceptacionporcalidad: existente.fechaaprobacionaceptacionporcalidad,
    fecharechazoaceptacionporcalidad: existente.fecharechazoaceptacionporcalidad,
  });

  const estadoActual =
    body.mitigacion.trim().toLowerCase() !== "aceptar" &&
    existente.estado?.trim().toLowerCase() === "aceptado"
      ? "Abierto"
      : existente.estado?.trim() || "Abierto";

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: estadoActual,
    valoracion: validacion.valoracion,
  });
  const contingenciaFinal =
    body.contingencia?.trim() ||
    existente.contingencia?.trim() ||
    (requierePlanContingencia === "Sí" ? "Pendiente" : "No requerida");

  const retip = calcularEstadoRetipificacion({
    requiereBiblioteca,
    codigoAnterior: existente.codriesgobiblioteca,
    codigoNuevo: esCodigoRetipificacion(body.codRiesgoBiblioteca)
      ? CODIGO_BIBLIOTECA_RETIPIFICAR
      : (itemBiblioteca?.codigo ?? body.codRiesgoBiblioteca),
    fechaRetipificadoAnterior: fechaIso(existente.fechariesgoretipificado),
    hoyIso,
  });

  const fechaDetectadoDate = parsearFechaLocal(body.fechaDetectado);

  const fechaMax = await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set({
        fechadetectado: fechaDetectadoDate,
        detectadopor: body.detectadoPor.trim(),
        entidaddetecta: body.entidadDetecta,
        plazo: body.plazo,
        calidad: body.calidad,
        coste: body.coste,
        impactoglobal: validacion.impactoGlobal,
        vulnerabilidad: body.vulnerabilidad,
        valoracion: validacion.valoracion,
        mitigacion: body.mitigacion.trim(),
        contingencia: contingenciaFinal,
        requiereplancontingencia: requierePlanContingencia,
        descripcion: validacion.descripcionResuelta,
        causaraiz: body.causaRaiz?.trim() || null,
        estado: estadoActual,
        fechaestado: hoyIso,
        priorizacion: body.priorizacion ?? null,
        fechamitigacionaceptar: aceptacion.fechamitigacionaceptar,
        justificacionaceptacionriesgo: aceptacion.justificacionaceptacionriesgo,
        fechajustificacionaceptacionriesgo: aceptacion.fechajustificacionaceptacionriesgo,
        fechaaprobacionaceptacionporcalidad: aceptacion.fechaaprobacionaceptacionporcalidad,
        fecharechazoaceptacionporcalidad: aceptacion.fecharechazoaceptacionporcalidad,
        requiereriesgodebiblioteca: requiereBiblioteca ? "Sí" : "No",
        codriesgobiblioteca: retip.codRiesgoBiblioteca,
        riesgopendienteretipificacion: retip.riesgoPendienteRetipificacion,
        fechariesgopararetipificar: parsearFechaLocal(retip.fechaRiesgoParaRetipificar),
        fechariesgoretipificado: parsearFechaLocal(retip.fechaRiesgoRetipificado),
        origen: body.origen,
        hayerrorenriesgo: "No",
        idriesgoprincipal: body.idRiesgoPrincipal ?? null,
      })
      .where("idriesgo", "=", existente.idriesgo)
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
      idRiesgo: existente.idriesgo,
      idEdicion: existente.idedicion,
      codigoRiesgo: existente.codigoriesgo,
      codigoUnico: existente.codigounico,
      impactoGlobal: validacion.impactoGlobal,
      valoracion: validacion.valoracion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      riesgoPendienteRetipificacion: retip.riesgoPendienteRetipificacion === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

async function eliminarRiesgoDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<
  { estado: 200; datos: RiesgoEliminadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva } = ctx;

  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .select(["idriesgo", "idedicion", "codigoriesgo"])
    .where("idriesgo", "=", idRiesgo)
    .executeTakeFirst();

  if (!existente) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }

  const edicionDelRiesgo = ediciones.find((e) => e.idedicion === existente.idedicion);
  if (!edicionDelRiesgo) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  const riesgoEnEdicionActiva =
    esEdicionActiva && ultimaEdicion != null && existente.idedicion === ultimaEdicion.idedicion;

  const idsEdicionesAnteriores = ediciones
    .filter((e) => e.edicion < edicionDelRiesgo.edicion)
    .map((e) => e.idedicion);

  const [enEdicionAnterior, filaExterna, secundarios, usuarioRed] = await Promise.all([
    idsEdicionesAnteriores.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select("idriesgo")
          .where("idedicion", "in", idsEdicionesAnteriores)
          .where(sql<boolean>`lower(codigoriesgo) = lower(${existente.codigoriesgo})`)
          .executeTakeFirst()
      : Promise.resolve(undefined),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .select("idriesgoext")
      .where((eb) =>
        eb.or([
          eb("idriesgo", "=", existente.idriesgo),
          eb.and([
            eb("idedicion", "=", existente.idedicion),
            sql<boolean>`lower(codriesgo) = lower(${existente.codigoriesgo})`,
          ]),
        ]),
      )
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select("idriesgo")
      .where("idriesgoprincipal", "=", existente.idriesgo)
      .executeTakeFirst(),
    resolverUsuarioRed(db, identidad),
  ]);

  const evaluacion = evaluarEliminacionRiesgo({
    esEdicionActiva: riesgoEnEdicionActiva,
    usuarioAutorizado: true,
    haNacidoEnEstaEdicion: enEdicionAnterior === undefined,
    provieneDeRiesgoExterno: filaExterna !== undefined,
    tieneRiesgosSecundarios: secundarios !== undefined,
  });

  if (!evaluacion.permitido || !ultimaEdicion) {
    return {
      estado: evaluacion.estadoHttp ?? 409,
      error: evaluacion.motivo ?? ERROR_EDICION_NO_ACTIVA,
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const fechaMax = await db.transaction().execute(async (trx) => {
    // Delete linked annexes explicitly (no FK cascade on tbanexos.idriesgo).
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbanexos")
      .where("idriesgo", "=", existente.idriesgo)
      .execute();

    // PG ON DELETE CASCADE deletes PM/PC plans and actions automatically.
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgos")
      .where("idriesgo", "=", existente.idriesgo)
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
      eliminado: true,
      idRiesgo: existente.idriesgo,
      idEdicion: existente.idedicion,
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

export function registrarRutasRiesgosEscritura(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/gestiones/:id/riesgos/opciones", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await cargarOpcionesRiesgo(db, request.identidad, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post("/api/gestiones/:id/riesgos", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = crearRiesgoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await crearRiesgoDb(db, identidad, params.data.id, body.data);
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.put("/api/gestiones/:id/riesgos/:riesgoId", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = actualizarRiesgoBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await actualizarRiesgoDb(
      db,
      identidad,
      params.data.id,
      params.data.riesgoId,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/gestiones/:id/riesgos/:riesgoId", async (request, reply) => {
    const identidad = obtenerIdentidadEscritura(request, reply);
    if (!identidad) return;
    const params = paramsRiesgoSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await eliminarRiesgoDb(db, identidad, params.data.id, params.data.riesgoId);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
