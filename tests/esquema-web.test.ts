import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigrator } from "../src/server/migrator.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TABLAS_WEB = [
  "auditoria",
  "avisos_usuario",
  "catalogo_cierres",
  "catalogo_respuestas",
  "sesiones",
  "suplantaciones",
  "usuarios",
];

async function tablas(bd: BdTemporal, esquema: string): Promise<string[]> {
  const r = await sql<{ table_name: string }>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = ${esquema} ORDER BY table_name`.execute(bd.db);
  return r.rows.map((f) => f.table_name);
}

describe("migraciones 0003 y 0004: esquema expedientes", () => {
  it("añaden solo tablas en `expedientes` sin tocar `expedientes_legacy`, y se retiran con down()", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigrator(bd.db);
      await migrator.migrateTo("0002_expedientes_legacy");
      const legacy = await tablas(bd, "expedientes_legacy");
      expect(await tablas(bd, "expedientes")).toEqual([]);

      // Hasta 0006: la 0007 completa la réplica de `expedientes_legacy` y la cubre esquema-legacy.
      const subida = await migrator.migrateTo("0006_catalogo_funciones");
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0003_acceso_provisional",
        "0004_suplantaciones",
        "0005_suplantacion_revocada",
        "0006_catalogo_funciones",
      ]);
      expect(await tablas(bd, "expedientes")).toEqual(TABLAS_WEB);
      expect(await tablas(bd, "expedientes_legacy")).toEqual(legacy);

      for (const nombre of [
        "0006_catalogo_funciones",
        "0005_suplantacion_revocada",
        "0004_suplantaciones",
        "0003_acceso_provisional",
      ]) {
        const bajada = await migrator.migrateDown();
        expect(bajada.error).toBeUndefined();
        expect(bajada.results?.[0]).toMatchObject({ migrationName: nombre, status: "Success" });
      }
      expect(await tablas(bd, "expedientes")).toEqual([]);
      expect(await tablas(bd, "expedientes_legacy")).toEqual(legacy);
    } finally {
      await bd.cerrar();
    }
  }, 30_000);
});
