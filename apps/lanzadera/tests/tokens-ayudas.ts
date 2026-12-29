import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import type { AppOptions } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  conBd,
  construirApp,
  contrasenaDe,
  SESSION_SECRET,
  vaciarUsuarios,
} from "./helpers.js";

export type Cabeceras = Record<string, string>;

/** El identificador de una persona en `tbusuariosaplicaciones`, el que lleva `TOKENS_PERSONAS`. */
export const idLegacyDe = (correo: string) =>
  conBd(async (db) => {
    const { rows } = await sql<{
      id: number;
    }>`SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones
      WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(db);
    const fila = rows[0];
    if (!fila) throw new Error("persona sin fila en el legacy");
    return fila.id;
  });

/**
 * App con las cuentas sembradas desde cero y `TOKENS_PERSONAS` con los identificadores de estas personas. Con
 * `vaciar` falso conserva lo que hubiera (para arrancar otra vez, como un reinicio).
 */
export async function crearAppConTokens(
  correos: readonly string[] | undefined,
  opciones: Partial<AppOptions> = {},
  vaciar = true,
): Promise<FastifyInstance> {
  if (vaciar) await vaciarUsuarios();
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  const personas = correos && (await Promise.all(correos.map(idLegacyDe)));
  return construirApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    tokensPersonas: personas,
    ...opciones,
  });
}

export const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

export const CONTRASENA = (correo: string) => contrasenaDe(correo);

/** Todo lo que hay guardado en el esquema de la web, como texto: para comprobar que un dato no está en ninguna parte. */
export const todoElEsquema = () =>
  conBd(async (db) => {
    const { rows: tablas } = await sql<{ tabla: string }>`
      SELECT table_name AS tabla FROM information_schema.tables
      WHERE table_schema = 'lanzadera' AND table_type = 'BASE TABLE'`.execute(db);
    const volcado: string[] = [];
    for (const { tabla } of tablas) {
      const { rows } = await sql<{ fila: string }>`
        SELECT t::text AS fila FROM ${sql.table(`lanzadera.${tabla}`)} t`.execute(db);
      volcado.push(...rows.map((r) => r.fila));
    }
    return volcado.join("\n");
  });
