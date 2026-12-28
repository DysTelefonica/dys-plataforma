import { esApi, exigirEscrituraPermitida, METODOS_SEGUROS, rutaDe } from "@dys/identidad";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { RUTA_AVISO_LEIDO } from "./avisos.js";
import type { Database } from "./db.js";

/** Lo que se anota en `auditoria` al responder una petición hecha durante una suplantación. */
export type AuditoriaPeticion = {
  /** `null` con el pase: la suplantación vive en la Lanzadera. */
  suplantacionId: number | null;
  actorId: number;
  actorNombre: string;
  sujetoId: number;
  /** `null` con el pase, que no lo trae. */
  motivoActuar: string | null;
  detalle: Record<string, unknown>;
  /** Fila «pendiente» ya insertada en `auditoria` antes de ejecutar el manejador. */
  filaId?: number;
  /** Aviso ya insertado junto a la fila pendiente (solo escrituras actuando). */
  avisoId?: number;
};

declare module "fastify" {
  interface FastifyRequest {
    auditoria: AuditoriaPeticion | null;
  }
}

/** Lo que cambia según de dónde venga la suplantación. */
export type ParteDelAdaptador = {
  /** Los únicos POST que siguen permitidos en solo lectura y sin confirmación (por patrón de ruta). */
  rutasDeControl: ReadonlySet<string>;
  /** Solo se llama con una suplantación en curso. */
  datosPropios: (
    request: FastifyRequest,
  ) => Pick<AuditoriaPeticion, "suplantacionId" | "motivoActuar">;
};

const AVISOS_SUPLANTANDO = "No puedes gestionar los avisos de otra persona mientras la ves.";
const CONFIRMACION_SIN_ACTUAR =
  "X-Confirmar-Actuar solo vale mientras estás actuando como otra persona.";

/**
 * Un único punto de control para toda petición a `/api` (los estáticos y la SPA no tocan la BD).
 * Va después del hook de acceso, que ya ha resuelto la sesión (con la caducidad):
 * - `onRequest`: durante una suplantación aplica solo lectura («ver») o la confirmación
 *   obligatoria («actuar»);
 * - `preHandler` anota la petición ANTES de ejecutar el manejador. Para una escritura actuando,
 *   la fila de auditoría (con ambas identidades) y el aviso a la persona se insertan juntos en una
 *   transacción: si falla, la petición responde 500 y el manejador no llega a escribir nada.
 *   Así una escritura nunca se confirma sin su auditoría ni su aviso (diseño elegido por ser el
 *   más simple: el manejador usa su propia conexión y no puede compartir transacción);
 * - `onSend` completa el resultado de esa fila (y retira el aviso si la escritura fue rechazada
 *   con 4xx) o, si la petición se rechazó antes del manejador, inserta la fila ya completa.
 */
export function registrarControlSuplantacion(
  app: FastifyInstance,
  { db, ahora }: { db: Kysely<Database>; ahora: () => Date },
  { rutasDeControl, datosPropios }: ParteDelAdaptador,
): void {
  app.decorateRequest("auditoria", null);

  app.addHook("onRequest", async (request, reply) => {
    // Solo se libran de la BD las lecturas de estáticos y de la SPA; cualquier escritura se controla.
    if (!esApi(request) && METODOS_SEGUROS.has(request.method)) return;
    const s = request.identidad?.suplantacion;
    if (!s) {
      if (request.headers["x-confirmar-actuar"] !== undefined) {
        return reply.code(409).send({ error: CONFIRMACION_SIN_ACTUAR });
      }
      return;
    }
    // La lectura de los totales para la portada no es usar la aplicación: no deja fila ni con «Ver como».
    if (request.identidad?.sinRegistrar) return;

    request.auditoria = {
      ...datosPropios(request),
      actorId: Number(s.actor.id),
      actorNombre: s.actor.nombre,
      sujetoId: Number(s.sujeto.id),
      detalle: { modo: s.modo },
    };
    if (METODOS_SEGUROS.has(request.method)) return;
    // Quien suplanta nunca gestiona los avisos de la persona vista, ni en «ver» ni en «actuar».
    if (request.routeOptions.url === RUTA_AVISO_LEIDO) {
      return reply.code(409).send({ error: AVISOS_SUPLANTANDO });
    }
    if (request.method === "POST" && rutasDeControl.has(request.routeOptions.url ?? "")) return;

    await exigirEscrituraPermitida(request, reply);
    if (reply.sent) return;
    request.auditoria.detalle.escritura = true;
  });

  app.addHook("preHandler", async (request) => {
    const a = request.auditoria;
    if (!a) return;
    const momento = ahora();
    const ruta = rutaDe(request);
    try {
      await db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto("expedientes.auditoria")
          .values({
            momento,
            actor_id: a.actorId,
            sujeto_id: a.sujetoId,
            suplantacion_id: a.suplantacionId,
            metodo: request.method,
            ruta,
            ip: request.ip,
            resultado: null,
            detalle: a.detalle,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        a.filaId = id;
        if (a.detalle.escritura) {
          const aviso = await trx
            .insertInto("expedientes.avisos_usuario")
            .values({
              usuario_id: a.sujetoId,
              momento,
              texto: `${a.actorNombre} realizó ${request.method} ${ruta} actuando como tú.${a.motivoActuar === null ? "" : ` Motivo: ${a.motivoActuar}`}`,
            })
            .returning("id")
            .executeTakeFirstOrThrow();
          a.avisoId = aviso.id;
        }
      });
    } catch (error) {
      // No se ejecuta el manejador; la respuesta de error no intenta auditarse otra vez.
      request.auditoria = null;
      throw error;
    }
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const a = request.auditoria;
    if (!a) return payload;
    if (a.filaId === undefined) {
      // Rechazada antes del manejador, o ruta de control que anota su evento al final.
      try {
        await db
          .insertInto("expedientes.auditoria")
          .values({
            momento: ahora(),
            actor_id: a.actorId,
            sujeto_id: a.sujetoId,
            suplantacion_id: a.suplantacionId,
            metodo: request.method,
            ruta: rutaDe(request),
            ip: request.ip,
            resultado: reply.statusCode,
            detalle: a.detalle,
          })
          .execute();
      } catch (error) {
        // Solo se perdona en los rechazos (p. ej. el 403 de solo lectura), donde no se hizo nada:
        // se conserva la respuesta y se deja constancia en el log. Un éxito sin auditoría no se oculta.
        if (reply.statusCode < 400) throw error;
        request.log.error({ err: error }, "no se pudo registrar la petición rechazada");
      }
      return payload;
    }
    try {
      const { filaId, avisoId } = a;
      const rechazada = reply.statusCode >= 400 && reply.statusCode < 500;
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable("expedientes.auditoria")
          .set({ resultado: reply.statusCode, detalle: a.detalle })
          .where("id", "=", filaId)
          .execute();
        if (avisoId !== undefined && rechazada) {
          await trx.deleteFrom("expedientes.avisos_usuario").where("id", "=", avisoId).execute();
        }
      });
    } catch (error) {
      // Lo ya confirmado no se puede deshacer: la fila pendiente queda como rastro de la petición.
      request.log.error({ err: error }, "no se pudo completar la auditoría de la petición");
    }
    return payload;
  });
}
