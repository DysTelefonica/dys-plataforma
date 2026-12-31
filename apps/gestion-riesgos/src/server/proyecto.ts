import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { z } from "zod";
import type { CambiosGlobalRespuesta, DatosProyectoRespuesta } from "../shared/proyecto.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  cargarClientesYRacs,
  cargarJuridicas,
  listarTecnicosDropdown,
} from "./proyectos-escritura.js";
import { leerFechaFirma } from "./proyectos-escritura-logica.js";
import {
  escaparLike,
  esSi,
  fechaHoraIso,
  fechaIso,
  tecnicoAutorizadoEnProyecto,
} from "./publicabilidad.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
const SOLO_CALIDAD_PROYECTO =
  "Solo los perfiles de Calidad y Administrador pueden consultar los datos del proyecto.";
const LIMITE_CAMBIOS = 200;

const paramsProyectoSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const queryCambiosGlobalSchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
});

async function cargarDatosProyecto(
  db: Kysely<Database>,
  idProyecto: number,
): Promise<{ estado: 200; datos: DatosProyectoRespuesta } | { estado: 404; error: string }> {
  // Batch 1: project header and editions.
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
  const idsEdiciones = ediciones.map((e) => e.idedicion);
  const edicionPorId = new Map(ediciones.map((e) => [e.idedicion, e.edicion]));

  // Batch 2: expediente details, jurí­dicas, responsables, offer risks, and suppliers.
  const [expediente, juridicasPorExp, responsablesRows, riesgosOfertaRows, suministradoresRows] =
    await Promise.all([
      idExpediente != null
        ? db
            .selectFrom("expedientes_legacy.tbexpedientes")
            .select([
              "idexpediente",
              "codexp",
              "titulo",
              "fechainiciocontrato",
              "fechafincontrato",
              "idresponsablecalidad",
            ])
            .where("idexpediente", "=", idExpediente)
            .executeTakeFirst()
        : Promise.resolve(undefined),
      cargarJuridicas(db, idExpediente != null ? [idExpediente] : []),
      idExpediente != null
        ? db
            .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
            .leftJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
            .select([
              "r.idusuario",
              "u.nombre",
              "r.correosiempre",
              "r.esjefeproyecto",
              "r.espreventa",
            ])
            .where("r.idexpediente", "=", idExpediente)
            .orderBy("u.nombre", "asc")
            .orderBy("r.idusuario", "asc")
            .execute()
        : Promise.resolve([]),
      idsEdiciones.length > 0
        ? db
            .selectFrom("gestion_riesgos_legacy.tbriesgosaintegrar")
            .selectAll()
            .where("idedicion", "in", idsEdiciones)
            .orderBy("idedicion", "desc")
            .orderBy("idriesgoext", "asc")
            .execute()
        : Promise.resolve([]),
      idsEdiciones.length > 0
        ? db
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
              "a.evidenciaute",
              "a.evidenciasuministrador",
            ])
            .where("pes.idedicion", "in", idsEdiciones)
            .orderBy("pes.idedicion", "desc")
            .orderBy("s.nombre", "asc")
            .orderBy("pes.id", "asc")
            .execute()
        : Promise.resolve([]),
    ]);

  // Batch 3: transferred risk codes, fallback Calidad responsible name, client and RACs.
  const idsRiesgosTrasladados = Array.from(
    new Set(
      riesgosOfertaRows.map((r) => r.idriesgo).filter((id): id is number => id != null && id > 0),
    ),
  );
  const necesitaCalidadNombre =
    !proyecto.nombreusuariocalidad?.trim() && expediente?.idresponsablecalidad != null;

  const [riesgosTrasladadosRows, calidadUsuario, firmantes, clientesYRacs] = await Promise.all([
    idsRiesgosTrasladados.length > 0
      ? db
          .selectFrom("gestion_riesgos_legacy.tbriesgos")
          .select(["idriesgo", "codigoriesgo"])
          .where("idriesgo", "in", idsRiesgosTrasladados)
          .execute()
      : Promise.resolve([]),
    necesitaCalidadNombre && expediente?.idresponsablecalidad != null
      ? db
          .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
          .select(["id", "nombre"])
          .where("id", "=", expediente.idresponsablecalidad)
          .executeTakeFirst()
      : Promise.resolve(undefined),
    listarTecnicosDropdown(db),
    cargarClientesYRacs(db, expediente ? [expediente.idexpediente] : []),
  ]);

  const codigoPorRiesgoId = new Map(
    riesgosTrasladadosRows.map((r) => [r.idriesgo, r.codigoriesgo]),
  );

  const juridicaResuelta =
    proyecto.juridica?.trim() ||
    (idExpediente != null ? juridicasPorExp.get(idExpediente) : undefined) ||
    null;

  const ultimaEdicion = ediciones[0];
  const delExpediente = expediente && clientesYRacs.get(expediente.idexpediente);

  return {
    estado: 200,
    datos: {
      datosGenerales: {
        idProyecto: proyecto.idproyecto,
        idExpediente: proyecto.idexpediente,
        codExp: expediente?.codexp ?? proyecto.proyecto ?? null,
        nombreProyecto:
          proyecto.nombreproyecto ?? proyecto.proyecto ?? `Proyecto ${proyecto.idproyecto}`,
        titulo: expediente?.titulo ?? null,
        juridica: juridicaResuelta,
        cliente: proyecto.cliente?.trim() || delExpediente?.cliente || null,
        responsableCalidad:
          proyecto.nombreusuariocalidad?.trim() || calidadUsuario?.nombre?.trim() || null,
        fechaInicioContrato: fechaIso(expediente?.fechainiciocontrato),
        fechaFinContrato: fechaIso(expediente?.fechafincontrato),
        fechaPrevistaCierre: fechaIso(proyecto.fechaprevistacierre),
        fechaFirmaContrato: leerFechaFirma(proyecto.fechafirmacontrato),
        fechaCierre: fechaIso(proyecto.fechacierre),
        fechaMaxProximaPublicacion: fechaIso(
          ultimaEdicion?.fechamaxproximapublicacion ?? proyecto.fechamaxproximapublicacion,
        ),
        paraInformeAvisos: esSi(proyecto.parainformeavisos),
        enUte: esSi(proyecto.enute),
        requiereRiesgoDeBiblioteca: esSi(proyecto.requiereriesgodebiblioteca),
        ordinal: proyecto.ordinal,
        codigoDocumento: proyecto.codigodocumento,
        // The RACs always come from the expediente; saving the form stores them again.
        correoRac: delExpediente ? delExpediente.correoRac : proyecto.correorac,
        elaborado: proyecto.elaborado,
        revisado: proyecto.revisado,
        aprobado: proyecto.aprobado,
      },
      edicionActiva: ultimaEdicion
        ? {
            idEdicion: ultimaEdicion.idedicion,
            edicion: ultimaEdicion.edicion,
            publicada: ultimaEdicion.fechapublicacion != null,
          }
        : null,
      firmantes,
      responsables: responsablesRows.map((r) => ({
        nombre: r.nombre?.trim() || `Usuario #${r.idusuario}`,
        correoSiempre: esSi(r.correosiempre),
        esJefeProyecto: esSi(r.esjefeproyecto),
        esPreventa: esSi(r.espreventa),
      })),
      riesgosOferta: riesgosOfertaRows.map((r) => ({
        idRiesgoExt: r.idriesgoext,
        codRiesgo: r.codriesgo,
        idEdicion: r.idedicion,
        edicion: r.idedicion != null ? (edicionPorId.get(r.idedicion) ?? null) : null,
        origen: r.origen,
        descripcion: r.descripcion,
        causaRaiz: r.causaraiz,
        fechaDetectado: fechaIso(r.fechadetectado),
        motivoNoIntegrado: r.motivonointegrado,
        trasladar: esSi(r.trasladar),
        codRiesgoBiblioteca: r.codriesgobiblioteca,
        idRiesgoTrasladado: r.idriesgo,
        codigoRiesgoTrasladado:
          r.idriesgo != null ? (codigoPorRiesgoId.get(r.idriesgo) ?? null) : null,
      })),
      suministradores: suministradoresRows.map((s) => ({
        id: s.id,
        idEdicion: s.idedicion,
        edicion: s.idedicion != null ? (edicionPorId.get(s.idedicion) ?? null) : null,
        idSuministrador: s.idsuministrador,
        nombre: s.nombre?.trim() || `Suministrador #${s.idsuministrador}`,
        cif: s.cif ?? null,
        idAnexo: s.idanexo,
        anexoTitulo: s.anexotitulo ?? null,
        anexoArchivo: s.anexoarchivo ?? null,
        evidenciaUte: esSi(s.evidenciaute),
        evidenciaSuministrador: esSi(s.evidenciasuministrador),
      })),
    },
  };
}

