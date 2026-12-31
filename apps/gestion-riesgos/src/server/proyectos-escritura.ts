import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type ActualizarGestionBody,
  type ActualizarRiesgoOfertaBody,
  actualizarGestionBodySchema,
  actualizarRiesgoOfertaBodySchema,
  type BuscarExpedientesResponse,
  buscarExpedientesQuerySchema,
  type CrearGestionBody,
  type CrearRiesgoOfertaBody,
  crearGestionBodySchema,
  crearRiesgoOfertaBodySchema,
  type DatosExpediente,
  type ExpedienteCandidato,
  type GestionEliminadaResponse,
  type GestionMutadaResponse,
  type RiesgoOfertaEliminadoResponse,
  type RiesgoOfertaMutadoResponse,
} from "../shared/proyectos-escritura.js";
import type { Database } from "./db.js";
import { esDeCalidad } from "./identidad.js";
import {
  calcularFechaMaxPrimeraEdicion,
  calcularNombreParaNodo,
  calcularNombreProyecto,
  detectarEnUte,
  esRiesgoBibliotecaParaRetipificar,
  mismoTextoNormalizado,
  siguienteCodigoRiesgo,
  siguienteCodigoRiesgoOferta,
  validarDatosGestion,
  validarRiesgoOferta,
} from "./proyectos-escritura-logica.js";
import { escaparLike, esSi, fechaIso } from "./publicabilidad.js";

const ID_APLICACION_RIESGOS = 5;
const LIMITE_EXPEDIENTES = 50;

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const SOLO_VER_COMO =
  "En modo «Ver como» solo se permite consultar; no puede modificar datos.";
export const SOLO_CALIDAD_PROYECTOS =
  "Solo los perfiles de Calidad y Administrador pueden gestionar proyectos y riesgos de oferta.";
const SOLO_EDICION_UNO =
  "Solo se pueden gestionar riesgos de oferta cuando la edición activa es la edición 1 sin publicar.";

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const paramsExpedienteSchema = z.object({
  idExpediente: z.coerce.number().int().positive(),
});

const paramsRiesgoOfertaSchema = z.object({
  id: z.coerce.number().int().positive(),
  idRiesgoExt: z.coerce.number().int().positive(),
});

function exigirEscrituraCalidad(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion?.modo === "ver") {
    reply.code(403).send({ error: SOLO_VER_COMO });
    return false;
  }
  if (!esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: SOLO_CALIDAD_PROYECTOS });
    return false;
  }
  return true;
}

function exigirConsultaCalidad(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (!esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: SOLO_CALIDAD_PROYECTOS });
    return false;
  }
  return true;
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

function primerErrorZod(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Los datos enviados no son válidos.";
}

/** Loads distinct user names authorized in Lanzadera for Gestión de Riesgos (idaplicacion = 5). */
export async function listarTecnicosDropdown(db: Kysely<Database>): Promise<string[]> {
  const conPermiso = await db
    .selectFrom("lanzadera_legacy.tbusuariosaplicaciones as u")
    .innerJoin(
      "lanzadera_legacy.tbusuariosaplicacionespermisos as p",
      "p.correousuario",
      "u.correousuario",
    )
    .select("u.nombre")
    .where("p.idaplicacion", "=", ID_APLICACION_RIESGOS)
    .where("u.nombre", "is not", null)
    .orderBy("u.nombre", "asc")
    .execute();

  const nombresPermiso = Array.from(
    new Set(conPermiso.map((r) => r.nombre?.trim() ?? "").filter((n) => n.length > 0)),
  );
  if (nombresPermiso.length > 0) return nombresPermiso;

  const todos = await db
    .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
    .select("nombre")
    .where("nombre", "is not", null)
    .orderBy("nombre", "asc")
    .execute();

  return Array.from(new Set(todos.map((r) => r.nombre?.trim() ?? "").filter((n) => n.length > 0)));
}

