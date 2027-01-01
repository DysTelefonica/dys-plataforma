import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type Selectable, sql, type Transaction } from "kysely";
import { z } from "zod";
import { SUPLANTACION } from "../shared/me.js";
import {
  actualizarRiesgoBodySchema,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  type CrearRiesgoBody,
  crearRiesgoBodySchema,
  ESTRATEGIAS_MITIGACION,
  type OpcionesRiesgoRespuesta,
  type RiesgoEliminadoResponse,
  type RiesgoMutadoResponse,
} from "../shared/riesgos-escritura.js";
import { conProyectoBloqueado } from "./bloqueo-proyecto.js";
import type { Database } from "./db.js";
import { calcularEstadoRiesgo } from "./estado-riesgo.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { puedeModificarGestion } from "./permisos.js";
import { esRiesgoRetirado, esSi, fechaIso, tecnicoAutorizadoEnProyecto } from "./publicabilidad.js";
import {
  calcularCodigoUnico,
  calcularEstadoRetipificacion,
  calcularFechaMaxProximaPublicacion,
  calcularRequierePlanContingencia,
  esCodigoRetipificacion,
  evaluarEliminacionRiesgo,
  limpiarCamposAceptacionSiNoAceptar,
  motivoEstadoNoGuardable,
  siguienteCodigoRiesgoEnEdicion,
  validarRiesgo,
} from "./riesgos-logica.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const ERROR_SUPLANTACION_RIESGO =
  "En modo «Ver como» solo se permite consultar; no puede modificar riesgos.";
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

type ProyectoRow = Selectable<Database["gestion_riesgos_legacy.tbproyectos"]>;
type EdicionRow = Selectable<Database["gestion_riesgos_legacy.tbproyectosediciones"]>;

function primerErrorZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

