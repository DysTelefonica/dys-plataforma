import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { z } from "zod";
import type { BibliotecaRespuesta } from "../shared/biblioteca.js";
import type { Database } from "./db.js";
import { esDeCalidad } from "./identidad.js";
import { escaparLike, esSi, fechaIso } from "./publicabilidad.js";

const SIN_BASE = "La base de datos no está disponible en este entorno.";
const SOLO_CALIDAD =
  "Solo los perfiles de Calidad y Administrador pueden consultar la biblioteca de riesgos.";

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
    .map((f) => ({
      idRiesgoTipo: f.idriesgotipo,
      codigo: f.codigo?.trim() || `BIB-${f.idriesgotipo}`,
      tipo: f.tipo,
      familia: f.familia,
      descripcion: f.descripcion?.trim() || "",
      usuario: f.usuario,
      fechaAlta: fechaIso(f.fechaalta),
      fechaModificacion: fechaIso(f.fechamodificacion),
      activo: esSi(f.activo),
    }))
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

export function registrarRutasBiblioteca(app: FastifyInstance, db?: Kysely<Database>): void {
  app.get("/api/biblioteca", async (request, reply) => {
    if (!request.identidad) throw new Error("Falta la identidad");
    if (!esDeCalidad(request.identidad)) {
      return reply.code(403).send({ error: SOLO_CALIDAD });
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
}