async function enriquecerExpedientes(
  db: Kysely<Database>,
  filas: readonly {
    idexpediente: number;
    codexp: string | null;
    codexplargo: string | null;
    codproyecto: string | null;
    nemotecnico: string | null;
    titulo: string | null;
    codigoactividad: string | null;
    fechainiciocontrato: Date | null;
    fechafincontrato: Date | null;
    fechafirmacontrato: Date | null;
    idresponsablecalidad: number | null;
  }[],
): Promise<ExpedienteCandidato[]> {
  if (filas.length === 0) return [];

  const ids = filas.map((f) => f.idexpediente);
  const idsCalidad = Array.from(
    new Set(
      filas.map((f) => f.idresponsablecalidad).filter((id): id is number => id != null && id > 0),
    ),
  );

  const [proyectosRows, juridicasRows, responsablesRows, calidadRows] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idproyecto", "idexpediente", "ordinal"])
      .where("idexpediente", "in", ids)
      .orderBy("idproyecto", "asc")
      .execute(),
    db
      .selectFrom("expedientes_legacy.tbexpedientesjuridicas as ej")
      .innerJoin("expedientes_legacy.tbjuridicas as j", "j.idjuridica", "ej.idjuridica")
      .select(["ej.idexpediente", "j.juridica"])
      .where("ej.idexpediente", "in", ids)
      .orderBy("j.juridica", "asc")
      .execute(),
    db
      .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
      .leftJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
      .select(["r.idexpediente", "r.idusuario", "u.nombre"])
      .where("r.idexpediente", "in", ids)
      .orderBy("u.nombre", "asc")
      .orderBy("r.idusuario", "asc")
      .execute(),
    idsCalidad.length > 0
      ? db
          .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
          .select(["id", "nombre"])
          .where("id", "in", idsCalidad)
          .execute()
      : Promise.resolve([]),
  ]);

  const proyectosPorExp = new Map<number, { idproyecto: number; ordinal: number | null }[]>();
  for (const p of proyectosRows) {
    if (p.idexpediente == null) continue;
    const lista = proyectosPorExp.get(p.idexpediente) ?? [];
    lista.push({ idproyecto: p.idproyecto, ordinal: p.ordinal });
    proyectosPorExp.set(p.idexpediente, lista);
  }

  const juridicasPorExp = new Map<number, string[]>();
  for (const j of juridicasRows) {
    if (j.idexpediente == null) continue;
    const lista = juridicasPorExp.get(j.idexpediente) ?? [];
    if (j.juridica.trim()) lista.push(j.juridica.trim());
    juridicasPorExp.set(j.idexpediente, lista);
  }

  const responsablesPorExp = new Map<number, string[]>();
  for (const r of responsablesRows) {
    const lista = responsablesPorExp.get(r.idexpediente) ?? [];
    const nombre = r.nombre?.trim() || `Usuario #${r.idusuario}`;
    lista.push(nombre);
    responsablesPorExp.set(r.idexpediente, lista);
  }

  const calidadPorId = new Map<number, string>();
  for (const u of calidadRows) {
    if (u.nombre?.trim()) calidadPorId.set(u.id, u.nombre.trim());
  }

  return filas.map((e) => {
    const codExp = e.codexp?.trim() || e.codproyecto?.trim() || `EXP-${e.idexpediente}`;
    const juridicas = (juridicasPorExp.get(e.idexpediente) ?? []).join(", ");
    const responsables = responsablesPorExp.get(e.idexpediente) ?? [];
    const existentes = proyectosPorExp.get(e.idexpediente) ?? [];
    const maxOrdinal = existentes.reduce((acc, p) => Math.max(acc, p.ordinal ?? 1), 0);
    const siguienteOrdinal =
      existentes.length > 0 ? Math.max(maxOrdinal, existentes.length) + 1 : 1;

    return {
      idExpediente: e.idexpediente,
      codExp,
      codExpLargo: e.codexplargo?.trim() || null,
      nemotecnico: e.nemotecnico?.trim() || null,
      titulo: e.titulo?.trim() || null,
      codigoActividad: e.codigoactividad?.trim() || null,
      juridicas,
      enUteSugerido: detectarEnUte(juridicas),
      codigoDocumentoSugerido: `GR-${codExp}`,
      responsableCalidad:
        e.idresponsablecalidad != null ? (calidadPorId.get(e.idresponsablecalidad) ?? null) : null,
      responsablesCount: responsables.length,
      responsablesAutorizados: responsables,
      fechaInicioContrato: fechaIso(e.fechainiciocontrato),
      fechaFinContrato: fechaIso(e.fechafincontrato),
      fechaFirmaContrato: fechaIso(e.fechafirmacontrato) ?? fechaIso(e.fechainiciocontrato),
      yaTieneGestion: existentes.length > 0,
      idProyectoExistente: existentes[0]?.idproyecto ?? null,
      siguienteOrdinal,
    };
  });
}

async function buscarExpedientesDb(
  db: Kysely<Database>,
  q: string,
): Promise<BuscarExpedientesResponse> {
  const [filas, tecnicos] = await Promise.all([
    (() => {
      let consulta = db
        .selectFrom("expedientes_legacy.tbexpedientes")
        .select([
          "idexpediente",
          "codexp",
          "codexplargo",
          "codproyecto",
          "nemotecnico",
          "titulo",
          "codigoactividad",
          "fechainiciocontrato",
          "fechafincontrato",
          "fechafirmacontrato",
          "idresponsablecalidad",
        ]);

      if (q) {
        const patron = `%${escaparLike(q)}%`;
        const idNumerico = /^\d+$/.test(q) ? Number(q) : null;
        consulta = consulta.where((eb) => {
          const conds = [
            sql<boolean>`codexp ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`codexplargo ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`codproyecto ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`nemotecnico ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`titulo ILIKE ${patron} ESCAPE '\\'`,
          ];
          if (idNumerico != null && Number.isSafeInteger(idNumerico)) {
            conds.unshift(sql<boolean>`idexpediente = ${idNumerico}`);
          }
          return eb.or(conds);
        });
      }

      return consulta.orderBy("idexpediente", "desc").limit(LIMITE_EXPEDIENTES).execute();
    })(),
    listarTecnicosDropdown(db),
  ]);

  const expedientes = await enriquecerExpedientes(db, filas);
  return { total: expedientes.length, expedientes, tecnicos };
}

async function obtenerDatosExpedienteDb(
  db: Kysely<Database>,
  idExpediente: number,
): Promise<DatosExpediente | null> {
  const fila = await db
    .selectFrom("expedientes_legacy.tbexpedientes")
    .select([
      "idexpediente",
      "codexp",
      "codexplargo",
      "codproyecto",
      "nemotecnico",
      "titulo",
      "codigoactividad",
      "fechainiciocontrato",
      "fechafincontrato",
      "fechafirmacontrato",
      "idresponsablecalidad",
    ])
    .where("idexpediente", "=", idExpediente)
    .executeTakeFirst();

  if (!fila) return null;
  const [enriquecido] = await enriquecerExpedientes(db, [fila]);
  return enriquecido ?? null;
}

