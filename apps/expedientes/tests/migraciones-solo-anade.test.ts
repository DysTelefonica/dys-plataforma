import { promises as fs } from "node:fs";
import path from "node:path";
import { crearBd, type ExcepcionCheck, verificarMigracionesSoloAnaden } from "@dys/pruebas-pg";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { crearMigratorWeb } from "../src/server/migrator.js";

const CARPETA_WEB = path.join(import.meta.dirname, "..", "src", "server", "migrations", "web");

/** Última migración de la cadena web que existía cuando empezó la regla «las migraciones solo añaden». */
const ULTIMA_BASE = "0009_mapeo_lanzadera";

/** CHECK que se amplían tras revisarlos: `{ migracion, objeto, motivo }`. Hoy ninguno. */
const EXCEPCIONES: ExcepcionCheck[] = [];

async function nombresDeMigracionesWeb(): Promise<string[]> {
  return (await fs.readdir(CARPETA_WEB))
    .filter((f) => /\.(ts|js)$/.test(f) && !f.endsWith(".d.ts"))
    .map((f) => f.replace(/\.(ts|js)$/, ""))
    .sort();
}

// Solo cuenta la cadena web y el esquema `expedientes`: `expedientes_legacy` es una réplica desechable.
it("la cadena web parte de la última migración conocida y las posteriores solo añaden", async () => {
  const migraciones = await nombresDeMigracionesWeb();
  expect(migraciones).toContain(ULTIMA_BASE);

  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  try {
    const migrator = crearMigratorWeb(bd.db);
    const { comprobadas } = await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["expedientes"],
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
