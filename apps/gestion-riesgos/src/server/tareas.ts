import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import {
  type AlcanceTareas,
  alcanceTareasSchema,
  type TareasRespuesta,
  type TareasResumen,
} from "../shared/tareas.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { esSi, fechaIso, tecnicoAutorizadoEnProyecto } from "./publicabilidad.js";
import {
  construirBandejaCalidad,
  construirBandejaTecnico,
  type FilaEdicionTarea,
  type FilaMaterializacionTarea,
  type FilaRiesgoTarea,
  hoyEnMadrid,
  resumirTareas,
} from "./tareas-logica.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const queryTareasSchema = z.object({
  alcance: alcanceTareasSchema.optional(),
});

function normalizarNombre(valor: string | null | undefined): string {
  return (valor ?? "").trim().toLowerCase();
}

async function cargarExplicaciones(db: Kysely<Database>): Promise<Record<string, string>> {
  const filas = await db
    .selectFrom("gestion_riesgos_legacy.tbexplicacioncarencias")
    .select(["apartado", "explicacion"])
    .execute();
  const mapa: Record<string, string> = {};
  for (const fila of filas) {
    const clave = fila.apartado?.trim().toUpperCase();
    const texto = fila.explicacion?.trim();
    if (clave && texto) mapa[clave] = texto;
  }
  return mapa;
}

async function cargarResponsablesUsuario(
  db: Kysely<Database>,
  identidad: Identidad,
): Promise<Set<number>> {
  const idNum = Number(identidad.usuarioId);
  if (!Number.isInteger(idNum)) return new Set();
  const filas = await db
    .selectFrom("expedientes_legacy.tbexpedientesresponsables")
    .select("idexpediente")
    .where("idusuario", "=", idNum)
    .execute();
  return new Set(filas.map((f) => f.idexpediente));
}

