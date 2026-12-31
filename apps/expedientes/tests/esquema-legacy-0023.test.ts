import { type Kysely, sql } from "kysely";
import { describe, expect, it } from "vitest";
import { up } from "../src/server/migrations/replica/0023_replica_contador_cola_e2e.js";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ANTERIOR = "expedientes_legacy.tbe2ecola_ordinale2e_seq";
const NUEVA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";

/** Inserta una fila en la cola y devuelve su ordinal; sin `ordinal`, como Automatización, sale del valor por defecto. */
async function encolar(bd: BdTemporal, ordinal?: number) {
  const { rows } = await sql<{ o: number }>`INSERT INTO expedientes_legacy.tbe2ecola
    (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
    VALUES (1, ${ordinal ?? sql`DEFAULT`}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')
    RETURNING ordinale2e AS o`.execute(bd.db);
  return rows[0]?.o;
}

const defecto = async (bd: BdTemporal) =>
  (
    await sql<{ d: string }>`SELECT column_default AS d FROM information_schema.columns
      WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbe2ecola'
        AND column_name = 'ordinale2e'`.execute(bd.db)
  ).rows[0]?.d;

/** Prueba sobre una base que está en la migración anterior; `subir` aplica solo la 0023. */
async function desde0022(prueba: (bd: BdTemporal, subir: () => Promise<void>) => Promise<void>) {
  const bd = await crearBd(false);
  try {
    const migrator = crearMigratorReplica(bd.db);
    const base = await migrator.migrateTo("0022_replica_resp_calidad_seguridad");
    expect(base.error).toBeUndefined();
    await prueba(bd, async () => {
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0023_replica_contador_cola_e2e",
      ]);
    });
  } finally {
    await bd.cerrar();
  }
}

describe("migración 0023: la cola de E2E toma el ordinal del contador del Access", () => {
  it("con la cola vacía, el primer ordinal es 1 y sale de la secuencia nueva", () =>
    desde0022(async (bd, subir) => {
      await subir();
      expect(await defecto(bd)).toBe(`nextval('${NUEVA}'::regclass)`);
      expect(await encolar(bd)).toBe(1);
    }));

  it("con filas, sigue al mayor entre la cola y la secuencia anterior; down() y up() no repiten ordinal", () =>
    desde0022(async (bd, subir) => {
      await encolar(bd, 7);
      await subir();
      expect(await encolar(bd)).toBe(8);

      expect((await crearMigratorReplica(bd.db).migrateDown()).error).toBeUndefined();
      expect(await defecto(bd)).toBe(`nextval('${ANTERIOR}'::regclass)`);
      const { rows } = await sql<{
        s: string | null;
      }>`SELECT to_regclass(${NUEVA})::text AS s`.execute(bd.db);
      expect(rows[0]?.s).toBeNull();
      expect(await encolar(bd)).toBe(9);

      // La secuencia anterior entregó valores que no llegaron a la cola: tampoco se repiten.
      await sql`SELECT setval(${ANTERIOR}, 20)`.execute(bd.db);
      await subir();
      expect(await encolar(bd)).toBe(21);
    }));

  it("si la secuencia ya existe y va por delante, no retrocede, tampoco al repetir la migración", () =>
    desde0022(async (bd, subir) => {
      await encolar(bd, 7);
      await sql.raw(`CREATE SEQUENCE ${NUEVA} START 103`).execute(bd.db);
      await subir();
      expect(await encolar(bd)).toBe(103);
      await sql`SELECT setval(${NUEVA}, 200)`.execute(bd.db);
      await up(bd.db as unknown as Kysely<unknown>);
      expect(await encolar(bd)).toBe(201);
    }));
});
