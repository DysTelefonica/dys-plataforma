import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

/*
 * Las personas, las tareas, su historial y las respuestas del catálogo no se borran nunca: ni al actualizar, ni desde
 * el código. Si una de estas pruebas falla, no se cambia la prueba: se cambia lo que borra.
 */

const SERVIDOR = join(import.meta.dirname, "..", "src", "server");
const MIGRACIONES = join(SERVIDOR, "migrations");
const leer = (ruta: string) => readFileSync(ruta, "utf8");

/** Una fila en cada tabla, puesta con la migración que la crea. */
const DATOS: Record<string, string[]> = {
  "0002_tablero": [
    `INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, resolutores, columna, creada_en, actualizada_en)
      VALUES ('alfa', 'Un título', 'Una descripción', 'Persona Prueba01', '{Persona Prueba01}', '{Persona Prueba02}', 'rechazada', now(), now())`,
    `INSERT INTO desarrollo.rondas (tarea_id, numero, version_desplegada, ficha_resultado, ficha_probado, ficha_mal, ficha_autor, ficha_en)
      VALUES (1, 1, 'v1', 'rechazada', 'Lo probado', 'Lo que está mal', 'Persona Prueba01', now())`,
    `INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en)
      VALUES (1, 1, 'issue', 'org-ejemplo/repo-alfa', 7, 'Persona Prueba02', now())`,
    `INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
      VALUES (1, now(), 'Persona Prueba01', 'comentario', 'Un comentario')`,
    `INSERT INTO desarrollo.pantallazos (tarea_id, ronda, tipo, bytes, clave, autor, subido_en)
      VALUES (1, 1, 'image/png', 10, 'desarrollo/1/ejemplo', 'Persona Prueba01', now())`,
  ],
  "0003_clientes": [
    `INSERT INTO desarrollo.clientes (client_id, nombre, secreto_hash, alcances, creado_en, secreto_caduca_en)
      VALUES ('ia-ejemplo', 'IA de ejemplo', 'hash-inventado', '{leer}', now(), now())`,
    `INSERT INTO desarrollo.clientes_movimientos (client_id, tipo, alcances, version_secreto, hecho_en)
      VALUES ('ia-ejemplo', 'alta', '{leer}', 1, now())`,
  ],
  "0004_catalogo": [
    `INSERT INTO desarrollo.catalogo_participantes (aplicacion, usuario_id, nombre, terminado_en, terminado_version)
      VALUES ('alfa', '42', 'Persona Prueba01', now(), 'v1')`,
    `INSERT INTO desarrollo.catalogo_respuestas (aplicacion, usuario_id, funcion_id, decision, comentario, version, actualizada_en)
      VALUES ('alfa', '42', 'AA-001', 'queda', 'Un comentario', 'v1', now())`,
    `INSERT INTO desarrollo.catalogo_suplantaciones (aplicacion, usuario_id, actor_id, actor_nombre, accion, funcion_id, hecho_en)
      VALUES ('alfa', '42', '7', 'Persona Prueba03', 'responder', 'AA-001', now())`,
  ],
  "0006_respuestas_quitadas": [
    `INSERT INTO desarrollo.catalogo_respuestas_quitadas (aplicacion, usuario_id, funcion_id, decision, comentario, version, respondida_en, quitada_en)
      VALUES ('alfa', '42', 'AA-002', 'nose', 'Un comentario', 'v1', now(), now())`,
  ],
  "0011_confirmaciones_pendientes": [
    `INSERT INTO desarrollo.confirmaciones_pendientes (usuario_id, token_id, token_nombre, orden, tarea_id, datos, texto, estado, creado_en, caduca_en)
      VALUES ('42', 7, 'PC de casa', 'recolocar-a-resolucion', 1, '{"de":"rechazada","a":"aprobada"}'::jsonb, 'Mover la tarea DES-0001 («Un título») de «Rechazadas» a «Aprobadas» sin ficha de prueba, mediante su asistente «PC de casa».', 'pendiente', now(), now() + interval '30 minutes')`,
  ],
};

