import { type RawBuilder, sql } from "kysely";

/**
 * Nombre de cada persona por su id de la Lanzadera, el que guardan los expedientes. Manda la Lanzadera, haya entrado o
 * no en la web y esté o no de baja: el Access tampoco mira `FechaBaja` para enseñar un nombre (`constructor.bas:56-70`,
 * `modInformeVivo.bas:139`). La cuenta de la web es la reserva de quien la Lanzadera no tiene. A lo sumo, una fila por id.
 */
export const PERSONAS = sql`(
  SELECT l.id, l.nombre FROM lanzadera_legacy.tbusuariosaplicaciones l
  WHERE btrim(l.nombre) <> ''
  UNION ALL
  SELECT w.id_lanzadera AS id, w.nombre FROM expedientes.usuarios w
  WHERE w.id_lanzadera IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones l
                    WHERE l.id = w.id_lanzadera AND btrim(l.nombre) <> '')
)`;

/**
 * El nombre para enseñar, a partir de la columna con el id y del alias de `PERSONAS` unido con `LEFT JOIN`. Quien no está
 * en ningún sitio sale con su id y nunca en blanco: es el texto de la ficha del Access (`modResponsablesEdit.bas:511`).
 * Sin responsable (vacío o 0), `NULL`.
 */
export const nombreVisible = (id: string, alias: string): RawBuilder<string | null> =>
  sql`CASE WHEN ${sql.ref(id)} <> 0
    THEN coalesce(${sql.ref(`${alias}.nombre`)}, '(usuario ' || ${sql.ref(id)} || ' no encontrado)') END`;

export const NOMBRE_CALIDAD = nombreVisible("e.idresponsablecalidad", "uc");
export const NOMBRE_SEGURIDAD = nombreVisible("e.idresponsableseguridad", "us");
