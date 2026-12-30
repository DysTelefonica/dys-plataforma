import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type Selectable, sql } from "kysely";
import { z } from "zod";
import {
  type ActualizarBibliotecaBody,
  actualizarBibliotecaBodySchema,
  type BibliotecaEliminadoRespuesta,
  type BibliotecaItem,
  type BibliotecaRespuesta,
  type BibliotecaUsoRespuesta,
  type CrearBibliotecaBody,
  crearBibliotecaBodySchema,
} from "../shared/biblioteca.js";
import { SUPLANTACION } from "../shared/me.js";
import type { Database } from "./db.js";
import { esCodigoBibliotecaReservado, siguienteCodigoBiblioteca } from "./estados-riesgo-logica.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { escaparLike, esSi, fechaIso } from "./publicabilidad.js";
import { parsearFechaLocal, primerErrorZod } from "./riesgos-escritura.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
export const SOLO_CALIDAD_BIBLIOTECA =
  "Solo los perfiles de Calidad y Administrador pueden gestionar o consultar la biblioteca de riesgos.";
export const ERROR_SUPLANTACION_BIBLIOTECA =
  "En modo «Ver como» o suplantación solo se permite consultar; no puede modificar la biblioteca de riesgos.";

const booleanoConsultaSchema = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .optional()
  .transform((v) => {
    if (v === undefined) return true;
    if (typeof v === "boolean") return v;
    return v === "true" || v === "1";
  });

const queryBibliotecaSchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
  familia: z.string().trim().max(200).optional().default(""),
  soloActivos: booleanoConsultaSchema,
});

const paramsBibliotecaSchema = z.object({
  id: z.coerce.number().int().positive(),
});

type FilaBiblioteca = Selectable<Database["gestion_riesgos_legacy.tbbibliotecariesgos"]>;

function mapearFilaBiblioteca(f: FilaBiblioteca): BibliotecaItem {
  return {
    idRiesgoTipo: f.idriesgotipo,
    codigo: f.codigo?.trim() || `BIB-${f.idriesgotipo}`,
    tipo: f.tipo,
    familia: f.familia,
    descripcion: f.descripcion?.trim() || "",
    usuario: f.usuario,
    fechaAlta: fechaIso(f.fechaalta),
    fechaModificacion: fechaIso(f.fechamodificacion),
    activo: esSi(f.activo),
  };
}

/** Rejects impersonation and non-Calidad profiles on mutating Biblioteca routes BEFORE DB queries. */
function obtenerIdentidadEscrituraBiblioteca(
  request: FastifyRequest,
  reply: FastifyReply,
): Identidad | null {
  if (!request.identidad) throw new Error("Falta la identidad");
  if (request.identidad.suplantacion) {
    reply.code(403).send({ error: ERROR_SUPLANTACION_BIBLIOTECA, codigo: SUPLANTACION });
    return null;
  }
  if (!esDeCalidad(request.identidad)) {
    reply.code(403).send({ error: SOLO_CALIDAD_BIBLIOTECA });
    return null;
  }
  return request.identidad;
}

async function listarBiblioteca(
  db: Kysely<Database>,
  filtros: { q: string; familia: string; soloActivos: boolean },
): Promise<BibliotecaRespuesta> {
  const [familiasRows, filas] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
      .select("familia")
      .distinct()
      .where("familia", "is not", null)
      .orderBy("familia", "asc")
      .execute(),
    (() => {
      let consulta = db.selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos").selectAll();

      if (filtros.familia) {
        consulta = consulta.where("familia", "=", filtros.familia);
      }

      if (filtros.q) {
        const patron = `%${escaparLike(filtros.q)}%`;
        consulta = consulta.where((eb) =>
          eb.or([
            sql<boolean>`codigo ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`tipo ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`familia ILIKE ${patron} ESCAPE '\\'`,
            sql<boolean>`descripcion ILIKE ${patron} ESCAPE '\\'`,
          ]),
        );
      }

      return consulta.orderBy("codigo", "asc").orderBy("idriesgotipo", "asc").execute();
    })(),
  ]);

  const elementos = filas
    .map(mapearFilaBiblioteca)
    .filter((item) => (!filtros.soloActivos ? true : item.activo));

  const familias = familiasRows
    .map((f) => f.familia?.trim() ?? "")
    .filter((f): f is string => f.length > 0);

  return {
    total: elementos.length,
    familias,
    elementos,
  };
}