async function calcularBandeja(
  db: Kysely<Database>,
  identidad: Identidad,
  alcanceSolicitado?: AlcanceTareas,
): Promise<TareasRespuesta> {
  const hoyIso = hoyEnMadrid();
  const calidadOAdmin = esDeCalidad(identidad);

  if (!calidadOAdmin) {
    const [expedientesUsuario, explicaciones, proyectos] = await Promise.all([
      cargarResponsablesUsuario(db, identidad),
      cargarExplicaciones(db),
      db
        .selectFrom("gestion_riesgos_legacy.tbproyectos")
        .select([
          "idproyecto",
          "idexpediente",
          "proyecto",
          "nombreproyecto",
          "nombreusuariocalidad",
          "fechacierre",
          "fechamaxproximapublicacion",
          "cadenanombreautorizados",
        ])
        .where("fechacierre", "is", null)
        .execute(),
    ]);

    const autorizados = proyectos.filter((p) =>
      tecnicoAutorizadoEnProyecto(identidad, {
        responsablesExpedienteIds:
          p.idexpediente != null && expedientesUsuario.has(p.idexpediente)
            ? [Number(identidad.usuarioId)]
            : [],
        cadenaNombreAutorizados: p.cadenanombreautorizados,
      }),
    );

    if (autorizados.length === 0) {
      return construirBandejaTecnico({ ediciones: [], riesgos: [], hoyIso, explicaciones });
    }

    const proyectoPorId = new Map(autorizados.map((p) => [p.idproyecto, p]));
    const idsProyecto = autorizados.map((p) => p.idproyecto);

    const edicionesRaw = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select([
        "idedicion",
        "idproyecto",
        "edicion",
        "fechapublicacion",
        "fechamaxproximapublicacion",
        "fechapreparadaparapublicar",
        "usuarioproponepublicar",
        "propuestarechazadaporcalidadfecha",
        "propuestarechazadaporcalidadmotivo",
      ])
      .where("idproyecto", "in", idsProyecto)
      .where("fechapublicacion", "is", null)
      .execute();

    const ediciones: FilaEdicionTarea[] = [];
    const edicionPorId = new Map<number, FilaEdicionTarea>();
    for (const e of edicionesRaw) {
      const p = proyectoPorId.get(e.idproyecto);
      if (!p) continue;
      const fila: FilaEdicionTarea = {
        idProyecto: p.idproyecto,
        proyecto: p.proyecto ?? `PRY-${p.idproyecto}`,
        nombreProyecto: p.nombreproyecto ?? p.proyecto ?? `Proyecto ${p.idproyecto}`,
        responsableCalidad: p.nombreusuariocalidad,
        fechaCierreProyecto: fechaIso(p.fechacierre),
        fechaMaxProximaPublicacionProyecto: fechaIso(p.fechamaxproximapublicacion),
        idEdicion: e.idedicion,
        edicion: e.edicion,
        fechaPublicacion: fechaIso(e.fechapublicacion),
        fechaMaxProximaPublicacionEdicion: fechaIso(e.fechamaxproximapublicacion),
        fechaPreparadaParaPublicar: fechaIso(e.fechapreparadaparapublicar),
        usuarioProponePublicar: e.usuarioproponepublicar,
        propuestaRechazadaFecha: fechaIso(e.propuestarechazadaporcalidadfecha),
        propuestaRechazadaMotivo: e.propuestarechazadaporcalidadmotivo,
      };
      ediciones.push(fila);
      edicionPorId.set(e.idedicion, fila);
    }

    const idsEdicion = ediciones.map((e) => e.idEdicion);
    const riesgosRaw =
      idsEdicion.length > 0
        ? await db
            .selectFrom("gestion_riesgos_legacy.tbriesgos")
            .select([
              "idriesgo",
              "idedicion",
              "codigoriesgo",
              "descripcion",
              "mitigacion",
              "codriesgobiblioteca",
              "fechajustificacionaceptacionriesgo",
              "fechaaprobacionaceptacionporcalidad",
              "fecharechazoaceptacionporcalidad",
              "fechajustificacionretiroriesgo",
              "fechaaprobacionretiroporcalidad",
              "fecharechazoretiroporcalidad",
            ])
            .where("idedicion", "in", idsEdicion)
            .execute()
        : [];

    const riesgos: FilaRiesgoTarea[] = [];
    for (const r of riesgosRaw) {
      const ed = edicionPorId.get(r.idedicion);
      if (!ed) continue;
      riesgos.push({
        idProyecto: ed.idProyecto,
        proyecto: ed.proyecto,
        nombreProyecto: ed.nombreProyecto,
        responsableCalidad: ed.responsableCalidad,
        fechaCierreProyecto: ed.fechaCierreProyecto,
        idEdicion: ed.idEdicion,
        edicion: ed.edicion,
        fechaPublicacion: ed.fechaPublicacion,
        idRiesgo: r.idriesgo,
        codigoRiesgo: r.codigoriesgo,
        descripcion: r.descripcion,
        mitigacion: r.mitigacion,
        codRiesgoBiblioteca: r.codriesgobiblioteca,
        fechaJustificacionAceptacion: fechaIso(r.fechajustificacionaceptacionriesgo),
        fechaAprobacionAceptacion: fechaIso(r.fechaaprobacionaceptacionporcalidad),
        fechaRechazoAceptacion: fechaIso(r.fecharechazoaceptacionporcalidad),
        fechaJustificacionRetiro: fechaIso(r.fechajustificacionretiroriesgo),
        fechaAprobacionRetiro: fechaIso(r.fechaaprobacionretiroporcalidad),
        fechaRechazoRetiro: fechaIso(r.fecharechazoretiroporcalidad),
      });
    }

    return construirBandejaTecnico({ ediciones, riesgos, hoyIso, explicaciones });
  }

  // Quality / Administrator tray
  const perfil: "calidad" | "administrador" =
    identidad.rol === "administrador" ? "administrador" : "calidad";
  const alcance: AlcanceTareas =
    alcanceSolicitado ?? (perfil === "administrador" ? "todas" : "mias");

  const [explicaciones, proyectosRaw] = await Promise.all([
    cargarExplicaciones(db),
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select([
        "idproyecto",
        "proyecto",
        "nombreproyecto",
        "nombreusuariocalidad",
        "fechacierre",
        "fechamaxproximapublicacion",
      ])
      .execute(),
  ]);

  const nombreUsuario = normalizarNombre(identidad.nombre);
  const proyectos =
    alcance === "mias"
      ? proyectosRaw.filter((p) => normalizarNombre(p.nombreusuariocalidad) === nombreUsuario)
      : proyectosRaw;

  if (proyectos.length === 0) {
    return construirBandejaCalidad({
      perfil,
      alcance,
      ediciones: [],
      riesgos: [],
      materializaciones: [],
      hoyIso,
      explicaciones,
    });
  }

  const proyectoPorId = new Map(proyectos.map((p) => [p.idproyecto, p]));
  const idsProyecto = proyectos.map((p) => p.idproyecto);

  const edicionesRaw = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
    .select([
      "idedicion",
      "idproyecto",
      "edicion",
      "fechapublicacion",
      "fechamaxproximapublicacion",
      "fechapreparadaparapublicar",
      "usuarioproponepublicar",
      "propuestarechazadaporcalidadfecha",
      "propuestarechazadaporcalidadmotivo",
    ])
    .where("idproyecto", "in", idsProyecto)
    .where("fechapublicacion", "is", null)
    .execute();

  const ediciones: FilaEdicionTarea[] = [];
  const edicionPorId = new Map<number, FilaEdicionTarea>();
  for (const e of edicionesRaw) {
    const p = proyectoPorId.get(e.idproyecto);
    if (!p) continue;
    const fila: FilaEdicionTarea = {
      idProyecto: p.idproyecto,
      proyecto: p.proyecto ?? `PRY-${p.idproyecto}`,
      nombreProyecto: p.nombreproyecto ?? p.proyecto ?? `Proyecto ${p.idproyecto}`,
      responsableCalidad: p.nombreusuariocalidad,
      fechaCierreProyecto: fechaIso(p.fechacierre),
      fechaMaxProximaPublicacionProyecto: fechaIso(p.fechamaxproximapublicacion),
      idEdicion: e.idedicion,
      edicion: e.edicion,
      fechaPublicacion: fechaIso(e.fechapublicacion),
      fechaMaxProximaPublicacionEdicion: fechaIso(e.fechamaxproximapublicacion),
      fechaPreparadaParaPublicar: fechaIso(e.fechapreparadaparapublicar),
      usuarioProponePublicar: e.usuarioproponepublicar,
      propuestaRechazadaFecha: fechaIso(e.propuestarechazadaporcalidadfecha),
      propuestaRechazadaMotivo: e.propuestarechazadaporcalidadmotivo,
    };
    ediciones.push(fila);
    edicionPorId.set(e.idedicion, fila);
  }

  const idsEdicion = ediciones.map((e) => e.idEdicion);
  const [riesgosRaw, materializacionesRaw] =
    idsEdicion.length > 0
      ? await Promise.all([
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgos")
            .select([
              "idriesgo",
              "idedicion",
              "codigoriesgo",
              "descripcion",
              "mitigacion",
              "codriesgobiblioteca",
              "fecharetirado",
              "fechajustificacionaceptacionriesgo",
              "fechaaprobacionaceptacionporcalidad",
              "fecharechazoaceptacionporcalidad",
              "fechajustificacionretiroriesgo",
              "fechaaprobacionretiroporcalidad",
              "fecharechazoretiroporcalidad",
            ])
            .where("idedicion", "in", idsEdicion)
            .execute(),
          db
            .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones")
            .select([
              "id",
              "idproyecto",
              "idedicion",
              "codigoriesgo",
              "fecha",
              "esmaterializacion",
              "idnc",
              "paranc",
              "estado",
            ])
            .where("idedicion", "in", idsEdicion)
            .where("idnc", "is", null)
            .where("paranc", "is", null)
            .orderBy("id", "asc")
            .execute(),
        ])
      : [[], []];

  const riesgos: FilaRiesgoTarea[] = [];
  const riesgoPorEdicionYCodigo = new Map<
    string,
    {
      idRiesgo: number;
      fechaAprobacionAceptacion: string | null;
      fechaRetirado: string | null;
    }
  >();

  for (const r of riesgosRaw) {
    const ed = edicionPorId.get(r.idedicion);
    if (!ed) continue;
    const fechaAprobAcept = fechaIso(r.fechaaprobacionaceptacionporcalidad);
    const fechaRet = fechaIso(r.fecharetirado);
    riesgoPorEdicionYCodigo.set(`${r.idedicion}:${r.codigoriesgo.trim().toUpperCase()}`, {
      idRiesgo: r.idriesgo,
      fechaAprobacionAceptacion: fechaAprobAcept,
      fechaRetirado: fechaRet,
    });
    riesgos.push({
      idProyecto: ed.idProyecto,
      proyecto: ed.proyecto,
      nombreProyecto: ed.nombreProyecto,
      responsableCalidad: ed.responsableCalidad,
      fechaCierreProyecto: ed.fechaCierreProyecto,
      idEdicion: ed.idEdicion,
      edicion: ed.edicion,
      fechaPublicacion: ed.fechaPublicacion,
      idRiesgo: r.idriesgo,
      codigoRiesgo: r.codigoriesgo,
      descripcion: r.descripcion,
      mitigacion: r.mitigacion,
      codRiesgoBiblioteca: r.codriesgobiblioteca,
      fechaJustificacionAceptacion: fechaIso(r.fechajustificacionaceptacionriesgo),
      fechaAprobacionAceptacion: fechaAprobAcept,
      fechaRechazoAceptacion: fechaIso(r.fecharechazoaceptacionporcalidad),
      fechaJustificacionRetiro: fechaIso(r.fechajustificacionretiroriesgo),
      fechaAprobacionRetiro: fechaIso(r.fechaaprobacionretiroporcalidad),
      fechaRechazoRetiro: fechaIso(r.fecharechazoretiroporcalidad),
    });
  }

  const materializaciones: FilaMaterializacionTarea[] = [];
  for (const m of materializacionesRaw) {
    if (!esSi(m.esmaterializacion)) continue;
    const ed = edicionPorId.get(m.idedicion);
    if (!ed || ed.idProyecto !== m.idproyecto) continue;
    const riesgo = riesgoPorEdicionYCodigo.get(
      `${m.idedicion}:${m.codigoriesgo.trim().toUpperCase()}`,
    );
    if (!riesgo) continue;
    materializaciones.push({
      idMaterializacion: m.id,
      idProyecto: ed.idProyecto,
      proyecto: ed.proyecto,
      nombreProyecto: ed.nombreProyecto,
      responsableCalidad: ed.responsableCalidad,
      fechaCierreProyecto: ed.fechaCierreProyecto,
      idEdicion: ed.idEdicion,
      edicion: ed.edicion,
      fechaPublicacion: ed.fechaPublicacion,
      idRiesgo: riesgo.idRiesgo,
      codigoRiesgo: m.codigoriesgo,
      fechaMaterializacion: fechaIso(m.fecha),
      esMaterializacion: true,
      estado: m.estado,
      idNc: m.idnc,
      paraNc: m.paranc,
      fechaAprobacionAceptacion: riesgo.fechaAprobacionAceptacion,
      fechaRetirado: riesgo.fechaRetirado,
    });
  }

  return construirBandejaCalidad({
    perfil,
    alcance,
    ediciones,
    riesgos,
    materializaciones,
    hoyIso,
    explicaciones,
  });
}

export function registrarRutasTareas(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/tareas", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const parsed = queryTareasSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "El parámetro de alcance no es válido." });
    }
    return calcularBandeja(db, request.identidad, parsed.data.alcance);
  });

  app.get("/api/tareas/resumen", async (request, reply): Promise<TareasResumen> => {
    if (!db) {
      return reply.code(503).send({ error: SIN_BASE }) as unknown as TareasResumen;
    }
    if (!request.identidad) throw new Error("Falta la identidad");
    const parsed = queryTareasSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "El parámetro de alcance no es válido." }) as unknown as TareasResumen;
    }
    const bandeja = await calcularBandeja(db, request.identidad, parsed.data.alcance);
    return resumirTareas(bandeja);
  });
}
