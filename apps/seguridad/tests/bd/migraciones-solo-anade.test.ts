import { crearBd, type ExcepcionCheck, verificarMigracionesSoloAnaden } from "@dys/pruebas-pg";
import { expect, it } from "vitest";
import { crearMigratorWeb } from "../../src/server/migrator.js";
import { conectar } from "./pg.js";

/** Initial schema migration establishing the `seguridad` schema. */
const ULTIMA_BASE = "0001_esquema";

/** Reviewed CHECK constraint exceptions, if any. */
const EXCEPCIONES: ExcepcionCheck[] = [];

it("las migraciones web posteriores a la de partida solo añaden", async () => {
  const bd = await crearBd({ conectar, migrar: async () => {} }, false);
  try {
    const migrator = crearMigratorWeb(bd.db);
    const migraciones = (await migrator.getMigrations()).map((m) => m.name);
    expect(migraciones).toContain(ULTIMA_BASE);
    const { comprobadas } = await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["seguridad"],
      migraciones,
      ultimaBase: ULTIMA_BASE,
      excepciones: EXCEPCIONES,
      aplicarSiguiente: async () => {
        const { error, results } = await migrator.migrateUp();
        if (error) throw error;
        return results?.[0]?.migrationName;
      },
    });
    expect(comprobadas).toEqual(migraciones.slice(migraciones.indexOf(ULTIMA_BASE) + 1));
    expect(comprobadas.length).toBeGreaterThanOrEqual(1);
  } finally {
    await bd.cerrar();
  }
});