async function consultarUsoBibliotecaDb(
  db: Kysely<Database>,
  idRiesgoTipo: number,
): Promise<{ estado: 200; datos: BibliotecaUsoRespuesta } | { estado: 404; error: string }> {
  const item = await db
    .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .select(["idriesgotipo", "codigo"])
    .where("idriesgotipo", "=", idRiesgoTipo)
    .executeTakeFirst();

  if (!item) {
    return { estado: 404, error: "No se ha encontrado el riesgo de biblioteca solicitado." };
  }

  const codigo = item.codigo?.trim() || `BIB-${item.idriesgotipo}`;
  const referencias = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgos as r")
    .innerJoin("gestion_riesgos_legacy.tbproyectosediciones as e", "e.idedicion", "r.idedicion")
    .innerJoin("gestion_riesgos_legacy.tbproyectos as p", "p.idproyecto", "e.idproyecto")
    .select(["r.idriesgo", "p.idproyecto", "p.proyecto", "p.nombreproyecto"])
    .where(sql<boolean>`lower(trim(coalesce(r.codriesgobiblioteca, ''))) = lower(${codigo})`)
    .execute();

  const porProyecto = new Map<
    number,
    { idProyecto: number; proyecto: string; nombreProyecto: string; riesgos: number }
  >();
  for (const ref of referencias) {
    const actual = porProyecto.get(ref.idproyecto);
    if (actual) {
      actual.riesgos += 1;
    } else {
      porProyecto.set(ref.idproyecto, {
        idProyecto: ref.idproyecto,
        proyecto: ref.proyecto ?? `PRY-${ref.idproyecto}`,
        nombreProyecto: ref.nombreproyecto ?? ref.proyecto ?? `Proyecto ${ref.idproyecto}`,
        riesgos: 1,
      });
    }
  }

  const proyectos = [...porProyecto.values()].sort((a, b) =>
    a.proyecto.localeCompare(b.proyecto, "es", { numeric: true }),
  );

  return {
    estado: 200,
    datos: {
      idRiesgoTipo: item.idriesgotipo,
      codigo,
      esReservadoRetipificacion: esCodigoBibliotecaReservado(codigo),
      usadoEnRiesgos: referencias.length,
      proyectos,
    },
  };
}