async function crearGestionDb(
  trx: Transaction<Database>,
  usuarioNombre: string,
  body: CrearGestionBody,
): Promise<
  { estado: 201; datos: GestionMutadaResponse } | { estado: 400 | 404 | 409; error: string }
> {
  // Two creations on the same expediente take turns, so each one sees the ordinal of the other.
  // There may be no project row to lock yet, hence an advisory lock on the expediente.
  await sql`
    SELECT pg_advisory_xact_lock(hashtext('gestion-riesgos.alta-gestion'), ${body.idExpediente}::int)
  `.execute(trx);

  const [expediente, responsablesRows, proyectosExistentes] = await Promise.all([
    trx
      .selectFrom("expedientes_legacy.tbexpedientes")
      .select(["idexpediente", "codexp"])
      .where("idexpediente", "=", body.idExpediente)
      .executeTakeFirst(),
    trx
      .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
      .leftJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
      .select(["r.idusuario", "u.nombre"])
      .where("r.idexpediente", "=", body.idExpediente)
      .orderBy("u.nombre", "asc")
      .execute(),
    trx
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idproyecto", "ordinal"])
      .where("idexpediente", "=", body.idExpediente)
      .execute(),
  ]);

  if (!expediente) {
    return { estado: 404, error: "El expediente seleccionado no existe." };
  }

  const maxOrdinal = proyectosExistentes.reduce((acc, p) => Math.max(acc, p.ordinal ?? 1), 0);
  const ordinal =
    proyectosExistentes.length > 0 ? Math.max(maxOrdinal, proyectosExistentes.length) + 1 : 1;
  const nombreProyectoFinal = calcularNombreProyecto(body.nombreProyecto, ordinal);

  const validacion = validarDatosGestion({
    proyecto: body.proyecto,
    juridica: body.juridica,
    nombreProyecto: nombreProyectoFinal,
    codigoDocumento: body.codigoDocumento,
    nombreUsuarioCalidad: body.nombreUsuarioCalidad,
    elaborado: body.elaborado,
    revisado: body.revisado,
    aprobado: body.aprobado,
    paraInformeAvisos: body.paraInformeAvisos,
    enUte: body.enUte,
    tieneResponsablesAutorizados: responsablesRows.length > 0,
    existeOtroProyectoEnExpediente: proyectosExistentes.length > 0,
  });

  if (!validacion.ok) {
    const estado = validacion.conflictoDuplicado && validacion.errores.length === 1 ? 409 : 400;
    return { estado, error: validacion.errores.join(" ") };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const fechaMaxIso = calcularFechaMaxPrimeraEdicion(hoyIso, hoyIso);
  const fechaMaxDate = parsearFechaLocal(fechaMaxIso);
  const fechaPrevistaCierreDate = parsearFechaLocal(body.fechaPrevistaCierre);
  const nombreParaNodo = calcularNombreParaNodo(
    nombreProyectoFinal,
    body.paraInformeAvisos,
    ordinal,
  );
  const cadenaAutorizados = responsablesRows
    .map((r) => r.nombre?.trim())
    .filter((n): n is string => Boolean(n))
    .join(";");

  const proyectoInsertado = await trx
    .insertInto("gestion_riesgos_legacy.tbproyectos")
    .values({
      idexpediente: body.idExpediente,
      proyecto: body.proyecto,
      juridica: body.juridica,
      nombreproyecto: nombreProyectoFinal,
      cliente: body.cliente?.trim() || null,
      fechaprevistacierre: fechaPrevistaCierreDate,
      fechacierre: null,
      fecharegistroinicial: ahora,
      elaborado: body.elaborado,
      revisado: body.revisado,
      aprobado: body.aprobado,
      codigodocumento: body.codigoDocumento,
      parainformeavisos: body.paraInformeAvisos,
      fechafirmacontrato: body.fechaFirmaContrato?.trim() || null,
      riesgosdelaoferta: "No",
      riesgosdelsubcontratista: "No",
      nombreusuariocalidad: body.nombreUsuarioCalidad,
      enute: body.enUte,
      fechamaxproximapublicacion: fechaMaxDate,
      requiereriesgodebiblioteca: "Sí",
      correorac: body.correoRac?.trim() || null,
      ordinal,
      cadenanombreautorizados: cadenaAutorizados || null,
      nombreparanodo: nombreParaNodo,
    })
    .returning("idproyecto")
    .executeTakeFirstOrThrow();

  const edicionInsertada = await trx
    .insertInto("gestion_riesgos_legacy.tbproyectosediciones")
    .values({
      idproyecto: proyectoInsertado.idproyecto,
      fechaedicion: ahora,
      edicion: 1,
      elaborado: body.elaborado,
      revisado: body.revisado,
      aprobado: body.aprobado,
      fechapublicacion: null,
      entregadoaclienteorac: "No",
      comentarios: null,
      permitidoimprimirexcel: "Sí",
      iddocumentoagedo: null,
      nombrearchivoinforme: null,
      fechamaxproximapublicacion: fechaMaxDate,
      fechapreparadaparapublicar: null,
      usuarioproponepublicar: null,
      propuestarechazadaporcalidadfecha: null,
      propuestarechazadaporcalidadmotivo: null,
      usuariocalidadrechazapropuesta: null,
      notascalidadparapublicar: null,
      fechaultimocambio: ahora,
      usuarioultimocambio: usuarioNombre,
      propuestaesultimaedicion: 0,
    })
    .returning("idedicion")
    .executeTakeFirstOrThrow();

  return {
    estado: 201,
    datos: {
      idProyecto: proyectoInsertado.idproyecto,
      idEdicion: edicionInsertada.idedicion,
      nombreProyecto: nombreProyectoFinal,
      fechaMaxProximaPublicacion: fechaMaxIso,
    },
  };
}

async function actualizarGestionDb(
  db: Kysely<Database>,
  usuarioNombre: string,
  idProyecto: number,
  body: ActualizarGestionBody,
): Promise<
  { estado: 200; datos: GestionMutadaResponse } | { estado: 400 | 404 | 409; error: string }
> {
  const [proyecto, ediciones] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .selectAll()
      .where("idproyecto", "=", idProyecto)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select(["idedicion", "edicion", "fechapublicacion", "fechamaxproximapublicacion"])
      .where("idproyecto", "=", idProyecto)
      .orderBy("edicion", "desc")
      .orderBy("idedicion", "desc")
      .execute(),
  ]);

  if (!proyecto) {
    return { estado: 404, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }

  const idExpediente =
    proyecto.idexpediente != null && proyecto.idexpediente > 0 ? proyecto.idexpediente : null;

  const [responsablesRows, otrosProyectos] = await Promise.all([
    idExpediente != null
      ? db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
          .leftJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
          .select(["r.idusuario", "u.nombre"])
          .where("r.idexpediente", "=", idExpediente)
          .orderBy("u.nombre", "asc")
          .execute()
      : Promise.resolve([]),
    idExpediente != null
      ? db
          .selectFrom("gestion_riesgos_legacy.tbproyectos")
          .select("idproyecto")
          .where("idexpediente", "=", idExpediente)
          .where("idproyecto", "!=", idProyecto)
          .where("parainformeavisos", "=", "Sí")
          .execute()
      : Promise.resolve([]),
  ]);

  const tieneResponsables =
    responsablesRows.length > 0 || Boolean(proyecto.cadenanombreautorizados?.trim());

  const validacion = validarDatosGestion({
    proyecto: body.proyecto,
    juridica: body.juridica,
    nombreProyecto: body.nombreProyecto,
    codigoDocumento: body.codigoDocumento,
    nombreUsuarioCalidad: body.nombreUsuarioCalidad,
    elaborado: body.elaborado,
    revisado: body.revisado,
    aprobado: body.aprobado,
    paraInformeAvisos: body.paraInformeAvisos,
    enUte: body.enUte,
    tieneResponsablesAutorizados: tieneResponsables,
    existeOtroProyectoEnExpediente: otrosProyectos.length > 0,
  });

  if (!validacion.ok) {
    const estado = validacion.conflictoDuplicado && validacion.errores.length === 1 ? 409 : 400;
    return { estado, error: validacion.errores.join(" ") };
  }

  const edicionActiva = ediciones.find((e) => e.fechapublicacion == null) ?? null;
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  let fechaMaxDate: Date | null =
    edicionActiva?.fechamaxproximapublicacion ?? proyecto.fechamaxproximapublicacion;
  if (edicionActiva && edicionActiva.edicion === 1) {
    const registroIso = fechaIso(proyecto.fecharegistroinicial) ?? hoyIso;
    fechaMaxDate = parsearFechaLocal(calcularFechaMaxPrimeraEdicion(registroIso, hoyIso));
  }

  const ordinal = proyecto.ordinal != null && proyecto.ordinal > 0 ? proyecto.ordinal : 1;
  const nombreParaNodo = calcularNombreParaNodo(
    body.nombreProyecto,
    body.paraInformeAvisos,
    ordinal,
  );
  const cadenaAutorizados =
    responsablesRows.length > 0
      ? responsablesRows
          .map((r) => r.nombre?.trim())
          .filter((n): n is string => Boolean(n))
          .join(";")
      : proyecto.cadenanombreautorizados;

  const fechaPrevistaCierreDate =
    body.fechaPrevistaCierre === undefined
      ? proyecto.fechaprevistacierre
      : parsearFechaLocal(body.fechaPrevistaCierre);
  const fechaFirmaContratoFinal =
    body.fechaFirmaContrato === undefined
      ? proyecto.fechafirmacontrato
      : body.fechaFirmaContrato?.trim() || null;

  await db.transaction().execute(async (trx) => {
    // Preserve `fecharegistroinicial` and `requiereriesgodebiblioteca` untouched.
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectos")
      .set({
        proyecto: body.proyecto,
        nombreproyecto: body.nombreProyecto,
        juridica: body.juridica,
        cliente: body.cliente === undefined ? proyecto.cliente : body.cliente?.trim() || null,
        codigodocumento: body.codigoDocumento,
        nombreusuariocalidad: body.nombreUsuarioCalidad,
        elaborado: body.elaborado,
        revisado: body.revisado,
        aprobado: body.aprobado,
        parainformeavisos: body.paraInformeAvisos,
        enute: body.enUte,
        correorac:
          body.correoRac === undefined ? proyecto.correorac : body.correoRac?.trim() || null,
        fechaprevistacierre: fechaPrevistaCierreDate,
        fechafirmacontrato: fechaFirmaContratoFinal,
        fechamaxproximapublicacion: fechaMaxDate,
        nombreparanodo: nombreParaNodo,
        cadenanombreautorizados: cadenaAutorizados,
      })
      .where("idproyecto", "=", idProyecto)
      .execute();

    if (edicionActiva) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
        .set({
          elaborado: body.elaborado,
          revisado: body.revisado,
          aprobado: body.aprobado,
          fechamaxproximapublicacion: fechaMaxDate,
          fechaultimocambio: ahora,
          usuarioultimocambio: usuarioNombre,
        })
        .where("idedicion", "=", edicionActiva.idedicion)
        .execute();
    }
  });

  return {
    estado: 200,
    datos: {
      idProyecto,
      idEdicion: edicionActiva?.idedicion ?? null,
      nombreProyecto: body.nombreProyecto,
      fechaMaxProximaPublicacion: fechaIso(fechaMaxDate),
    },
  };
}

