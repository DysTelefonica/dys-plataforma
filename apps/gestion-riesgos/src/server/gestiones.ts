import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import {
  type FiltrosGestiones,
  filtrosGestionesSchema,
  type GestionResumen,
  type ListaGestiones,
  type OpcionesFiltro,
  registrarUltimoProyectoBodySchema,
  type UltimoProyecto,
} from "../shared/gestiones.js";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import {
  escaparLike,
  esRiesgoRetirado,
  fechaHoraIso,
  fechaIso,
  tecnicoAutorizadoEnProyecto,
} from "./publicabilidad.js";
import { nombrarAutores } from "./usuario-red.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const LIBRO_GESTIONES: LibroXlsx = {
  hoja: "Gestiones de riesgo",
  columnas: [
    { cabecera: "Código expediente", tipo: "texto", ancho: 20 },
    { cabecera: "Nombre del proyecto", tipo: "texto", ancho: 36 },
    { cabecera: "Jurídica", tipo: "texto", ancho: 24 },
    { cabecera: "Cliente", tipo: "texto", ancho: 24 },
    { cabecera: "Responsable Calidad", tipo: "texto", ancho: 24 },
    { cabecera: "Estado", tipo: "texto", ancho: 14 },
    { cabecera: "Edición actual", tipo: "numero", ancho: 15 },
    { cabecera: "Situación edición", tipo: "texto", ancho: 18 },
    { cabecera: "Riesgos activos", tipo: "numero", ancho: 16 },
    { cabecera: "Próxima publicación", tipo: "fecha", ancho: 18 },
    { cabecera: "Último cambio", tipo: "texto", ancho: 20 },
  ],
};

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

/**
 * Keeps the last project opened by a user, one row per network user (`UltimoProyecto.cls:97`).
 * The table is unique by project and user, so an existing row for the project is reused.
 */