describe("al actualizar", () => {
  let bd: BdTemporal<Kysely<Database>>;
  beforeAll(async () => {
    bd = await crearBd<Kysely<Database>>({ conectar: createDb, migrar: async () => {} }, false);
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  /** Todas las filas de cada tabla propia, salvo las del registro de migraciones. */
  const contenido = async () => {
    const { rows: tablas } = await sql<{ nombre: string }>`
      SELECT table_name AS nombre FROM information_schema.tables
      WHERE table_schema = 'desarrollo' AND table_name NOT LIKE 'kysely%' ORDER BY 1`.execute(
      bd.db,
    );
    const filas: Record<string, object[]> = {};
    for (const { nombre } of tablas) {
      const { rows } = await sql<{ fila: object }>`
        SELECT to_jsonb(t) AS fila FROM ${sql.table(`desarrollo.${nombre}`)} AS t`.execute(bd.db);
      filas[nombre] = rows.map((r) => r.fila);
    }
    return filas;
  };

  it("cada migración conserva todas las filas que había, con los mismos valores", async () => {
    const nombres = (await crearMigrator(bd.db).getMigrations()).map((m) => m.name);
    for (const nombre of nombres) {
      const antes = nombre === "0001_esquema" ? {} : await contenido();
      const { error } = await crearMigrator(bd.db).migrateTo(nombre);
      expect(error, nombre).toBeUndefined();
      // Puede haber columnas o tablas nuevas; las filas y los valores de antes siguen todos.
      expect(await contenido(), nombre).toMatchObject(antes);
      for (const insertar of DATOS[nombre] ?? []) await sql.raw(insertar).execute(bd.db);
    }
    const final = await contenido();
    expect(Object.keys(final).length).toBeGreaterThanOrEqual(10);
    const vacias = Object.keys(final).filter((t) => final[t]?.length === 0);
    expect(vacias, "tablas sin datos de ejemplo en DATOS").toEqual([]);

    // Arrancar otra vez la misma versión no toca nada.
    const { error, results } = await crearMigrator(bd.db).migrateToLatest();
    expect(error).toBeUndefined();
    expect(results).toEqual([]);
    expect(await contenido()).toEqual(final);
  });
});

describe("en el código", () => {
  const BORRADO =
    /deleteFrom\("([^"]+)"|\b(?:delete\s+from|truncate(?:\s+table)?|drop\s+(?:table|column|schema|database)(?:\s+if\s+exists)?)\s+([\w."]+)/gi;
  const borradosDe = (texto: string) =>
    [...texto.matchAll(BORRADO)].map((m) => m[1] ?? m[2] ?? m[0]);

  it("el servidor solo quita dos cosas, y las dos las pide una persona o su IA", () => {
    const borrados = readdirSync(SERVIDOR)
      .filter((f) => f.endsWith(".ts"))
      .sort()
      .flatMap((f) => borradosDe(leer(join(SERVIDOR, f))).map((que) => `${f}: ${que}`));
    expect(borrados).toEqual([
      // Quien responde deja en blanco su propia respuesta: lo que había pasa a `catalogo_respuestas_quitadas`.
      "rutas-catalogo.ts: desarrollo.catalogo_respuestas",
      // Quitar un enlace de la ronda en curso: queda en el historial, con su motivo.
      "rutas-tareas.ts: desarrollo.vinculos",
    ]);
  });

  const ficheros = readdirSync(MIGRACIONES).filter((f) => f.endsWith(".ts"));

  it.each(ficheros)("%s no borra nada al aplicarse", (fichero) => {
    const [aplicar] = leer(join(MIGRACIONES, fichero)).split("export async function down");
    expect(aplicar).toContain("export async function up");
    expect(borradosDe(aplicar ?? "")).toEqual([]);
  });

  describe("deshacer una migración", () => {
    afterEach(() => vi.unstubAllEnvs());

    it.each(ficheros)("%s no se puede deshacer en producción", async (fichero) => {
      vi.stubEnv("NODE_ENV", "production");
      const { down } = await import(join(MIGRACIONES, fichero));
      // Sin `down` no hay nada que deshacer. Con él, se niega antes de usar la base.
      if (down)
        await expect(down(undefined)).rejects.toThrow("solo se admite en development y test");
    });
  });
});