async function eliminarGestionDb(
  db: Kysely<Database>,
  idProyecto: number,
): Promise<{ estado: 200; datos: GestionEliminadaResponse } | { estado: 404; error: string }> {
  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectos")
    .select("idproyecto")
    .where("idproyecto", "=", idProyecto)
    .executeTakeFirst();

  if (!existente) {
    return { estado: 404, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }

  await db.transaction().execute(async (trx) => {
    const ediciones = await trx
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("idedicion")
      .where("idproyecto", "=", idProyecto)
      .execute();
    const idsEdicion = ediciones.map((e) => e.idedicion);

    if (idsEdicion.length > 0) {
      const riesgos = await trx
        .selectFrom("gestion_riesgos_legacy.tbriesgos")
        .select("idriesgo")
        .where("idedicion", "in", idsEdicion)
        .execute();
      const idsRiesgo = riesgos.map((r) => r.idriesgo);

      await trx
        .deleteFrom("gestion_riesgos_legacy.tbproyectoedicionescorreorevision")
        .where("idedicion", "in", idsEdicion)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where((eb) => {
          const condiciones = [
            eb("idproyecto", "=", idProyecto),
            eb("idedicion", "in", idsEdicion),
          ];
          if (idsRiesgo.length > 0) {
            condiciones.push(eb("idriesgo", "in", idsRiesgo));
          }
          return eb.or(condiciones);
        })
        .execute();
    } else {
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where("idproyecto", "=", idProyecto)
        .execute();
    }
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbultimoproyecto")
      .where("idproyecto", "=", idProyecto)
      .execute();
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbproyectos")
      .where("idproyecto", "=", idProyecto)
      .execute();
  });

  return { estado: 200, datos: { eliminado: true, idProyecto } };
}

async function cargarContextoEdicionUnoOferta(db: Kysely<Database>, idProyecto: number) {
  const [proyecto, ediciones] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idproyecto", "proyecto", "juridica", "requiereriesgodebiblioteca"])
      .where("idproyecto", "=", idProyecto)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select(["idedicion", "edicion", "fechapublicacion"])
      .where("idproyecto", "=", idProyecto)
      .orderBy("edicion", "desc")
      .orderBy("idedicion", "desc")
      .execute(),
  ]);

  if (!proyecto) {
    return { estado: 404 as const, error: "No se ha encontrado la gestión de riesgo solicitada." };
  }

  const ultima = ediciones[0];
  if (ultima?.edicion !== 1 || ultima.fechapublicacion != null) {
    return { estado: 409 as const, error: SOLO_EDICION_UNO };
  }

  return { estado: 200 as const, proyecto, edicion: ultima };
}

