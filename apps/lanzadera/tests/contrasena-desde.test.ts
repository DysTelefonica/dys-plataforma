import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { crearBd } from "@dys/pruebas-pg";
import { sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";

it("las cuentas que ya existían empiezan a contar el día de la migración y no cambia nada más", async () => {
  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  const cuentas = async () =>
    (
      await sql<Record<string, unknown>>`SELECT * FROM lanzadera.usuarios ORDER BY id`.execute(
        bd.db,
      )
    ).rows;
  const reloj = async () =>
    (await sql<{ t: Date }>`SELECT clock_timestamp() AS t`.execute(bd.db)).rows[0]?.t as Date;
  try {
    const migrator = new Migrator({
      db: bd.db,
      migrationTableSchema: "lanzadera",
      provider: new FileMigrationProvider({
        fs,
        path,
        migrationFolder: path.join(import.meta.dirname, "..", "src", "server", "migrations"),
        // Ruta absoluta de Windows (C:\...) no es una URL válida para import() dinámico.
        import: (ruta) => import(pathToFileURL(ruta).href),
      }),
    });
    expect((await migrator.migrateTo("0014_auditoria_personas_access")).error).toBeUndefined();
    await sql`INSERT INTO lanzadera.usuarios (email, nombre, cargo, password_hash) VALUES
      ('prueba01@ejemplo.invalid', 'Persona Prueba01', '', 'x'),
      ('prueba02@ejemplo.invalid', 'Persona Prueba02', '', 'y')`.execute(bd.db);
    const antes = await cuentas();

    const inicio = await reloj();
    expect((await migrator.migrateTo("0015_contrasena_desde")).error).toBeUndefined();
    const fin = await reloj();

    const despues = await cuentas();
    expect(despues).toHaveLength(2);
    for (const [i, { contrasena_desde: desde, ...resto }] of despues.entries()) {
      expect(resto).toEqual(antes[i]);
      expect(desde).toBeInstanceOf(Date);
      expect((desde as Date).getTime()).toBeGreaterThanOrEqual(inicio.getTime());
      expect((desde as Date).getTime()).toBeLessThanOrEqual(fin.getTime());
    }
  } finally {
    await bd.cerrar();
  }
});
