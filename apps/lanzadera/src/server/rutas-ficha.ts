import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { FichaConCuenta, FichaPersona, Perfil } from "../shared/personas.js";
import { type AuthDeps, requerirSesion } from "./auth.js";
import { diasHastaCaducar } from "./caducidad.js";
import { fichaDe, perfilDe } from "./ficha.js";
import { tieneAmbito } from "./ordenes.js";
import { Rechazo } from "./permisos-personas.js";
import { requerirAdmin } from "./suplantacion.js";
import { requerirTokenAdmin, type UsoTokens } from "./uso-tokens.js";

const idSchema = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

/** Solo lectura: ninguna de estas rutas escribe nada, ni siquiera auditoría propia. */
export function registrarFicha(app: FastifyInstance, deps: AuthDeps, usoTokens?: UsoTokens): void {
  const { db } = deps;

  const rechazar = (reply: FastifyReply, error: unknown) => {
    if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
    throw error;
  };

  /**
   * Lo que se añade a la ficha con un plazo fijado. Va aparte de `fichaDe`: cambia cada medianoche, y la ficha entera
   * se compara al reactivar a quien no tiene cuenta. Como en el Access, nada de quien no está activada.
   */
  const conCaducidad = <T extends FichaPersona>(ficha: T, desde: Date) => {
    const plazoDias = deps.contrasenaCaducaDias;
    if (plazoDias === undefined || !ficha.activado) return ficha;
    const { nuncaCaduca } = ficha;
    return {
      ...ficha,
      diasContrasena: diasHastaCaducar({ desde, ahora: deps.ahora(), plazoDias, nuncaCaduca }),
    };
  };

  /** La ficha de cualquier persona con cuenta, para quien administra (global, no solo de una aplicación). */
  app.get("/api/admin/personas/:id/ficha", async (request, reply) => {
    if (request.tokenValor != null) {
      const token = await requerirTokenAdmin(usoTokens, request, reply, {
        comprobarAmbitos: (a) => tieneAmbito(a, "personas", "datos", "leer"),
      });
      if (!token) return;
    } else {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return;
    }
    const ids = idSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    const cuenta = await db
      .selectFrom("usuarios")
      .select(["email", "nombre", "contrasena_desde"])
      .where("id", "=", ids.data.id)
      .executeTakeFirst();
    if (!cuenta) return reply.code(404).send({ error: "La persona no existe." });
    try {
      const ficha: FichaConCuenta = conCaducidad(
        await fichaDe(db, cuenta),
        cuenta.contrasena_desde,
      );
      return reply.header("Cache-Control", "no-store").send(ficha);
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  /** El perfil de la persona efectiva: no recibe ningún identificador, así que no hay forma de pedir otro. */
  app.get("/api/perfil", async (request, reply) => {
    const identidad = await requerirSesion(deps, request, reply);
    if (!identidad) return;
    const cuenta = await db
      .selectFrom("usuarios")
      .select(["email", "nombre", "contrasena_desde"])
      .where("id", "=", identidad.efectivoId)
      .executeTakeFirstOrThrow();
    try {
      const perfil: Perfil = conCaducidad(await perfilDe(db, cuenta), cuenta.contrasena_desde);
      return reply.header("Cache-Control", "no-store").send(perfil);
    } catch (error) {
      return rechazar(reply, error);
    }
  });
}