async function buscarRiesgoBiblioteca(db: Kysely<Database>, codigo: string | null | undefined) {
  const limpio = codigo?.trim();
  if (!limpio) return null;
  return (
    (await db
      .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
      .select(["idriesgotipo", "codigo", "tipo", "familia", "activo"])
      .where(sql<boolean>`lower(codigo) = lower(${limpio})`)
      .executeTakeFirst()) ?? null
  );
}

async function crearRiesgoOfertaDb(
  db: Kysely<Database>,
  usuarioNombre: string,
  idProyecto: number,
  body: CrearRiesgoOfertaBody,
): Promise<
  { estado: 201; datos: RiesgoOfertaMutadoResponse } | { estado: 400 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoEdicionUnoOferta(db, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, edicion } = ctx;

  const [ofertasExistentes, riesgosExistentes, bibliotecaRow] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .select(["idriesgoext", "codriesgo", "descripcion"])
      .where("idedicion", "=", edicion.idedicion)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "codigoriesgo", "descripcion"])
      .where("idedicion", "=", edicion.idedicion)
      .execute(),
    buscarRiesgoBiblioteca(db, body.codRiesgoBiblioteca),
  ]);

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const requiereBiblioteca = esSi(proyecto.requiereriesgodebiblioteca);
  const codBibLimpio = body.codRiesgoBiblioteca?.trim() || null;

  const esRetipificar = bibliotecaRow
    ? esRiesgoBibliotecaParaRetipificar(bibliotecaRow)
    : esRiesgoBibliotecaParaRetipificar({ codigo: codBibLimpio });

  if (codBibLimpio && !esRetipificar && !bibliotecaRow) {
    return {
      estado: 400,
      error: "El código de riesgo de biblioteca seleccionado no existe en el catálogo.",
    };
  }

  const validacion = validarRiesgoOferta({
    esEdicionUnoActiva: true,
    descripcion: body.descripcion,
    causaRaiz: body.causaRaiz,
    fechaDetectado: body.fechaDetectado,
    hoyIso,
    trasladar: body.trasladar,
    motivoNoIntegrado: body.motivoNoIntegrado,
    requiereRiesgoDeBiblioteca: requiereBiblioteca,
    codRiesgoBiblioteca: codBibLimpio,
    esRiesgoBibliotecaParaRetipificar: esRetipificar,
    existeDuplicadoEnOferta: ofertasExistentes.some((o) =>
      mismoTextoNormalizado(o.descripcion, body.descripcion),
    ),
    existeDuplicadoEnRiesgosEdicion: riesgosExistentes.some((r) =>
      mismoTextoNormalizado(r.descripcion, body.descripcion),
    ),
  });

  if (!validacion.ok) {
    const estado = validacion.conflictoDuplicado && validacion.errores.length === 1 ? 409 : 400;
    return { estado, error: validacion.errores.join(" ") };
  }

  const codRiesgoOferta = siguienteCodigoRiesgoOferta(
    ofertasExistentes.map((o) => o.codriesgo ?? ""),
  );
  const fechaDetectadoDate = parsearFechaLocal(body.fechaDetectado);
  const prefijoProyecto = proyecto.proyecto?.trim() || `PRY-${proyecto.idproyecto}`;

  const resultado = await db.transaction().execute(async (trx) => {
    let idRiesgoTrasladado: number | null = null;
    let codigoRiesgoTrasladado: string | null = null;

    if (body.trasladar === "Sí") {
      const codigoRiesgo = siguienteCodigoRiesgo(riesgosExistentes.map((r) => r.codigoriesgo));
      const riesgoInsertado = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgos")
        .values({
          idedicion: edicion.idedicion,
          codigounico: `${prefijoProyecto}-${codigoRiesgo}`,
          codigoriesgo: codigoRiesgo,
          fechadetectado: fechaDetectadoDate,
          detectadopor: usuarioNombre,
          entidaddetecta: proyecto.juridica,
          plazo: null,
          calidad: null,
          coste: null,
          impactoglobal: null,
          vulnerabilidad: null,
          valoracion: null,
          mitigacion: null,
          contingencia: null,
          requiereplancontingencia: "No",
          descripcion: body.descripcion,
          causaraiz: body.causaRaiz?.trim() || null,
          estado: "Abierto",
          fechaestado: hoyIso,
          priorizacion: null,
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
          codriesgobiblioteca: bibliotecaRow?.codigo?.trim() || codBibLimpio,
          riesgopendienteretipificacion: "No",
          origen: "Oferta",
          hayerrorenriesgo: "No",
          idriesgoprincipal: null,
        })
        .returning(["idriesgo", "codigoriesgo"])
        .executeTakeFirstOrThrow();

      idRiesgoTrasladado = riesgoInsertado.idriesgo;
      codigoRiesgoTrasladado = riesgoInsertado.codigoriesgo;
    }

    const ofertaInsertada = await trx
      .insertInto("gestion_riesgos_legacy.tbriesgosaintegrar")
      .values({
        codriesgo: codRiesgoOferta,
        idriesgo: idRiesgoTrasladado,
        origen: body.origen?.trim() || "Oferta",
        idedicion: edicion.idedicion,
        descripcion: body.descripcion,
        causaraiz: body.causaRaiz?.trim() || null,
        fechadetectado: fechaDetectadoDate,
        fechaaltaregistro: ahora,
        usuarioregistra: usuarioNombre,
        motivonointegrado: body.trasladar === "No" ? body.motivoNoIntegrado?.trim() || null : null,
        fechamotivo: body.trasladar === "No" ? ahora : null,
        trasladar: body.trasladar,
        suministrador: null,
        pedido: null,
        proveedorpedido: null,
        causariesgopedido: null,
        requiereriesgodebiblioteca: requiereBiblioteca ? "Sí" : "No",
        codriesgobiblioteca: bibliotecaRow?.codigo?.trim() || codBibLimpio,
        riesgopendienteretipificacion: "No",
      })
      .returning(["idriesgoext", "codriesgo"])
      .executeTakeFirstOrThrow();

    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectos")
      .set({ riesgosdelaoferta: "Sí" })
      .where("idproyecto", "=", proyecto.idproyecto)
      .execute();

    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({ fechaultimocambio: ahora, usuarioultimocambio: usuarioNombre })
      .where("idedicion", "=", edicion.idedicion)
      .execute();

    return {
      idRiesgoExt: ofertaInsertada.idriesgoext,
      codRiesgo: ofertaInsertada.codriesgo ?? codRiesgoOferta,
      idEdicion: edicion.idedicion,
      idRiesgoTrasladado,
      codigoRiesgoTrasladado,
      trasladar: body.trasladar === "Sí",
    };
  });

  return { estado: 201, datos: resultado };
}