async function crearItemBibliotecaDb(
  db: Kysely<Database>,
  identidad: Identidad,
  body: CrearBibliotecaBody,
): Promise<{ estado: 201; datos: BibliotecaItem } | { estado: 409; error: string }> {
  const descripcion = body.descripcion.trim();
  const familia = body.familia.trim();
  const tipo = body.tipo?.trim() || null;

  const [duplicado, codigosRows] = await Promise.all([
    db
      .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
      .select("idriesgotipo")
      .where(sql<boolean>`lower(trim(coalesce(descripcion, ''))) = lower(${descripcion})`)
      .executeTakeFirst(),
    db.selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos").select("codigo").execute(),
  ]);

  if (duplicado) {
    return {
      estado: 409,
      error: "Ya existe un riesgo en la biblioteca con la misma descripción.",
    };
  }

  const codigo = siguienteCodigoBiblioteca(codigosRows.map((c) => c.codigo));
  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);

  const insertado = await db
    .insertInto("gestion_riesgos_legacy.tbbibliotecariesgos")
    .values({
      codigo,
      tipo,
      familia,
      descripcion,
      usuario: identidad.nombre,
      fechaalta: parsearFechaLocal(hoyIso),
      fechamodificacion: null,
      activo: body.activo,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return {
    estado: 201,
    datos: mapearFilaBiblioteca(insertado),
  };
}

async function actualizarItemBibliotecaDb(
  db: Kysely<Database>,
  identidad: Identidad,
  idRiesgoTipo: number,
  body: ActualizarBibliotecaBody,
): Promise<{ estado: 200; datos: BibliotecaItem } | { estado: 404 | 409; error: string }> {
  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .selectAll()
    .where("idriesgotipo", "=", idRiesgoTipo)
    .executeTakeFirst();

  if (!existente) {
    return { estado: 404, error: "No se ha encontrado el riesgo de biblioteca solicitado." };
  }

  if (esCodigoBibliotecaReservado(existente.codigo)) {
    return {
      estado: 409,
      error: "El riesgo reservado R-PR-30 (pendiente de retipificación) no se puede modificar.",
    };
  }

  const descripcion = body.descripcion.trim();
  const duplicado = await db
    .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .select("idriesgotipo")
    .where("idriesgotipo", "!=", idRiesgoTipo)
    .where(sql<boolean>`lower(trim(coalesce(descripcion, ''))) = lower(${descripcion})`)
    .executeTakeFirst();

  if (duplicado) {
    return {
      estado: 409,
      error: "Ya existe otro riesgo en la biblioteca con la misma descripción.",
    };
  }

  const ahora = new Date();
  const hoyIso = fechaIso(ahora) ?? ahora.toISOString().slice(0, 10);
  const tipoFinal = body.tipo !== undefined ? body.tipo?.trim() || null : existente.tipo;

  const actualizado = await db
    .updateTable("gestion_riesgos_legacy.tbbibliotecariesgos")
    .set({
      familia: body.familia.trim(),
      descripcion,
      tipo: tipoFinal,
      activo: body.activo,
      usuario: identidad.nombre,
      fechamodificacion: parsearFechaLocal(hoyIso),
    })
    .where("idriesgotipo", "=", idRiesgoTipo)
    .returningAll()
    .executeTakeFirstOrThrow();

  return {
    estado: 200,
    datos: mapearFilaBiblioteca(actualizado),
  };
}

async function eliminarItemBibliotecaDb(
  db: Kysely<Database>,
  idRiesgoTipo: number,
): Promise<
  { estado: 200; datos: BibliotecaEliminadoRespuesta } | { estado: 404 | 409; error: string }
> {
  const existente = await db
    .selectFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .select(["idriesgotipo", "codigo"])
    .where("idriesgotipo", "=", idRiesgoTipo)
    .executeTakeFirst();

  if (!existente) {
    return { estado: 404, error: "No se ha encontrado el riesgo de biblioteca solicitado." };
  }

  const codigo = existente.codigo?.trim() || `BIB-${existente.idriesgotipo}`;
  if (esCodigoBibliotecaReservado(codigo)) {
    return {
      estado: 409,
      error: "El riesgo reservado R-PR-30 (pendiente de retipificación) no se puede eliminar.",
    };
  }

  const enUso = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgos")
    .select("idriesgo")
    .where(sql<boolean>`lower(trim(coalesce(codriesgobiblioteca, ''))) = lower(${codigo})`)
    .executeTakeFirst();

  if (enUso) {
    return {
      estado: 409,
      error:
        "No se puede eliminar este riesgo de biblioteca porque está referenciado por uno o más riesgos en proyectos.",
    };
  }

  await db
    .deleteFrom("gestion_riesgos_legacy.tbbibliotecariesgos")
    .where("idriesgotipo", "=", idRiesgoTipo)
    .execute();

  return {
    estado: 200,
    datos: {
      eliminado: true,
      idRiesgoTipo: existente.idriesgotipo,
      codigo,
    },
  };
}

export function registrarRutasBiblioteca(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/biblioteca", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD_BIBLIOTECA });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const parsed = queryBibliotecaSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "Los filtros de búsqueda de la biblioteca no son válidos." });
    }
    return listarBiblioteca(db, parsed.data);
  });

  app.get("/api/biblioteca/:id/uso", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD_BIBLIOTECA });
    }
    const params = paramsBibliotecaSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador del riesgo de biblioteca no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await consultarUsoBibliotecaDb(db, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.post("/api/biblioteca", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraBiblioteca(request, reply);
    if (!identidad) return;
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = crearBibliotecaBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await crearItemBibliotecaDb(db, identidad, body.data);
    if (res.estado !== 201) return reply.code(res.estado).send({ error: res.error });
    return reply.code(201).send(res.datos);
  });

  app.put("/api/biblioteca/:id", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraBiblioteca(request, reply);
    if (!identidad) return;
    const params = paramsBibliotecaSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador del riesgo de biblioteca no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const body = actualizarBibliotecaBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: primerErrorZod(body.error) });
    }
    const res = await actualizarItemBibliotecaDb(db, identidad, params.data.id, body.data);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });

  app.delete("/api/biblioteca/:id", async (request, reply) => {
    const identidad = obtenerIdentidadEscrituraBiblioteca(request, reply);
    if (!identidad) return;
    const params = paramsBibliotecaSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .code(400)
        .send({ error: "El identificador del riesgo de biblioteca no es válido." });
    }
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const res = await eliminarItemBibliotecaDb(db, params.data.id);
    if (res.estado !== 200) return reply.code(res.estado).send({ error: res.error });
    return res.datos;
  });
}
