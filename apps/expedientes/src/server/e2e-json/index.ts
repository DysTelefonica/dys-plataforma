import type { Kysely } from "kysely";
import type { Database } from "../db.js";
import { cargarFamiliaE2E } from "./cargar.js";
import { hashE2E, payloadCanonicoE2E } from "./hash.js";
import { type MetaE2E, serializarJsonE2E } from "./serializar.js";

export { cargarFamiliaE2E } from "./cargar.js";
export { hashE2E, payloadCanonicoE2E } from "./hash.js";
export {
  type MetaE2E,
  type MiembroE2E,
  serializarJsonE2E,
  type ValorJsonE2E,
} from "./serializar.js";

/**
 * Lo que `E2EQueue_EnqueueFamilySnapshot` guarda en `TbE2ECola`: `JSONGenerado` (`json`) y
 * `HashDetectado` (`hash`), más el payload que se hashea.
 */
export type InstantaneaE2E = { json: string; payloadCanonico: string; hash: string };

/** Instantánea de los miembros de una familia (IDs ya expandidos y con su OrdinalE2E asignado). */
export async function generarJsonE2E(
  db: Kysely<Database>,
  ids: number[],
  meta: MetaE2E,
): Promise<InstantaneaE2E> {
  const miembros = await cargarFamiliaE2E(db, ids);
  const payloadCanonico = payloadCanonicoE2E(miembros);
  return {
    json: serializarJsonE2E(miembros, meta),
    payloadCanonico,
    hash: hashE2E(payloadCanonico),
  };
}