async function listarCambiosGlobal(
  db: Kysely<Database>,
  identidad: Identidad,
  q: string,
): Promise<CambiosGlobalRespuesta> {
  const verTodo = esDeCalidad(identidad);
  let idsAutorizados: number[] | null = null;

  if (!verTodo) {
    const idNum = Number(identidad.usuarioId);
    const [expedientesUsuario, proyectos] = await Promise.all([
      Number.isInteger(idNum)
        ? db
            .selectFrom("expedientes_legacy.tbexpedientesresponsables")
            .select("idexpediente")
            .where("idusuario", "=", idNum)
            .execute()
            .then((rows) => new Set(rows.map((r) => r.idexpediente)))
        : Promise.resolve(new Set<number>()),
      db
        .selectFrom("gestion_riesgos_legacy.tbproyectos")
        .select(["idproyecto", "idexpediente", "cadenanombreautorizados"])
        .execute(),
    ]);

    idsAutorizados = proyectos
      .filter((p) =>
        tecnicoAutorizadoEnProyecto(identidad, {
          responsablesExpedienteIds:
            p.idexpediente != null && expedientesUsuario.has(p.idexpediente) ? [idNum] : [],
          cadenaNombreAutorizados: p.cadenanombreautorizados,
        }),
      )
      .map((p) => p.idproyecto);

    if (idsAutorizados.length === 0) {
      return { elementos: [], total: 0 };
    }
  }

  let consulta = db
    .selectFrom("gestion_riesgos_legacy.tbcambios as c")
    .innerJoin("gestion_riesgos_legacy.tbproyectos as p", "p.idproyecto", "c.idproyecto")
    .select([
      "c.idcambio",
      "c.idproyecto",
      "p.proyecto",
      "p.nombreproyecto",
      "c.edicioninicial",
      "c.edicionfinal",
      "c.riesgo",
      "c.nombrecampo",
      "c.descripcion",
      "c.fecharegistro",
    ]);

  if (idsAutorizados != null) {
    consulta = consulta.where("c.idproyecto", "in", idsAutorizados);
  }

  if (q) {
    const patron = `%${escaparLike(q)}%`;
    consulta = consulta.where((eb) =>
      eb.or([
        sql<boolean>`p.proyecto ILIKE ${patron} ESCAPE '\\'`,
        sql<boolean>`p.nombreproyecto ILIKE ${patron} ESCAPE '\\'`,
        sql<boolean>`c.riesgo ILIKE ${patron} ESCAPE '\\'`,
        sql<boolean>`c.nombrecampo ILIKE ${patron} ESCAPE '\\'`,
        sql<boolean>`c.descripcion ILIKE ${patron} ESCAPE '\\'`,
      ]),
    );
  }

  const filas = await consulta
    .orderBy("c.fecharegistro", "desc")
    .orderBy("c.idcambio", "desc")
    .limit(LIMITE_CAMBIOS)
    .execute();

  const elementos = filas.map((c) => ({
    idCambio: c.idcambio,
    idProyecto: c.idproyecto,
    proyecto: c.proyecto ?? `PRY-${c.idproyecto}`,
    nombreProyecto: c.nombreproyecto ?? c.proyecto ?? `Proyecto ${c.idproyecto}`,
    edicionInicial: c.edicioninicial,
    edicionFinal: c.edicionfinal,
    riesgo: c.riesgo,
    nombreCampo: c.nombrecampo,
    descripcion: c.descripcion,
    fechaRegistro: fechaHoraIso(c.fecharegistro),
  }));

  return { elementos, total: elementos.length };
}

export function registrarRutasProyecto(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/gestiones/:id/proyecto", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    // HR-2: verify role authorization (403) BEFORE DB or existence checks (404/503).
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD_PROYECTO });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsProyectoSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de proyecto no es válido." });
    }
    const res = await cargarDatosProyecto(db, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.get("/api/cambios", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const parsed = queryCambiosGlobalSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "Los filtros de búsqueda del control de cambios no son válidos." });
    }
    return listarCambiosGlobal(db, request.identidad, parsed.data.q);
  });
}
