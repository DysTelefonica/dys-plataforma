import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";

export const ERROR_SIN_USUARIO_RED =
  "No se puede guardar: la cuenta con la que trabaja no tiene usuario de red. Pida a la administración de la Lanzadera que lo complete.";

/**
 * Network user of the person, which is what the legacy stores as the author of a change
 * (`Funciones Generales.bas:9233`, `RiesgoExterno.cls:839`). With `null` the write is rejected:
 * the display name is never stored in its place.
 */
export async function resolverUsuarioRed(
  db: Kysely<Database>,
  identidad: Identidad,
): Promise<string | null> {
  const idNum = Number(identidad.usuarioId);
  if (!Number.isInteger(idNum) || idNum <= 0) return null;
  const row = await db
    .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
    .select("usuariored")
    .where("id", "=", idNum)
    .executeTakeFirst();
  return row?.usuariored?.trim() || null;
}

/**
 * Display names of stored authors (`Edicion.UsuarioUltimoCambioObj`). An author that is not a known
 * network user is returned as stored: earlier web versions saved the name itself.
 */
export async function nombrarAutores(
  db: Kysely<Database>,
  autores: readonly (string | null | undefined)[],
): Promise<(autor: string | null | undefined) => string | null> {
  const clave = (autor: string) => autor.trim().toLowerCase();
  const buscados = [...new Set(autores.flatMap((a) => (a?.trim() ? [clave(a)] : [])))];
  const filas =
    buscados.length > 0
      ? await db
          .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
          .select(["usuariored", "nombre"])
          .where(sql<string>`lower(usuariored)`, "in", buscados)
          .execute()
      : [];
  const nombres = new Map(filas.map((f) => [clave(f.usuariored ?? ""), f.nombre?.trim()]));
  return (autor) => (autor ? nombres.get(clave(autor)) || autor : null);
}
