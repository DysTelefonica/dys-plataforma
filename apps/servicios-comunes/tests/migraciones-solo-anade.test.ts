import { crearBd, type ExcepcionCheck, verificarMigracionesSoloAnaden } from "@dys/pruebas-pg";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

/** La última migración que había cuando empezó la regla «las migraciones solo añaden». */
const ULTIMA_BASE = "0004_catalogo";

/** Solo un CHECK que admite todo lo de antes y algo más, revisado uno a uno. */
const EXCEPCIONES: ExcepcionCheck[] = [
  {
    migracion: "0005_retirar_pantallazo",
    objeto: "desarrollo.movimientos.movimientos_tipo_valido",
    motivo: "Admite los mismos tipos de movimiento que antes y uno más, «retirar_pantallazo».",
  },
  {
    migracion: "0007_recolocar",
    objeto: "desarrollo.movimientos.movimientos_tipo_valido",
    motivo: "Admite los mismos tipos de movimiento que antes y uno más, «recolocar».",
  },
  {
    migracion: "0009_editar",
    objeto: "desarrollo.movimientos.movimientos_tipo_valido",
    motivo: "Admite los mismos tipos de movimiento que antes y uno más, «editar».",
  },
  {
    migracion: "0012_vinculos_commit",
    objeto: "desarrollo.vinculos.vinculos_commit_pr",
    motivo:
      "Solo restringe la columna nueva «commit» (admite NULL, así que todas las filas previas son válidas).",
  },
  {
    migracion: "0012_vinculos_commit",
    objeto: "desarrollo.vinculos.vinculos_fecha_union_pr",
    motivo:
      "Solo restringe la columna nueva «fecha_union» (admite NULL, así que todas las filas previas son válidas).",
  },
];

// La estructura. Que las filas se conserven con datos en cada tabla lo comprueba `nunca-se-borra.test.ts`.
it("las migraciones posteriores a la de partida solo añaden", async () => {
  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  try {
    const migrator = crearMigrator(bd.db);
    const migraciones = (await migrator.getMigrations()).map((m) => m.name);
    expect(migraciones).toContain(ULTIMA_BASE);
    const { comprobadas } = await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["desarrollo"],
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
    expect(comprobadas.length).toBeGreaterThanOrEqual(2);
  } finally {
    await bd.cerrar();
  }
});