async function actualizarRiesgoOfertaDb(
  db: Kysely<Database>,
  usuarioNombre: string,
  idProyecto: number,
  idRiesgoExt: number,
  body: ActualizarRiesgoOfertaBody,
): Promise<
  { estado: 200; datos: RiesgoOfertaMutadoResponse } | { estado: 400 | 404 | 409; error: string }
> {
  const ctx = await cargarContextoEdicionUnoOferta(db, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { proyecto, edicion } = ctx;

  const [actual, ofertasExistentes, riesgosExistentes, bibliotecaRow] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .selectAll()
      .where("idriesgoext", "=", idRiesgoExt)
      .where("idedicion", "=", edicion.idedicion)
      .executeTakeFirst(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .select(["idriesgoext", "codriesgo", "descripcion"])
      .where("idedicion", "=", edicion.idedicion)
      .execute(),
    db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "codigoriesgo", "descripcion"])
      .where("idedicion", "=", edicion.idedicion)
      .execute(),
    buscarRiesgoBiblioteca(db, body.codRiesgoBiblioteca),
  ]);

  if (!actual) {
    return {
      estado: 404,
      error: "No se ha encontrado el riesgo de oferta solicitado en la edición 1.",
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const requiereBiblioteca = esSi(proyecto.requiereriesgodebiblioteca);
  const codBibLimpio = body.codRiesgoBiblioteca?.trim() || null;

  const esRetipificar = bibliotecaRow
    ? esRiesgoBibliotecaParaRetipificar(bibliotecaRow)
    : esRiesgoBibliotecaParaRetipificar({ codigo: codBibLimpio });

  if (codBibLimpio && !esRetipificar && !bibliotecaRow) {
    return {
      estado: 400,
      error: "El código de riesgo de biblioteca seleccionado no existe en el catálogo.",
    };
  }

  const validacion = validarRiesgoOferta({
    esEdicionUnoActiva: true,
    descripcion: body.descripcion,
    causaRaiz: body.causaRaiz,
    fechaDetectado: body.fechaDetectado,
    hoyIso,
    trasladar: body.trasladar,
    motivoNoIntegrado: body.motivoNoIntegrado,
    requiereRiesgoDeBiblioteca: requiereBiblioteca,
    codRiesgoBiblioteca: codBibLimpio,
    esRiesgoBibliotecaParaRetipificar: esRetipificar,
    existeDuplicadoEnOferta: ofertasExistentes.some(
      (o) =>
        o.idriesgoext !== idRiesgoExt && mismoTextoNormalizado(o.descripcion, body.descripcion),
    ),
    existeDuplicadoEnRiesgosEdicion: riesgosExistentes.some(
      (r) =>
        r.idriesgo !== actual.idriesgo && mismoTextoNormalizado(r.descripcion, body.descripcion),
    ),
  });

  if (!validacion.ok) {
    const estado = validacion.conflictoDuplicado && validacion.errores.length === 1 ? 409 : 400;
    return { estado, error: validacion.errores.join(" ") };
  }

  // If removing a previously transferred risk, verify it has no secondary risks before deleting.
  if (body.trasladar === "No" && actual.idriesgo != null) {
    const secundario = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select("idriesgo")
      .where("idriesgoprincipal", "=", actual.idriesgo)
      .executeTakeFirst();
    if (secundario) {
      return {
        estado: 409,
        error:
          "No se puede retirar el traslado porque el riesgo vinculado tiene riesgos secundarios asociados.",
      };
    }
  }

  const fechaDetectadoDate = parsearFechaLocal(body.fechaDetectado);
  const prefijoProyecto = proyecto.proyecto?.trim() || `PRY-${proyecto.idproyecto}`;
  const codBibFinal = bibliotecaRow?.codigo?.trim() || codBibLimpio;

  const resultado = await db.transaction().execute(async (trx) => {
    let idRiesgoTrasladado: number | null = actual.idriesgo;
    let codigoRiesgoTrasladado: string | null =
      actual.idriesgo != null
        ? (riesgosExistentes.find((r) => r.idriesgo === actual.idriesgo)?.codigoriesgo ?? null)
        : null;

    if (body.trasladar === "Sí" && actual.idriesgo == null) {
      const codigoRiesgo = siguienteCodigoRiesgo(riesgosExistentes.map((r) => r.codigoriesgo));
      const riesgoInsertado = await trx
        .insertInto("gestion_riesgos_legacy.tbriesgos")
        .values({
          idedicion: edicion.idedicion,
          codigounico: `${prefijoProyecto}-${codigoRiesgo}`,
          codigoriesgo: codigoRiesgo,
          fechadetectado: fechaDetectadoDate,
          detectadopor: usuarioNombre,
          entidaddetecta: proyecto.juridica,
          plazo: null,
          calidad: null,
          coste: null,
          impactoglobal: null,
          vulnerabilidad: null,
          valoracion: null,
          mitigacion: null,
          contingencia: null,
          requiereplancontingencia: "No",
          descripcion: body.descripcion,
          causaraiz: body.causaRaiz?.trim() || null,
          estado: "Abierto",
          fechaestado: hoyIso,
          priorizacion: null,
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
          codriesgobiblioteca: codBibFinal,
          riesgopendienteretipificacion: "No",
          origen: "Oferta",
          hayerrorenriesgo: "No",
          idriesgoprincipal: null,
        })
        .returning(["idriesgo", "codigoriesgo"])
        .executeTakeFirstOrThrow();

      idRiesgoTrasladado = riesgoInsertado.idriesgo;
      codigoRiesgoTrasladado = riesgoInsertado.codigoriesgo;
    } else if (body.trasladar === "Sí" && actual.idriesgo != null) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbriesgos")
        .set({
          descripcion: body.descripcion,
          causaraiz: body.causaRaiz?.trim() || null,
          fechadetectado: fechaDetectadoDate,
          codriesgobiblioteca: codBibFinal,
        })
        .where("idriesgo", "=", actual.idriesgo)
        .execute();
    } else if (body.trasladar === "No" && actual.idriesgo != null) {
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where("idriesgo", "=", actual.idriesgo)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgos")
        .where("idriesgo", "=", actual.idriesgo)
        .execute();
      idRiesgoTrasladado = null;
      codigoRiesgoTrasladado = null;
    }

    await trx
      .updateTable("gestion_riesgos_legacy.tbriesgosaintegrar")
      .set({
        idriesgo: idRiesgoTrasladado,
        origen: body.origen?.trim() || actual.origen || "Oferta",
        descripcion: body.descripcion,
        causaraiz: body.causaRaiz?.trim() || null,
        fechadetectado: fechaDetectadoDate,
        trasladar: body.trasladar,
        motivonointegrado: body.trasladar === "No" ? body.motivoNoIntegrado?.trim() || null : null,
        fechamotivo: body.trasladar === "No" ? ahora : null,
        codriesgobiblioteca: codBibFinal,
      })
      .where("idriesgoext", "=", idRiesgoExt)
      .execute();

    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({ fechaultimocambio: ahora, usuarioultimocambio: usuarioNombre })
      .where("idedicion", "=", edicion.idedicion)
      .execute();

    return {
      idRiesgoExt,
      codRiesgo: actual.codriesgo ?? `Re${String(idRiesgoExt).padStart(3, "0")}`,
      idEdicion: edicion.idedicion,
      idRiesgoTrasladado,
      codigoRiesgoTrasladado,
      trasladar: body.trasladar === "Sí",
    };
  });

  return { estado: 200, datos: resultado };
}