async function registrarUltimoProyecto(
  db: Kysely<Database>,
  usuarioId: string,
  idProyecto: number,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const persona = await trx
      .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
      .select("usuariored")
      .where(sql<boolean>`id::text = ${usuarioId}`)
      .executeTakeFirst();
    const usuario = persona?.usuariored?.trim();
    if (!usuario) return;
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`ultimo-proyecto:${usuario.toLowerCase()}`}))`.execute(
      trx,
    );
    const fila = await trx
      .selectFrom("gestion_riesgos_legacy.tbultimoproyecto")
      .select("idultimoproyecto")
      .where(sql<boolean>`lower(usuario) = lower(${usuario})`)
      .orderBy(sql`(idproyecto = ${idProyecto}) DESC NULLS LAST`)
      .orderBy("fecha", (o) => o.desc().nullsLast())
      .limit(1)
      .executeTakeFirst();
    const valores = { idproyecto: idProyecto, fecha: new Date() };
    if (fila) {
      await trx
        .updateTable("gestion_riesgos_legacy.tbultimoproyecto")
        .set(valores)
        .where("idultimoproyecto", "=", fila.idultimoproyecto)
        .execute();
    } else {
      await trx
        .insertInto("gestion_riesgos_legacy.tbultimoproyecto")
        .values({ ...valores, usuario })
        .execute();
    }
  });
}

/** Calidad sees every project; a Técnico, only the ones they are authorized for. */
async function soloVisibles<
  T extends { idexpediente: number | null; cadenanombreautorizados: string | null },
>(db: Kysely<Database>, identidad: Identidad, consulta: Promise<T[]>): Promise<T[]> {
  if (esDeCalidad(identidad)) return consulta;
  const [expedientesUsuario, proyectos] = await Promise.all([
    cargarResponsablesUsuario(db, identidad),
    consulta,
  ]);
  return proyectos.filter((p) =>
    tecnicoAutorizadoEnProyecto(identidad, {
      responsablesExpedienteIds:
        p.idexpediente != null && expedientesUsuario.has(p.idexpediente)
          ? [Number(identidad.usuarioId)]
          : [],
      cadenaNombreAutorizados: p.cadenanombreautorizados,
    }),
  );
}

/**
 * The Calidad names come from the projects themselves: the web role cannot read the leaving date
 * of the users, so people who have left still appear while a project names them.
 */
async function listarOpcionesFiltro(
  db: Kysely<Database>,
  identidad: Identidad,
): Promise<OpcionesFiltro> {
  const visibles = await soloVisibles(
    db,
    identidad,
    db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idexpediente", "nombreusuariocalidad", "cadenanombreautorizados"])
      .execute(),
  );
  const idsExpediente = [...new Set(visibles.flatMap((p) => p.idexpediente ?? []))];
  const responsables =
    idsExpediente.length === 0
      ? []
      : await db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
          .innerJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
          .select("u.nombre")
          .distinct()
          .where("r.idexpediente", "in", idsExpediente)
          .execute();
  const ordenar = (nombres: (string | null)[]) =>
    [...new Set(nombres.flatMap((n) => n?.trim() || []))].sort((a, b) => a.localeCompare(b, "es"));
  return {
    responsables: ordenar(responsables.map((r) => r.nombre)),
    calidad: ordenar(visibles.map((p) => p.nombreusuariocalidad)),
  };
}

async function listarGestiones(
  db: Kysely<Database>,
  identidad: Identidad,
  filtros: FiltrosGestiones,
): Promise<ListaGestiones> {
  const visibles = await soloVisibles(
    db,
    identidad,
    (() => {
      let consulta = db
        .selectFrom("gestion_riesgos_legacy.tbproyectos")
        .select([
          "idproyecto",
          "idexpediente",
          "proyecto",
          "nombreproyecto",
          "juridica",
          "cliente",
          "codigodocumento",
          "nombreusuariocalidad",
          "elaborado",
          "fechacierre",
          "fechaprevistacierre",
          "fechamaxproximapublicacion",
          "cadenanombreautorizados",
        ]);

      if (filtros.estado === "activas") {
        consulta = consulta.where("fechacierre", "is", null);
      } else if (filtros.estado === "cerradas") {
        consulta = consulta.where("fechacierre", "is not", null);
      }

      if (filtros.responsable) {
        consulta = consulta.where((eb) =>
          eb.exists(
            eb
              .selectFrom("expedientes_legacy.tbexpedientesresponsables as r")
              .innerJoin("lanzadera_legacy.tbusuariosaplicaciones as u", "u.id", "r.idusuario")
              .select("r.idusuario")
              .whereRef("r.idexpediente", "=", "gestion_riesgos_legacy.tbproyectos.idexpediente")
              .where(sql<boolean>`lower(trim(u.nombre)) = lower(${filtros.responsable})`),
          ),
        );
      }

      if (filtros.calidad) {
        consulta = consulta.where(
          sql<boolean>`lower(trim(nombreusuariocalidad)) = lower(${filtros.calidad})`,
        );
      }

      if (filtros.q) {
        const patron = `%${escaparLike(filtros.q)}%`;
        consulta = consulta.where((eb) =>
          eb.or([
            sql<boolean>`proyecto ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`nombreproyecto ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`juridica ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`cliente ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`codigodocumento ILIKE ${patron} ESCAPE '\\'`,
          ]),
        );
      }

      return consulta.orderBy("proyecto", "asc").orderBy("idproyecto", "desc").execute();
    })(),
  );

  if (visibles.length === 0) return { total: 0, gestiones: [] };

  const idsProyecto = visibles.map((p) => p.idproyecto);
  const ediciones = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
    .select([
      "idedicion",
      "idproyecto",
      "edicion",
      "fechapublicacion",
      "fechamaxproximapublicacion",
      "fechaultimocambio",
      "usuarioultimocambio",
    ])
    .where("idproyecto", "in", idsProyecto)
    .orderBy("edicion", "desc")
    .orderBy("idedicion", "desc")
    .execute();

  const edicionesPorProyecto = new Map<number, typeof ediciones>();
  for (const ed of ediciones) {
    const lista = edicionesPorProyecto.get(ed.idproyecto) ?? [];
    lista.push(ed);
    edicionesPorProyecto.set(ed.idproyecto, lista);
  }

  const idsUltimaEdicion: number[] = [];
  for (const lista of edicionesPorProyecto.values()) {
    const ultima = lista[0];
    if (ultima) idsUltimaEdicion.push(ultima.idedicion);
  }

  const riesgosPorEdicion = new Map<number, number>();
  if (idsUltimaEdicion.length > 0) {
    const riesgos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idedicion", "estado", "fecharetirado"])
      .where("idedicion", "in", idsUltimaEdicion)
      .execute();
    for (const r of riesgos) {
      if (!esRiesgoRetirado(r)) {
        riesgosPorEdicion.set(r.idedicion, (riesgosPorEdicion.get(r.idedicion) ?? 0) + 1);
      }
    }
  }

  const nombreAutor = await nombrarAutores(
    db,
    [...edicionesPorProyecto.values()].map((eds) => eds[0]?.usuarioultimocambio),
  );
  const gestiones: GestionResumen[] = visibles.map((p) => {
    const eds = edicionesPorProyecto.get(p.idproyecto) ?? [];
    const ultima = eds[0];
    const publicada = eds.find((e) => e.fechapublicacion != null);
    return {
      idProyecto: p.idproyecto,
      idExpediente: p.idexpediente,
      proyecto: p.proyecto ?? `PRY-${p.idproyecto}`,
      nombreProyecto: p.nombreproyecto ?? p.proyecto ?? `Proyecto ${p.idproyecto}`,
      juridica: p.juridica,
      cliente: p.cliente,
      codigoDocumento: p.codigodocumento,
      responsableCalidad: p.nombreusuariocalidad,
      elaborado: p.elaborado,
      cerrado: p.fechacierre != null,
      fechaCierre: fechaIso(p.fechacierre),
      fechaPrevistaCierre: fechaIso(p.fechaprevistacierre),
      fechaMaxProximaPublicacion: fechaIso(
        ultima?.fechamaxproximapublicacion ?? p.fechamaxproximapublicacion,
      ),
      edicionActual: ultima?.edicion ?? null,
      idEdicionActual: ultima?.idedicion ?? null,
      edicionActivaPublicada: ultima ? ultima.fechapublicacion != null : false,
      ultimaPublicada: publicada
        ? { edicion: publicada.edicion, fecha: fechaIso(publicada.fechapublicacion) }
        : null,
      totalEdiciones: eds.length,
      riesgosActivos: ultima ? (riesgosPorEdicion.get(ultima.idedicion) ?? 0) : 0,
      fechaUltimoCambio: fechaHoraIso(ultima?.fechaultimocambio),
      usuarioUltimoCambio: nombreAutor(ultima?.usuarioultimocambio),
    };
  });

  return { total: gestiones.length, gestiones };
}

export function registrarRutasGestiones(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/gestiones", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const parsed = filtrosGestionesSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Los filtros de búsqueda no son válidos." });
    }
    return listarGestiones(db, request.identidad, parsed.data);
  });

  app.get("/api/gestiones/opciones-filtro", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    return listarOpcionesFiltro(db, request.identidad);
  });

  app.get("/api/gestiones/excel", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const parsed = filtrosGestionesSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Los filtros de exportación no son válidos." });
    }
    const { total, gestiones } = await listarGestiones(db, request.identidad, parsed.data);
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "gestiones de riesgo") });
    }
    const filas = gestiones.map((g) => ({
      c0: g.proyecto,
      c1: g.nombreProyecto,
      c2: g.juridica,
      c3: g.cliente,
      c4: g.responsableCalidad,
      c5: g.cerrado ? "Cerrada" : "Activa",
      c6: g.edicionActual,
      c7:
        g.edicionActual == null
          ? "Sin ediciones"
          : g.edicionActivaPublicada
            ? "Publicada"
            : "En curso",
      c8: g.riesgosActivos,
      c9: g.fechaMaxProximaPublicacion,
      c10: g.fechaUltimoCambio,
    }));
    return responderXlsx(reply, filas, "gestiones-riesgo.xlsx", LIBRO_GESTIONES);
  });

  app.get("/api/ultimo-proyecto", async (request, reply): Promise<UltimoProyecto> => {
    if (!db) {
      return reply.code(503).send({ error: SIN_BASE }) as unknown as UltimoProyecto;
    }
    if (!request.identidad) throw new Error("Falta la identidad");
    const identidad = request.identidad;

    const registros = await db
      .selectFrom("gestion_riesgos_legacy.tbultimoproyecto as u")
      .innerJoin("gestion_riesgos_legacy.tbproyectos as p", "p.idproyecto", "u.idproyecto")
      .select([
        "p.idproyecto",
        "p.idexpediente",
        "p.proyecto",
        "p.nombreproyecto",
        "p.cadenanombreautorizados",
        "u.fecha",
      ])
      // The desktop client stores the network user, not the display name.
      .innerJoin("lanzadera_legacy.tbusuariosaplicaciones as l", (join) =>
        join.on(sql<boolean>`lower(l.usuariored) = lower(u.usuario)`),
      )
      .where(sql<boolean>`l.id::text = ${identidad.usuarioId}`)
      .orderBy("u.fecha", "desc")
      .orderBy("u.idultimoproyecto", "desc")
      .limit(10)
      .execute();

    if (registros.length === 0) {
      return { idProyecto: null, proyecto: null, nombreProyecto: null, fecha: null };
    }

    const verTodo = esDeCalidad(identidad);
    const expedientesUsuario = verTodo
      ? new Set<number>()
      : await cargarResponsablesUsuario(db, identidad);

    const elegido = registros.find(
      (r) =>
        verTodo ||
        tecnicoAutorizadoEnProyecto(identidad, {
          responsablesExpedienteIds:
            r.idexpediente != null && expedientesUsuario.has(r.idexpediente)
              ? [Number(identidad.usuarioId)]
              : [],
          cadenaNombreAutorizados: r.cadenanombreautorizados,
        }),
    );

    if (!elegido) {
      return { idProyecto: null, proyecto: null, nombreProyecto: null, fecha: null };
    }

    return {
      idProyecto: elegido.idproyecto,
      proyecto: elegido.proyecto,
      nombreProyecto: elegido.nombreproyecto,
      fecha: fechaHoraIso(elegido.fecha),
    };
  });

  app.put("/api/ultimo-proyecto", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!request.identidad) throw new Error("Falta la identidad");
    const identidad = request.identidad;
    const body = registrarUltimoProyectoBodySchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "La gestión indicada no es válida." });
    const { idProyecto } = body.data;

    const proyecto = db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["idexpediente", "cadenanombreautorizados"])
      .where("idproyecto", "=", idProyecto);
    if ((await proyecto.execute()).length === 0) {
      return reply
        .code(404)
        .send({ error: "No se ha encontrado la gestión de riesgo solicitada." });
    }
    if ((await soloVisibles(db, identidad, proyecto.execute())).length === 0) {
      return reply
        .code(403)
        .send({ error: "No tiene permisos para consultar esta gestión de riesgo." });
    }
    await registrarUltimoProyecto(db, identidad.usuarioId, idProyecto);
    return reply.code(204).send();
  });
}
