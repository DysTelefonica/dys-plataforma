import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { crearBd, type ExcepcionCheck, verificarMigracionesSoloAnaden } from "@dys/pruebas-pg";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";

const CARPETA = path.join(import.meta.dirname, "..", "src", "server", "migrations");

/** Última migración que existía cuando empezó la regla «las migraciones solo añaden». */
const ULTIMA_BASE = "0008_accesos_sesion";

/** CHECK que se amplían tras revisarlos: `{ migracion, objeto, motivo }`. Hoy ninguno. */
const EXCEPCIONES: ExcepcionCheck[] = [];

async function nombresDeMigraciones(): Promise<string[]> {
  return (await fs.readdir(CARPETA))
    .filter((f) => /\.(ts|js)$/.test(f) && !f.endsWith(".d.ts"))
    .map((f) => f.replace(/\.(ts|js)$/, ""))
    .sort();
}

it("la cadena parte de la última migración conocida y las posteriores solo añaden", async () => {
  const migraciones = await nombresDeMigraciones();
  expect(migraciones).toContain(ULTIMA_BASE);

  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  try {
    const migrator = new Migrator({
      db: bd.db,
      migrationTableSchema: "lanzadera",
      provider: new FileMigrationProvider({
        fs,
        path,
        migrationFolder: CARPETA,
        // Ruta absoluta de Windows (C:\...) no es una URL válida para import() dinámico.
        import: (ruta) => import(pathToFileURL(ruta).href),
      }),
    });
    const { comprobadas } = await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["lanzadera"],
      migraciones,
      ultimaBase: ULTIMA_BASE,
      excepciones: EXCEPCIONES,
      aplicarSiguiente: async () => {
        const { error, results } = await migrator.migrateUp();
        if (error) throw error;
        return results?.[0]?.migrationName;
      },
    });
    // Sin migraciones posteriores no se comprueba nada, pero la cadena entera se ha aplicado.
    expect(comprobadas).toEqual(migraciones.slice(migraciones.indexOf(ULTIMA_BASE) + 1));
    expect((await migrator.getMigrations()).every((m) => m.executedAt !== undefined)).toBe(true);
  } finally {
    await bd.cerrar();
  }
});