async function eliminarRiesgoOfertaDb(
  db: Kysely<Database>,
  usuarioNombre: string,
  idProyecto: number,
  idRiesgoExt: number,
): Promise<
  { estado: 200; datos: RiesgoOfertaEliminadoResponse } | { estado: 404 | 409; error: string }
> {
  const ctx = await cargarContextoEdicionUnoOferta(db, idProyecto);
  if (ctx.estado !== 200) return ctx;
  const { edicion } = ctx;

  const actual = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
    .select(["idriesgoext", "idriesgo"])
    .where("idriesgoext", "=", idRiesgoExt)
    .where("idedicion", "=", edicion.idedicion)
    .executeTakeFirst();

  if (!actual) {
    return {
      estado: 404,
      error: "No se ha encontrado el riesgo de oferta solicitado en la edición 1.",
    };
  }

  if (actual.idriesgo != null) {
    const secundario = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select("idriesgo")
      .where("idriesgoprincipal", "=", actual.idriesgo)
      .executeTakeFirst();
    if (secundario) {
      return {
        estado: 409,
        error:
          "No se puede eliminar este riesgo de oferta porque el riesgo trasladado tiene riesgos secundarios asociados.",
      };
    }
  }

  const ahora = new Date();
  await db.transaction().execute(async (trx) => {
    if (actual.idriesgo != null) {
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbanexos")
        .where("idriesgo", "=", actual.idriesgo)
        .execute();
      await trx
        .deleteFrom("gestion_riesgos_legacy.tbriesgos")
        .where("idriesgo", "=", actual.idriesgo)
        .execute();
    }
    await trx
      .deleteFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
      .where("idriesgoext", "=", idRiesgoExt)
      .execute();
    await trx
      .updateTable("gestion_riesgos_legacy.tbproyectosediciones")
      .set({ fechaultimocambio: ahora, usuarioultimocambio: usuarioNombre })
      .where("idedicion", "=", edicion.idedicion)
      .execute();
  });

  return {
    estado: 200,
    datos: {
      eliminado: true,
      idRiesgoExt,
      idRiesgoEliminado: actual.idriesgo ?? null,
    },
  };
}

