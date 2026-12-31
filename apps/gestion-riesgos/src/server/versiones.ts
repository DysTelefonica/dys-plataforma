import type { FastifyInstance } from "fastify";
import { type Kysely, type Selectable, sql } from "kysely";
import { z } from "zod";
import type { InformeVersion, VersionesRespuesta } from "../shared/versiones.js";
import type { Database } from "./db.js";
import { ID_APLICACION_RIESGOS } from "./proyectos-escritura.js";
import { escaparLike, esSi, fechaIso } from "./publicabilidad.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";

const paramsVersionSchema = z.object({ id: z.coerce.number().int().positive().max(2147483647) });
const queryVersionesSchema = z.object({
  principal: z.enum(["Sí", "No"]).optional(),
  version: z.string().max(255).optional(),
  cambio: z.string().trim().max(200).optional(),
});

const nombreArchivo = (ruta: string | null): string | null =>
  ruta?.split(/[\\/]/).pop()?.trim() || null;

const aVersion = (v: Selectable<Database["control_cambios_legacy.tbaplicacionesversiones"]>) => ({
  idVersion: v.idversion,
  version: v.version ?? `Versión ${v.idversion}`,
  descripcion: v.descripcion,
  principal: v.versionprincipal,
  fechaInicio: fechaIso(v.fechainicio),
  fechaFin: fechaIso(v.fechafin),
});

const versionesPropias = (db: Kysely<Database>) =>
  db
    .selectFrom("control_cambios_legacy.tbaplicacionesversiones")
    .where("idaplicacion", "=", ID_APLICACION_RIESGOS);

async function listarVersiones(
  db: Kysely<Database>,
  { principal, version, cambio }: z.infer<typeof queryVersionesSchema>,
): Promise<VersionesRespuesta> {
  let consulta = versionesPropias(db).selectAll();
  if (principal) consulta = consulta.where("versionprincipal", "=", principal);
  if (version) consulta = consulta.where("version", "=", version);
  if (cambio) {
    consulta = consulta.where("idversion", "in", (eb) =>
      eb
        .selectFrom("control_cambios_legacy.tbversioncambios")
        .select("idversion")
        .where(sql<boolean>`nombrecambio ILIKE ${`%${escaparLike(cambio)}%`} ESCAPE '\\'`),
    );
  }
  const [todas, filas] = await Promise.all([
    versionesPropias(db).select("version").orderBy("idversion", "desc").execute(),
    consulta.orderBy("idversion", "desc").execute(),
  ]);
  return {
    versiones: todas.flatMap((v) => v.version || []),
    elementos: filas.map(aVersion),
  };
}

async function cargarInforme(
  db: Kysely<Database>,
  idVersion: number,
): Promise<InformeVersion | undefined> {
  const version = await versionesPropias(db)
    .selectAll()
    .where("idversion", "=", idVersion)
    .executeTakeFirst();
  if (!version) return undefined;
  const [cambios, documentos] = await Promise.all([
    db
      .selectFrom("control_cambios_legacy.tbversioncambios")
      .selectAll()
      .where("idversion", "=", idVersion)
      .orderBy("idcambio")
      .execute(),
    db
      .selectFrom("control_cambios_legacy.tbcambiodocumentos as d")
      .innerJoin("control_cambios_legacy.tbversioncambios as c", "c.idcambio", "d.idcambio")
      .select(["d.idcambio", "d.urldocumento"])
      .where("c.idversion", "=", idVersion)
      .orderBy("d.iddoc")
      .execute(),
  ]);
  return {
    ...aVersion(version),
    requisitosPrevios: nombreArchivo(version.urlrequisitosprevios),
    cambiosDeErrores: cambios.filter((c) => esSi(c.esbug)).length,
    cambiosDeMejoras: cambios.filter((c) => esSi(c.esmejora)).length,
    cambios: cambios.map((c) => ({
      idCambio: c.idcambio,
      codigo: c.codcambio,
      nombre: c.nombrecambio,
      descripcion: c.descripcioncambio,
      esError: c.esbug,
      esMejora: c.esmejora,
      documentos: documentos
        .filter((d) => d.idcambio === c.idcambio)
        .flatMap((d) => nombreArchivo(d.urldocumento) ?? []),
    })),
  };
}

/** Version history of this application: open to every role that can enter the application. */
export function registrarRutasVersiones(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/versiones", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const filtros = queryVersionesSchema.safeParse(request.query);
    if (!filtros.success) {
      return reply.code(400).send({ error: "Los filtros de versiones no son válidos." });
    }
    return listarVersiones(db, filtros.data);
  });

  app.get("/api/versiones/:id", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    const params = paramsVersionSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "El identificador de versión no es válido." });
    }
    const informe = await cargarInforme(db, params.data.id);
    return (
      informe ??
      reply.code(404).send({ error: "No se ha encontrado la versión solicitada de la aplicación." })
    );
  });
}
