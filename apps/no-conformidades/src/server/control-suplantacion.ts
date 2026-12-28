import { exigirEscrituraPermitida, rutaDe } from "@dys/identidad";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { RUTA_RESUMEN } from "../shared/resumen.js";
import type { Database } from "./db.js";

/**
 * La portada de la Lanzadera pide los totales sin que nadie abra la aplicación: mirarla no es entrar. Solo esa ruta, tal
 * cual y con GET, como la reconocen la puerta y la Lanzadera; escrita de cualquier otra forma, se anota.
 */
const esLecturaDeResumen = ({ method, url }: FastifyRequest) =>
  method === "GET" && url === RUTA_RESUMEN;

/**
 * Auditoría de lo que se hace viendo o actuando como otra persona, y sus reglas de escritura: viendo, ninguna;
 * actuando, solo confirmada. Va justo después de `registrarAcceso` y antes de cualquier otro rechazo, para anotarlos
 * todos. Cada petición añade una fila, que no se vuelve a tocar: cómo terminó está en el registro, con la misma
 * correlación. Si no se puede añadir, la petición responde 500 y no se atiende.
 */
export function registrarControlSuplantacion(app: FastifyInstance, db: Kysely<Database>): void {
  app.addHook("onRequest", async (request, reply) => {
    const s = request.identidad?.suplantacion;
    if (!s || esLecturaDeResumen(request)) return;
    await db
      .insertInto("noconformidades.auditoria")
      .values({
        momento: new Date(),
        // Solo los identificadores: los nombres no se guardan.
        actor_id: Number(s.actor.id),
        sujeto_id: Number(s.sujeto.id),
        modo: s.modo,
        metodo: request.method,
        ruta: rutaDe(request),
        correlacion: request.traceContext.correlation_id,
      })
      .execute();
    await exigirEscrituraPermitida(request, reply);
  });
}