export function registrarRutasProyectosEscritura(
  app: FastifyInstance,
  db?: Kysely<Database>,
): void {
  app.get("/api/expedientes/buscar", async (request, reply) => {
    if (!exigirConsultaCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const parsed = buscarExpedientesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: primerErrorZod(parsed.error) });
    }
    return buscarExpedientesDb(db, parsed.data.q);
  });

  app.get("/api/expedientes/:idExpediente/datos", async (request, reply) => {
    if (!exigirConsultaCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsExpedienteSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de expediente no es válido." });
    }
    const datos = await obtenerDatosExpedienteDb(db, params.data.idExpediente);
    if (!datos)
      return reply.code(404).send({ error: "No se ha encontrado el expediente indicado." });
    return datos;
  });

  app.post("/api/gestiones", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = crearGestionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await db
      .transaction()
      .execute((trx) => crearGestionDb(trx, request.identidad?.nombre ?? "", body.data));
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.patch("/api/gestiones/:id", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const body = actualizarGestionBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await actualizarGestionDb(
      db,
      request.identidad?.nombre ?? "",
      params.data.id,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/gestiones/:id", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const res = await eliminarGestionDb(db, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post("/api/gestiones/:id/riesgos-oferta", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const body = crearRiesgoOfertaBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await crearRiesgoOfertaDb(
      db,
      request.identidad?.nombre ?? "",
      params.data.id,
      body.data,
    );
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.patch("/api/gestiones/:id/riesgos-oferta/:idRiesgoExt", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsRiesgoOfertaSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo de oferta no es válido." });
    }
    const body = actualizarRiesgoOfertaBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await actualizarRiesgoOfertaDb(
      db,
      request.identidad?.nombre ?? "",
      params.data.id,
      params.data.idRiesgoExt,
      body.data,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/gestiones/:id/riesgos-oferta/:idRiesgoExt", async (request, reply) => {
    if (!exigirEscrituraCalidad(request, reply)) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsRiesgoOfertaSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador de proyecto o de riesgo de oferta no es válido." });
    }
    const res = await eliminarRiesgoOfertaDb(
      db,
      request.identidad?.nombre ?? "",
      params.data.id,
      params.data.idRiesgoExt,
    );
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