function parsearFechaLocal(iso: string | null | undefined): Date | null {
  if (!iso?.trim()) return null;
  const d = new Date(`${iso.trim()}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Rejects "Ver como" sessions on write routes BEFORE touching DB. */
function obtenerIdentidadEscritura(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion?.modo === "ver") {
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

type ContextoProyecto =
  | {
      estado: 200;
      proyecto: ProyectoRow;
      ediciones: EdicionRow[];
      ultimaEdicion: EdicionRow | null;
      esEdicionActiva: boolean;
      responsablesAutorizados: string[];
      puedeModificar: boolean;
    }
  | { estado: 403 | 404; error: string };

/** Verifies who may consult the project and loads it, with whether the person may write in it. */
async function cargarContextoAutorizado(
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
    puedeModificar: await puedeModificarGestion(db, identidad, proyecto.idexpediente),
  };
}

/** Resolves `usuariored` from `lanzadera_legacy.tbusuariosaplicaciones` for edition update stamping. */
async function resolverUsuarioRed(db: Kysely<Database>, identidad: Identidad): Promise<string> {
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
async function registrarActualizacionEdicionTrx(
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

/** Loads what decides whether a risk can be deleted, so the options and the deletion agree. */
async function prepararEliminacion(
  db: Kysely<Database>,
  ctx: Extract<ContextoProyecto, { estado: 200 }>,
) {
  const { ediciones, ultimaEdicion } = ctx;
  const idEdicion = ultimaEdicion?.idedicion ?? 0;
  const idsAnteriores = ediciones
    .filter((e) => ultimaEdicion != null && e.edicion < ultimaEdicion.edicion)
    .map((e) => e.idedicion);
  const [anteriores, ofertas, secundarios] = await Promise.all([
    idsAnteriores.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select("codigoriesgo")
          .where("idedicion", "in", idsAnteriores)
          .execute()
      : Promise.resolve([]),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .select(["idriesgo", "codriesgo"])
      .where("idedicion", "=", idEdicion)
      .execute(),
    // Linked from any edition (`Riesgo.cls:5766`).
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos as s")
      .innerJoin("gestion_riesgos_legacy.tbriesgos as p", "p.idriesgo", "s.idriesgoprincipal")
      .select("p.idriesgo")
      .where("p.idedicion", "=", idEdicion)
      .execute(),
  ]);
  const normalizar = (codigo: string | null) => codigo?.trim().toLowerCase() || null;
  const codigosAnteriores = new Set(anteriores.map((r) => normalizar(r.codigoriesgo)));
  const idsExternos = new Set(ofertas.map((o) => o.idriesgo));
  const codigosExternos = new Set(ofertas.map((o) => normalizar(o.codriesgo)));
  const idsConSecundarios = new Set(secundarios.map((s) => s.idriesgo));

  return (r: { idriesgo: number; idedicion: number; codigoriesgo: string }) => {
    const codigo = normalizar(r.codigoriesgo);
    return evaluarEliminacionRiesgo({
      esEdicionActiva: ctx.esEdicionActiva && r.idedicion === idEdicion,
      usuarioAutorizado: ctx.puedeModificar,
      haNacidoEnEstaEdicion: !codigosAnteriores.has(codigo),
      provieneDeRiesgoExterno:
        idsExternos.has(r.idriesgo) || (codigo != null && codigosExternos.has(codigo)),
      tieneRiesgosSecundarios: idsConSecundarios.has(r.idriesgo),
    });
  };
}

async function cargarOpcionesRiesgo(
  db: Kysely<Database>,
  identidad: Identidad,
  idProyecto: number,
): Promise<{ estado: 200; datos: OpcionesRiesgoRespuesta } | { estado: 403 | 404; error: string }> {
  const ctx = await cargarContextoAutorizado(db, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  const idEdicionActiva = ultimaEdicion?.idedicion ?? null;

  const [
    suministradoresEdicion,
    bibliotecaRows,
    riesgosEdicion,
    evaluarEliminacion,
    matrizRows,
    areasRows,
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
            "idedicion",
            "codigoriesgo",
            "codigounico",
            "descripcion",
            "estado",
            "fecharetirado",
            "priorizacion",
          ])
          .where("idedicion", "=", idEdicionActiva)
          .orderBy("codigoriesgo", "asc")
          .orderBy("idriesgo", "asc")
          .execute()
      : Promise.resolve([]),
    prepararEliminacion(db, ctx),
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

  const puedeEditar = esEdicionActiva && ctx.puedeModificar;

  const riesgosEliminablesIds = riesgosEdicion
    .filter((r) => evaluarEliminacion(r).permitido)
    .map((r) => r.idriesgo);

  const noRetirados = riesgosEdicion.filter((r) => !esRiesgoRetirado(r));
  const priorizacionesUsadas = noRetirados
    .map((r) => r.priorizacion)
    .filter((p): p is number => p != null && p > 0)
    .sort((a, b) => a - b);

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
      estrategiasMitigacion: [...ESTRATEGIAS_MITIGACION],
      totalNoRetirados: noRetirados.length,
      priorizacionesUsadas,
      riesgosEliminablesIds,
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

/** Actions of each mitigation plan of a risk; a plan without actions does not change its state. */
async function cargarAccionesPorPlan(trx: Kysely<Database>, idRiesgo: number) {
  const acciones = await trx
    .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle as d")
    .innerJoin(
      "gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p",
      "p.idmitigacion",
      "d.idmitigacion",
    )
    .select(["p.idmitigacion", "d.fechainicio", "d.fechafinprevista", "d.fechafinreal"])
    .where("p.idriesgo", "=", idRiesgo)
    .execute();
  const planes = new Map<number, typeof acciones>();
  for (const a of acciones) planes.set(a.idmitigacion, [...(planes.get(a.idmitigacion) ?? []), a]);
  return [...planes.values()];
}

/** Fields of the risk sheet (`RiesgoChangeDetector.cls:32`), plus the origin, which it misses. */
function hayCambios(
  r: Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>,
  body: CrearRiesgoBody,
  descripcion: string,
): boolean {
  const pares = [
    [r.descripcion, descripcion],
    [r.causaraiz, body.causaRaiz],
    [r.entidaddetecta, body.entidadDetecta],
    [r.detectadopor, body.detectadoPor],
    [fechaIso(r.fechadetectado), body.fechaDetectado],
    [r.plazo, body.plazo],
    [r.coste, body.coste],
    [r.calidad, body.calidad],
    [r.vulnerabilidad, body.vulnerabilidad],
    [r.mitigacion, body.mitigacion],
    [r.origen, body.origen],
    [r.codriesgobiblioteca, body.codRiesgoBiblioteca],
    [r.priorizacion, body.priorizacion],
    [r.idriesgoprincipal, body.idRiesgoPrincipal],
  ];
  return pares.some(([antes, ahora]) => String(antes ?? "").trim() !== String(ahora ?? "").trim());
}

/** Creates a risk, or edits `idRiesgo` when it is given. */
async function guardarRiesgoDb(
  trx: Transaction<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number | null,
  body: CrearRiesgoBody,
): Promise<
  | { estado: 200 | 201; datos: RiesgoMutadoResponse }
  | { estado: 400 | 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(trx, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  if (!ctx.puedeModificar) return { estado: 403, error: ERROR_SIN_PERMISO_RIESGO };
  const { proyecto, ediciones, ultimaEdicion, esEdicionActiva, responsablesAutorizados } = ctx;

  const existente =
    idRiesgo == null
      ? null
      : await trx
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .selectAll()
          .where("idriesgo", "=", idRiesgo)
          .executeTakeFirst();
  if (existente === undefined) {
    return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  }
  if (existente && !ediciones.some((e) => e.idedicion === existente.idedicion)) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  if (
    !esEdicionActiva ||
    !ultimaEdicion ||
    (existente && existente.idedicion !== ultimaEdicion.idedicion)
  ) {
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
    listarSuministradoresEdicion(trx, ultimaEdicion.idedicion),
    trx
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
      ? trx
          .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
          .select(["descripcion", "causaraiz", "trasladar", "idriesgo"])
          .where("idedicion", "in", idsEdicionesProyecto)
          .execute()
      : Promise.resolve([]),
    trx
      .selectFrom("gestion_riesgos_legacy.tbriesgosvaloracion")
      .select(["impacto", "vulnerabilidad", "valoracion"])
      .execute(),
    buscarItemBiblioteca(trx, body.codRiesgoBiblioteca),
    resolverUsuarioRed(trx, identidad),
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
    esCreacion: !existente,
    esTecnico: !esDeCalidad(identidad),
    requiereRiesgoDeBiblioteca: requiereBiblioteca,
    idRiesgoActual: existente?.idriesgo ?? null,
    descripcion: body.descripcion,
    causaRaiz: body.causaRaiz,
    fechaDetectado: body.fechaDetectado,
    hoyIso,
    entidadDetecta: body.entidadDetecta,
    detectadoPor: body.detectadoPor,
    entidadDetectaAnterior: existente?.entidaddetecta,
    detectadoPorAnterior: existente?.detectadopor,
    descripcionAnterior: existente?.descripcion,
    causaRaizAnterior: existente?.causaraiz,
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
    priorizacionAnterior: existente?.priorizacion ?? null,
    totalNoRetirados: noRetirados.length,
    priorizacionesUsadasPorOtros: noRetirados
      .filter((r) => r.idriesgo !== existente?.idriesgo)
      .map((r) => r.priorizacion)
      .filter((p): p is number => p != null),
  });

  if (existente && !hayCambios(existente, body, validacion.descripcionResuelta)) {
    return { estado: 409, error: "Ningún cambio que guardar." };
  }
  if (!validacion.ok || !validacion.impactoGlobal || !validacion.valoracion) {
    return {
      estado: validacion.estadoHttp ?? 400,
      error: validacion.errores.join(" "),
    };
  }

  const datosRiesgo = {
    fechadetectado: parsearFechaLocal(body.fechaDetectado),
    detectadopor: body.detectadoPor.trim(),
    entidaddetecta: body.entidadDetecta,
    plazo: body.plazo,
    calidad: body.calidad,
    coste: body.coste,
    impactoglobal: validacion.impactoGlobal,
    vulnerabilidad: body.vulnerabilidad,
    valoracion: validacion.valoracion,
    mitigacion: body.mitigacion.trim(),
    descripcion: validacion.descripcionResuelta,
    ...limpiarCamposAceptacionSiNoAceptar(body.mitigacion, {
      fechamitigacionaceptar: existente?.fechamitigacionaceptar ?? null,
      justificacionaceptacionriesgo: existente?.justificacionaceptacionriesgo ?? null,
      fechajustificacionaceptacionriesgo: existente?.fechajustificacionaceptacionriesgo ?? null,
      fechaaprobacionaceptacionporcalidad: existente?.fechaaprobacionaceptacionporcalidad ?? null,
      fecharechazoaceptacionporcalidad: existente?.fecharechazoaceptacionporcalidad ?? null,
    }),
  };
  const estadoCalculado = calcularEstadoRiesgo(
    { ...existente, ...datosRiesgo },
    existente ? await cargarAccionesPorPlan(trx, existente.idriesgo) : [],
  );
  const pasaAAceptar =
    datosRiesgo.mitigacion === "Aceptar" && existente?.mitigacion?.trim() !== "Aceptar";
  const motivo = motivoEstadoNoGuardable(
    estadoCalculado,
    pasaAAceptar ? existente?.estado : undefined,
  );
  if (motivo) return { estado: 409, error: motivo };

  const requierePlanContingencia = calcularRequierePlanContingencia({
    estado: estadoCalculado,
    valoracion: validacion.valoracion,
  });
  const planContingencia =
    existente &&
    (await trx
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal")
      .select("idcontingencia")
      .where("idriesgo", "=", existente.idriesgo)
      .executeTakeFirst());

  const retip = calcularEstadoRetipificacion({
    requiereBiblioteca,
    codigoAnterior: existente?.codriesgobiblioteca ?? null,
    codigoNuevo: esCodigoRetipificacion(body.codRiesgoBiblioteca)
      ? CODIGO_BIBLIOTECA_RETIPIFICAR
      : (itemBiblioteca?.codigo ?? body.codRiesgoBiblioteca),
    fechaRetipificadoAnterior: fechaIso(existente?.fechariesgoretipificado),
    hoyIso,
  });

  const codigoRiesgo =
    existente?.codigoriesgo ??
    siguienteCodigoRiesgoEnEdicion(riesgosEdicion.map((r) => r.codigoriesgo));
  const codigoUnico =
    existente?.codigounico ?? calcularCodigoUnico(proyecto.idproyecto, codigoRiesgo);

  const valores = {
    ...datosRiesgo,
    contingencia: planContingencia ? "Sí" : "No", // `Riesgo.cls:2592`
    requiereplancontingencia: requierePlanContingencia,
    causaraiz: body.causaRaiz?.trim() || null,
    estado: estadoCalculado,
    fechaestado: hoyIso, // Also when editing (`Riesgo.cls:5375`).
    priorizacion: body.priorizacion ?? null,
    requiereriesgodebiblioteca: requiereBiblioteca ? "Sí" : "No",
    codriesgobiblioteca: retip.codRiesgoBiblioteca,
    riesgopendienteretipificacion: retip.riesgoPendienteRetipificacion,
    fechariesgopararetipificar: parsearFechaLocal(retip.fechaRiesgoParaRetipificar),
    fechariesgoretipificado: parsearFechaLocal(retip.fechaRiesgoRetipificado),
    origen: body.origen,
    hayerrorenriesgo: "No",
    idriesgoprincipal: body.idRiesgoPrincipal ?? null,
  };
  if (existente) {
    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgos")
      .set(valores)
      .where("idriesgo", "=", existente.idriesgo)
      .execute();
  }
  const { idriesgo } =
    existente ??
    (await trx
      .insertInto("gestion_riesgos_legacy.tbriesgos")
      .values({
        ...valores,
        idedicion: ultimaEdicion.idedicion,
        codigounico: codigoUnico,
        codigoriesgo: codigoRiesgo,
      })
      .returning("idriesgo")
      .executeTakeFirstOrThrow());

  const fechaMax = await registrarActualizacionEdicionTrx(trx, {
    proyecto,
    ediciones,
    edicionActiva: ultimaEdicion,
    usuarioRed,
    ahora,
    hoyIso,
  });

  return {
    estado: existente ? 200 : 201,
    datos: {
      idRiesgo: idriesgo,
      idEdicion: ultimaEdicion.idedicion,
      codigoRiesgo,
      codigoUnico,
      impactoGlobal: validacion.impactoGlobal,
      valoracion: validacion.valoracion,
      requierePlanContingencia: requierePlanContingencia === "Sí",
      riesgoPendienteRetipificacion: retip.riesgoPendienteRetipificacion === "Sí",
      fechaMaxProximaPublicacion: fechaMax,
    },
  };
}

/**
 * Deletes a risk (`Riesgo.cls:3881`). As the legacy, it neither stamps the edition nor renumbers
 * priorities, and it keeps the rows of `tbriesgosmaterializaciones`.
 */
async function eliminarRiesgoDb(
  trx: Transaction<Database>,
  identidad: Identidad,
  idProyecto: number,
  idRiesgo: number,
): Promise<
  { estado: 200; datos: RiesgoEliminadoResponse } | { estado: 403 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoAutorizado(trx, identidad, idProyecto);
  if (ctx.estado !== 200) return ctx;
  if (!ctx.puedeModificar) return { estado: 403, error: ERROR_SIN_PERMISO_RIESGO };

  const riesgo = await trx
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .select(["idriesgo", "idedicion", "codigoriesgo"])
    .where("idriesgo", "=", idRiesgo)
    .executeTakeFirst();
  if (!riesgo) return { estado: 404, error: "No se ha encontrado el riesgo solicitado." };
  const edicion = ctx.ediciones.find((e) => e.idedicion === riesgo.idedicion);
  if (!edicion) {
    return { estado: 404, error: "El riesgo solicitado no pertenece a esta gestión de riesgo." };
  }

  const { permitido, motivo, estadoHttp } = (await prepararEliminacion(trx, ctx))(riesgo);
  if (!permitido) return { estado: estadoHttp ?? 409, error: motivo ?? ERROR_EDICION_NO_ACTIVA };

  // No foreign key reaches the annexes; plans and their actions go in cascade with the risk.
  await trx
    .deleteFrom("gestion_riesgos_legacy.tbanexos")
    .where("idriesgo", "=", idRiesgo)
    .execute();
  await trx
    .deleteFrom("gestion_riesgos_legacy.tbriesgos")
    .where("idriesgo", "=", idRiesgo)
    .execute();

  return {
    estado: 200,
    datos: {
      eliminado: true,
      idRiesgo,
      idEdicion: edicion.idedicion,
      fechaMaxProximaPublicacion: fechaIso(
        edicion.fechamaxproximapublicacion ?? ctx.proyecto.fechamaxproximapublicacion,
      ),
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
    const res = await conProyectoBloqueado(db, params.data.id, (trx) =>
      guardarRiesgoDb(trx, identidad, params.data.id, null, body.data),
    );
    if (!("datos" in res)) return reply.code(res.estado).send({ error: res.error });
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
    const res = await conProyectoBloqueado(db, params.data.id, (trx) =>
      guardarRiesgoDb(trx, identidad, params.data.id, params.data.riesgoId, body.data),
    );
    if (!("datos" in res)) return reply.code(res.estado).send({ error: res.error });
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
    const res = await conProyectoBloqueado(db, params.data.id, (trx) =>
      eliminarRiesgoDb(trx, identidad, params.data.id, params.data.riesgoId),
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
