import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { Avisos } from "../shared/suplantacion.js";
import type { Database } from "./db.js";

export const RUTA_AVISO_LEIDO = "/api/avisos/:id/leido";
const LIMITE_AVISOS = 50;
const idSchema = z.coerce.number().int().positive().max(2_147_483_647);
const VACIO: Avisos = { avisos: [], noLeidos: 0 };

export function registrarAvisos(app: FastifyInstance, { db }: { db: Kysely<Database> }): void {
  // Mientras una persona administradora suplanta se devuelve vacío: no lee los avisos de la persona vista.
  app.get("/api/avisos", async (request, reply): Promise<Avisos | undefined> => {
    const identidad = request.identidad;
    if (!identidad) {
      await reply.code(401).send({ error: "Sesión no iniciada." });
      return undefined;
    }
    if (identidad.suplantacion) return VACIO;
    const [filas, { total }] = await Promise.all([
      db
        .selectFrom("expedientes.avisos_usuario")
        .select(["id", "momento", "texto", "leido"])
        .where("usuario_id", "=", Number(identidad.usuarioId))
        .orderBy("momento", "desc")
        .orderBy("id", "desc")
        .limit(LIMITE_AVISOS)
        .execute(),
      db
        .selectFrom("expedientes.avisos_usuario")
        .select((eb) => eb.fn.countAll<string>().as("total"))
        .where("usuario_id", "=", Number(identidad.usuarioId))
        .where("leido", "=", false)
        .executeTakeFirstOrThrow(),
    ]);
    return {
      avisos: filas.map((f) => ({ ...f, momento: f.momento.toISOString() })),
      noLeidos: Number(total),
    };
  });

  app.post(RUTA_AVISO_LEIDO, async (request, reply) => {
    const identidad = request.identidad;
    if (!identidad) return reply.code(401).send({ error: "Sesión no iniciada." });
    const id = idSchema.safeParse((request.params as { id: string }).id);
    const { numUpdatedRows } = id.success
      ? await db
          .updateTable("expedientes.avisos_usuario")
          .set({ leido: true })
          .where("id", "=", id.data)
          .where("usuario_id", "=", Number(identidad.usuarioId))
          .executeTakeFirst()
      : { numUpdatedRows: 0n };
    if (numUpdatedRows === 0n) return reply.code(404).send({ error: "El aviso no existe." });
    return reply.code(204).send();
  });
}
