import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";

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
