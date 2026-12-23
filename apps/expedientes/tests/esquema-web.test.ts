import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica } from "../src/server/migrator.js";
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
    WHERE table_schema = ${esquema} AND table_name NOT LIKE 'kysely\_migration%' ORDER BY table_name`.execute(
    bd.db,
  );
  return r.rows.map((f) => f.table_name);
}

describe("migraciones 0003 y 0004: esquema expedientes", () => {
  it("añaden solo tablas en `expedientes` sin tocar `expedientes_legacy`, y se retiran con down()", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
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

describe("migración 0009: mapeo a la Lanzadera en expedientes.usuarios", () => {
  it("rellena las filas existentes con la regla de la semilla, exige unicidad sin mayúsculas y down() la retira", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      await migrator.migrateTo("0006_catalogo_funciones");
      await sql`INSERT INTO expedientes.usuarios (email, nombre, cargo, perfil, password_hash)
        VALUES ('ana.uno@ejemplo.invalid', 'Ana', 'c', 'Consulta', 'x'),
               ('beto.dos@ejemplo.invalid', 'Beto', 'c', 'Consulta', 'x'),
               ('persona.real@otro.example', 'Real', 'c', 'Consulta', 'x')`.execute(bd.db);

      const subida = await migrator.migrateTo("0009_mapeo_lanzadera");
      expect(subida.error).toBeUndefined();
      const filas = await sql`SELECT email, id_lanzadera, usuario_red
        FROM expedientes.usuarios ORDER BY id`.execute(bd.db);
      expect(filas.rows).toEqual([
        { email: "ana.uno@ejemplo.invalid", id_lanzadera: 900001, usuario_red: "ana.uno" },
        { email: "beto.dos@ejemplo.invalid", id_lanzadera: 900002, usuario_red: "beto.dos" },
        // Un correo que no es de @ejemplo.invalid no se copia como usuario de red.
        { email: "persona.real@otro.example", id_lanzadera: 900003, usuario_red: "usuario.web.3" },
      ]);
      await expect(
        sql`UPDATE expedientes.usuarios SET usuario_red = 'ANA.UNO' WHERE usuario_red = 'beto.dos'`.execute(
          bd.db,
        ),
      ).rejects.toMatchObject({ code: "23505" });

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      const columnas = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'expedientes' AND table_name = 'usuarios'`.execute(bd.db);
      expect(columnas.rows.map((c) => c.column_name)).not.toContain("usuario_red");
      expect(columnas.rows.map((c) => c.column_name)).not.toContain("id_lanzadera");
    } finally {
      await bd.cerrar();
    }
  }, 30_000);
});
