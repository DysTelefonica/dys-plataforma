import type { Kysely } from "kysely";
import type { Database, EntradasAplicacionTable } from "./db.js";
import type { Identidad } from "./suplantacion.js";

/**
 * Anota la primera vez que una sesión entra en una aplicación, o que se le rechaza por cada motivo; durante una
 * suplantación, la primera vez de esa suplantación. La puerta pregunta en cada petición: si ya consta, no escribe.
 */
export async function anotarEntrada(
  db: Kysely<Database>,
  { sesionId, actorId, efectivoId, suplantacion }: Identidad,
  aplicacion: string,
  resultado: EntradasAplicacionTable["resultado"],
  momento: Date,
): Promise<void> {
  const suplantacionId = suplantacion?.id ?? null;
  const consta = await db
    .selectFrom("entradas_aplicacion")
    .select("id")
    .where("sesion_id", "=", sesionId)
    .where("aplicacion", "=", aplicacion)
    .where("suplantacion_id", "is not distinct from", suplantacionId)
    .where("resultado", "=", resultado)
    .executeTakeFirst();
  if (consta) return;
  await db
    .insertInto("entradas_aplicacion")
    .values({
      momento,
      sesion_id: sesionId,
      aplicacion,
      actor_id: actorId,
      sujeto_id: suplantacion ? efectivoId : null,
      suplantacion_id: suplantacionId,
      resultado,
    })
    // Una página pide muchos recursos a la vez: solo una de esas peticiones escribe.
    .onConflict((oc) => oc.constraint("entradas_aplicacion_una_vez").doNothing())
    .execute();
}
