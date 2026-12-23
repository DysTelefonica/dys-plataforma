import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Avisos } from "../shared/suplantacion.js";
import { type AuthDeps, requerirSesion } from "./auth.js";

const LIMITE_AVISOS = 50;
const idSchema = z.coerce.number().int().positive().max(2_147_483_647);
const VACIO: Avisos = { avisos: [], noLeidos: 0 };

export function registrarAvisos(app: FastifyInstance, deps: AuthDeps): void {
  const { db } = deps;

  // Mientras una persona administradora suplanta se devuelve vacío: no lee los avisos de la persona vista.
  app.get("/api/avisos", async (request, reply): Promise<Avisos | undefined> => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return undefined;
    if (sesion.suplantacion) return VACIO;
    const [filas, { total }] = await Promise.all([
      db
        .selectFrom("avisos_usuario")
        .select(["id", "momento", "texto", "leido"])
        .where("usuario_id", "=", sesion.actorId)
        .orderBy("momento", "desc")
        .orderBy("id", "desc")
        .limit(LIMITE_AVISOS)
        .execute(),
      db
        .selectFrom("avisos_usuario")
        .select((eb) => eb.fn.countAll<string>().as("total"))
        .where("usuario_id", "=", sesion.actorId)
        .where("leido", "=", false)
        .executeTakeFirstOrThrow(),
    ]);
    return {
      avisos: filas.map((f) => ({ ...f, momento: f.momento.toISOString() })),
      noLeidos: Number(total),
    };
  });

  app.post("/api/avisos/:id/leido", async (request, reply) => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return;
    const id = idSchema.safeParse((request.params as { id: string }).id);
    const { numUpdatedRows } = id.success
      ? await db
          .updateTable("avisos_usuario")
          .set({ leido: true })
          .where("id", "=", id.data)
          .where("usuario_id", "=", sesion.actorId)
          .executeTakeFirst()
      : { numUpdatedRows: 0n };
    if (numUpdatedRows === 0n) return reply.code(404).send({ error: "El aviso no existe." });
    return reply.code(204).send();
  });
}
