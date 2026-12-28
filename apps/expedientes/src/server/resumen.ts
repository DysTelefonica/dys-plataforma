import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { type Resumen, RUTA_RESUMEN } from "../shared/resumen.js";
import { TAREAS } from "../shared/tareas.js";
import type { Database } from "./db.js";
import { hoyEnMadrid } from "./fechas.js";
import { contarTarea } from "./tareas.js";

const DETALLE = "Las listas son las del departamento, no las de cada persona.";

/**
 * Los totales de las cinco listas de `/api/tareas`, con las mismas consultas. Un expediente que está en dos listas
 * cuenta dos veces, como en la suma que enseña el menú. No lee la identidad: no depende de quién pregunta.
 */
export function registrarResumen(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  app.get(RUTA_RESUMEN, async (_request, reply): Promise<Resumen> => {
    const hoy = hoyEnMadrid(ahora());
    const recuentos = await Promise.all(
      TAREAS.map(async (t) => ({
        urgente: t.urgencia === "urgente",
        n: await contarTarea(db, t.id, hoy),
      })),
    );
    const suma = (lista: typeof recuentos) => lista.reduce((total, { n }) => total + n, 0);
    reply.header("Cache-Control", "no-store");
    return {
      pendientes: suma(recuentos),
      urgentes: suma(recuentos.filter((r) => r.urgente)),
      detalle: DETALLE,
    };
  });
}
