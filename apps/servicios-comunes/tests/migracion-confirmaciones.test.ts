import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

/*
 * Migración 0011: tabla `desarrollo.confirmaciones_pendientes` para el «sí» expreso de operaciones delicadas pedidas
 * con un token personal. Solo añade la tabla y su índice; los datos existentes quedan intactos.
 */

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBd<Kysely<Database>>({ conectar: createDb, migrar: async () => {} }, false);
});
afterAll(async () => {
  await bd.cerrar();
});

describe("migración 0011: confirmaciones pendientes", () => {
  it("crea la tabla y su índice sobre una base existente sin tocar ninguna fila anterior", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0010_asistente")).error).toBeUndefined();
    await sql`INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, columna, creada_en, actualizada_en)
      VALUES ('alfa', 'Un título', 'Una descripción', 'Persona Prueba01', '{Persona Prueba01}', 'backlog', now(), now())`.execute(
      bd.db,
    );
    const tareasAntes = (
      await sql<{
        fila: object;
      }>`SELECT to_jsonb(t) AS fila FROM desarrollo.tareas t ORDER BY id`.execute(bd.db)
    ).rows.map((r) => r.fila);

    const { error, results } = await migrator.migrateToLatest();
    expect(error).toBeUndefined();
    expect(results?.map((r) => r.migrationName)).toEqual(["0011_confirmaciones_pendientes"]);

    const tareasDespues = (
      await sql<{
        fila: object;
      }>`SELECT to_jsonb(t) AS fila FROM desarrollo.tareas t ORDER BY id`.execute(bd.db)
    ).rows.map((r) => r.fila);
    expect(tareasDespues).toEqual(tareasAntes);

    const { rows: indices } = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'desarrollo' AND tablename = 'confirmaciones_pendientes'
      ORDER BY 1`.execute(bd.db);
    expect(indices.map((i) => i.indexname)).toContain(
      "confirmaciones_pendientes_usuario_estado_caduca_idx",
    );
  });

  it("exige orden, estado, caducidad y coherencia de resuelto_en", async () => {
    const insertar = (orden: string, estado: string, minutos: number, resuelto: string) =>
      sql
        .raw(`
        INSERT INTO desarrollo.confirmaciones_pendientes
          (usuario_id, token_id, token_nombre, orden, tarea_id, datos, texto, estado, creado_en, caduca_en, resuelto_en)
        VALUES
          ('1', 7, 'PC de casa', '${orden}', 1, '{"de":"backlog","a":"aprobada"}'::jsonb,
           'Resumen generado.', '${estado}', now(), now() + interval '${minutos} minutes', ${resuelto})
      `)
        .execute(bd.db);

    await expect(insertar("otra-orden", "pendiente", 30, "NULL")).rejects.toThrow();
    await expect(insertar("enviar-ficha", "desconocido", 30, "NULL")).rejects.toThrow();
    await expect(insertar("enviar-ficha", "pendiente", -1, "NULL")).rejects.toThrow();
    await expect(insertar("enviar-ficha", "pendiente", 30, "now()")).rejects.toThrow();
    await expect(insertar("enviar-ficha", "confirmada", 30, "NULL")).rejects.toThrow();

    await expect(insertar("enviar-ficha", "pendiente", 30, "NULL")).resolves.toBeDefined();
    await expect(insertar("retirar-pantallazo", "confirmada", 30, "now()")).resolves.toBeDefined();
  });

  it("down (solo en test) borra la tabla y up la recrea, y se niega fuera de development y test", async () => {
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0010_asistente")).error).toBeUndefined();
    const { rows: sinTabla } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'desarrollo' AND table_name = 'confirmaciones_pendientes'`.execute(
      bd.db,
    );
    expect(sinTabla[0]?.n).toBe(0);

    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    const { rows: conTabla } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'desarrollo' AND table_name = 'confirmaciones_pendientes'`.execute(
      bd.db,
    );
    expect(conTabla[0]?.n).toBe(1);

    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0011_confirmaciones_pendientes.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});
