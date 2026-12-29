import { promises as fs } from "node:fs";
import path from "node:path";
import { type ExcepcionCheck, verificarMigracionesSoloAnaden } from "@dys/pruebas-pg";
import { expect, it } from "vitest";
import { crearMigratorWeb } from "../../src/server/migrator.js";
import { crearBd } from "./pg.js";

const CARPETA_WEB = path.join(
  import.meta.dirname,
  "..",
  "..",
  "src",
  "server",
  "migrations",
  "web",
);

/** Last web migration present when the strictly-additive rule was established. */
const ULTIMA_BASE = "0002_auditoria";

/** Reviewed CHECK broadenings: `{ migracion, objeto, motivo }`. Currently none. */
const EXCEPCIONES: ExcepcionCheck[] = [];

async function nombresDeMigracionesWeb(): Promise<string[]> {
  return (await fs.readdir(CARPETA_WEB))
    .filter((f) => /\.(ts|js)$/.test(f) && !f.endsWith(".d.ts"))
    .map((f) => f.replace(/\.(ts|js)$/, ""))
    .sort();
}

it("la cadena web parte de la base conocida y las migraciones posteriores solo añaden", async () => {
  const migraciones = await nombresDeMigracionesWeb();
  expect(migraciones).toContain(ULTIMA_BASE);

  const bd = await crearBd(false);
  try {
    const migrator = crearMigratorWeb(bd.db);
    const { comprobadas } = await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["gestionriesgos"],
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
    expect((await migrator.getMigrations()).every((m) => m.executedAt !== undefined)).toBe(true);
  } finally {
    await bd.cerrar();
  }
});
