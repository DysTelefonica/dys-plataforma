import { open, unlink } from "node:fs/promises";
import { type Kysely, sql } from "kysely";
import type { Database } from "./db.js";
import { filaActiva } from "./permisos-legacy.js";

export type PersonaIdentificada = { id: string; email: string };

export type Identificadores = {
  /** Por cuenta de la web; el identificador es el `sub` del pase, no el de la cuenta. */
  personas: PersonaIdentificada[];
  /** Cuentas sin fila en la réplica: no entran en el fichero. */
  sinRegistro: number;
  /** De las que están en el fichero, las que no están activas en la réplica. */
  inactivas: number;
  /** Cuentas cuyo correo coincide con más de una fila de la réplica: no hay identificador fiable. */
  repetidas: number;
};

type Fila = {
  email: string;
  id: number | string | null;
  activado: number | null;
  fechabaja: Date | null;
  fechabloqueo: Date | null;
};

/**
 * Identificador de cada persona con cuenta en la Lanzadera: el `id` de `tbusuariosaplicaciones`, que es el `sub` de
 * su pase (nunca el `id` de `lanzadera.usuarios`, que es otra numeración). Se busca con la misma regla que
 * `fichaLegacyDe` (`lower(btrim(correo))`), pero sin ella porque esa devuelve `null` a quien no está activa y aquí
 * también se necesitan las inactivas. Una sola transacción de solo lectura con una instantánea fija: nunca escribe.
 */
export async function leerIdentificadores(db: Kysely<Database>): Promise<Identificadores> {
  const filas = await db
    .transaction()
    .setAccessMode("read only")
    .setIsolationLevel("repeatable read")
    .execute(
      async (trx) =>
        (
          await sql<Fila>`
            SELECT u.email, l.id, l.activado, l.fechabaja, l.fechabloqueo
            FROM lanzadera.usuarios u
            LEFT JOIN lanzadera_legacy.tbusuariosaplicaciones l
              ON lower(btrim(l.correousuario)) = lower(btrim(u.email))
            ORDER BY u.id, l.id`.execute(trx)
        ).rows,
    );

  const porCuenta = new Map<string, Fila[]>();
  for (const f of filas) porCuenta.set(f.email, [...(porCuenta.get(f.email) ?? []), f]);

  const resultado: Identificadores = { personas: [], sinRegistro: 0, inactivas: 0, repetidas: 0 };
  for (const [email, coincidencias] of porCuenta) {
    const [fila] = coincidencias;
    if (!fila || fila.id === null) {
      resultado.sinRegistro += 1;
    } else if (coincidencias.length > 1) {
      resultado.repetidas += 1;
    } else {
      // Sin valor en `activado` tampoco está activa; pero tiene registro, así que consta.
      if (!filaActiva({ ...fila, activado: fila.activado ?? 0 })) resultado.inactivas += 1;
      resultado.personas.push({ id: String(fila.id), email });
    }
  }
  return resultado;
}

/** El contenido del fichero que entiende la importación de servicios comunes; nada más que identificadores y correos. */
export const contenidoFichero = (personas: PersonaIdentificada[]): string =>
  `${JSON.stringify({ formato: 1, personas }, null, 2)}\n`;

/**
 * Crea el fichero de forma exclusiva y con permisos 0600: si ya existe, falla sin tocarlo. Si la escritura falla a
 * medias, borra solo el fichero que esta llamada ha creado.
 */
export async function escribirSinSobrescribir(ruta: string, texto: string): Promise<void> {
  const fichero = await open(ruta, "wx", 0o600);
  try {
    await fichero.writeFile(texto);
    await fichero.close();
  } catch (error) {
    await fichero.close().catch(() => undefined);
    await unlink(ruta).catch(() => undefined);
    throw error;
  }
}
