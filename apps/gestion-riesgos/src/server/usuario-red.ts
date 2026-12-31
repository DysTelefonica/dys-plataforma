import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";
import type { Identidad } from "./identidad.js";

/**
 * Network user of the person, which is what the legacy stores as the author of a change
 * (`Funciones Generales.bas:9233`, `RiesgoExterno.cls:839`).
 */
export async function resolverUsuarioRed(
  db: Kysely<Database>,
  identidad: Identidad,
): Promise<string> {
  const idNum = Number(identidad.usuarioId);
  if (Number.isInteger(idNum) && idNum > 0) {
    const row = await db
      .selectFrom("lanzadera_legacy.tbusuariosaplicaciones")
      .select(["usuariored", "nombre"])
      .where("id", "=", idNum)
      .executeTakeFirst();
    if (row?.usuariored?.trim()) return row.usuariored.trim();
    if (row?.nombre?.trim()) return row.nombre.trim();
  }
  return identidad.nombre;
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
  return (autor) => (autor?.trim() ? nombres.get(clave(autor)) || autor.trim() : null);
}
